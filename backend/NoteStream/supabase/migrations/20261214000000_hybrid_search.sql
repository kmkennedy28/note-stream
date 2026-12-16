begin;
create extension if not exists pgmq;
select pgmq.create('search_extract');
select pgmq.create('search_embed');
revoke all on schema pgmq from public, anon, authenticated;
alter table public.materials
  add column content_version bigint not null default 1,
  add column extraction_status text not null default 'pending' check (extraction_status in ('pending','ready','empty','failed')),
  add column indexed_version bigint,
  add column indexed_at timestamptz,
  add column search_error_code text;
alter table public.document_chunks
  add column source_version bigint not null default 1,
  add column chunking_version text,
  add column embedding_input text,
  add column input_hash text,
  add column content_hash text,
  add column technical_vector tsvector generated always as (to_tsvector('simple'::regconfig, content)) stored;
create index chunks_technical_search on public.document_chunks using gin(technical_vector);
create index chunks_material_version on public.document_chunks(material_id, source_version);
alter table public.chunk_embeddings add column config_version text, add column input_hash text;
alter table public.search_history drop constraint search_history_mode_check;
alter table public.search_history add check (mode in ('keyword','semantic','hybrid'));
alter table public.search_history add column request_id uuid;
alter table public.search_history add unique (owner_id, request_id);

create function public.begin_hybrid_search(p_query text, p_folder uuid, p_request uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null or p_folder is not null and not exists
    (select 1 from public.folders where id=p_folder and owner_id=uid) then
    raise exception 'Search scope unavailable' using errcode='42501';
  end if;
  if p_request is null or p_query is null or length(btrim(p_query)) not between 1 and 512
    or octet_length(p_query)>2048 then
    raise exception 'Invalid search request' using errcode='22023';
  end if;
  insert into public.search_history(owner_id,folder_id,query,request_id)
    values(uid,p_folder,p_query,p_request) on conflict(owner_id,request_id) do nothing;
  if not exists (select 1 from public.search_history where owner_id=uid and request_id=p_request
     and query=p_query and folder_id is not distinct from p_folder) then
    raise exception 'Request ID already used' using errcode='23505';
  end if;
end;
$$;

create function public.finish_hybrid_search(p_request uuid,p_mode text,p_count integer)
returns void language sql security definer set search_path = '' as $$
  update public.search_history set mode=p_mode, result_count=p_count,
    status=case when p_count is null then 'failed' else 'completed' end
  where owner_id=auth.uid() and request_id=p_request and status='pending'
    and p_mode in ('keyword','hybrid') and (p_count is null or p_count between 0 and 20)
$$;

create table ns_private.search_settings (
  singleton boolean primary key default true check(singleton),
  cosine_floor double precision not null check(cosine_floor between 0 and 1)
);
insert into ns_private.search_settings(cosine_floor) values (0.80);
create function ns_private.search_cosine_floor() returns double precision
language sql stable security definer set search_path='' as $$
  select cosine_floor from ns_private.search_settings where singleton
$$;
revoke all on function ns_private.search_cosine_floor() from public,anon;
grant execute on function ns_private.search_cosine_floor() to authenticated;

create function public.search_materials_hybrid(p_query text,p_folder uuid,p_embedding extensions.vector default null)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare uid uuid := auth.uid(); answer jsonb;
begin
  if uid is null or p_folder is not null and not exists
    (select 1 from public.folders where id=p_folder and owner_id=uid) then
    raise exception 'Search scope unavailable' using errcode='42501';
  end if;
  if p_query is null or length(btrim(p_query)) not between 1 and 512 or octet_length(p_query)>2048
     or p_embedding is not null and (extensions.vector_dims(p_embedding)<>384
       or abs(extensions.vector_norm(p_embedding)-1)>0.001) then
    raise exception 'Invalid search input' using errcode='22023';
  end if;
  with recursive folders as (
    select id from public.folders where id=p_folder and owner_id=uid
    union all select f.id from public.folders f join folders d on d.id=f.parent_id where f.owner_id=uid
  ), scoped as (
    select m.id,m.name,m.kind,m.is_important,m.content_version from public.materials m
    where m.owner_id=uid and m.status='ready' and (p_folder is null or m.folder_id in (select id from folders))
  ), query as (
    select websearch_to_tsquery('english',p_query) english,websearch_to_tsquery('simple',p_query) technical
  ), lexical as (
    select c.id,c.material_id,greatest(ts_rank_cd(c.search_vector,q.english),
      ts_rank_cd(c.technical_vector,q.technical)) score
    from public.document_chunks c join scoped m on m.id=c.material_id and m.content_version=c.source_version
    cross join query q where c.owner_id=uid and
      (c.search_vector @@ q.english or c.technical_vector @@ q.technical)
    order by score desc,c.id limit 200
  ), compatible as materialized (
    select c.id,c.material_id,e.embedding
    from public.chunk_embeddings e join public.document_chunks c on c.id=e.chunk_id and c.owner_id=e.owner_id
    join scoped m on m.id=c.material_id and m.content_version=c.source_version
    where p_embedding is not null and e.owner_id=uid and e.model='gte-small-v1'
      and e.config_version='gte-small-v1' and e.dimensions=384 and e.input_hash=c.input_hash
  ), semantic as (
    select id,material_id,embedding operator(extensions.<=>) p_embedding distance from compatible
    where embedding operator(extensions.<=>) p_embedding <= 1-ns_private.search_cosine_floor()
    order by distance,id limit 200
  ), ranked as (
    select id,material_id,1 branch,row_number() over(order by score desc,id) r from lexical
    union all select id,material_id,2,row_number() over(order by distance,id) from semantic
  ), candidates as (
    select distinct on (material_id,branch) * from ranked
    where r<=50 or (select count(distinct material_id) from ranked where r<=50)<20
    order by material_id,branch,r
  ), evidence as (
    select material_id,(array_agg(id order by r,branch,id))[1] chunk_id,sum(1.0/(50+r)) score
    from candidates group by material_id
  ), results as (
    select c.id chunk_id,m.id material_id,m.name material_name,m.kind,m.is_important,
      c.content excerpt,c.page_number,c.slide_number,c.start_seconds,c.end_seconds,
      e.score * (1 + 0.05*m.is_important::int + 0.05*(exists (
        select 1 from public.topic_chunks tc join public.topics t on t.id=tc.topic_id
        where tc.owner_id=uid and t.is_important and tc.chunk_id=c.id))::int) score
    from evidence e join scoped m on m.id=e.material_id join public.document_chunks c on c.id=e.chunk_id
    order by score desc,m.id limit 20
  )
  select jsonb_build_object('mode',case when exists(select 1 from compatible) then 'hybrid' else 'keyword' end,
    'results',coalesce((select jsonb_agg(to_jsonb(r)-'score' order by score desc,material_id) from results r),'[]'::jsonb))
    into answer;
  return answer;
end;
$$;
revoke all on function public.begin_hybrid_search(text,uuid,uuid),public.finish_hybrid_search(uuid,text,integer),
 public.search_materials_hybrid(text,uuid,extensions.vector) from public,anon;
grant execute on function public.begin_hybrid_search(text,uuid,uuid),public.finish_hybrid_search(uuid,text,integer),
 public.search_materials_hybrid(text,uuid,extensions.vector) to authenticated;
create or replace function public.search_materials_keyword(p_query text, p_folder_id uuid default null, p_limit integer default 20)
returns table(chunk_id uuid, material_id uuid, material_name text, excerpt text,
  page_number integer, slide_number integer, start_seconds double precision,
  end_seconds double precision, relevance double precision)
language sql stable security invoker set search_path = '' as $$
  with recursive folder_scope as (
    select id from public.folders where id = p_folder_id and owner_id = (select auth.uid())
    union all
    select f.id from public.folders f join folder_scope s on f.parent_id = s.id
    where f.owner_id = (select auth.uid())
  ), q as (select websearch_to_tsquery('english'::regconfig, p_query) as terms)
  select c.id, m.id, m.name, left(c.content, 1000), c.page_number, c.slide_number,
    c.start_seconds, c.end_seconds, ts_rank_cd(c.search_vector, q.terms)::double precision
  from public.document_chunks c join public.materials m on m.id = c.material_id
  cross join q
  where c.owner_id = (select auth.uid()) and m.status = 'ready' and c.source_version = m.content_version
    and c.search_vector @@ q.terms
    and (p_folder_id is null or m.folder_id in (select id from folder_scope))
  order by (m.is_important or exists (
    select 1 from public.topic_chunks tc join public.topics t on t.id = tc.topic_id
    where tc.chunk_id = c.id and t.is_important and t.owner_id = (select auth.uid())
  )) desc, ts_rank_cd(c.search_vector, q.terms) desc, c.id
  limit greatest(1, least(coalesce(p_limit, 20), 100));
$$;

create or replace function public.search_materials_semantic(p_embedding extensions.vector, p_model text,
  p_folder_id uuid default null, p_limit integer default 20)
returns table(chunk_id uuid, material_id uuid, material_name text, excerpt text,
  page_number integer, slide_number integer, start_seconds double precision,
  end_seconds double precision, relevance double precision)
language plpgsql stable security invoker set search_path = '' as $$
begin
  if p_embedding is null or extensions.vector_norm(p_embedding) = 0 or nullif(btrim(p_model), '') is null then
    raise exception 'A model and nonzero query embedding are required' using errcode = '22023';
  end if;
  return query
  with recursive folder_scope as (
    select id from public.folders where id = p_folder_id and owner_id = (select auth.uid())
    union all
    select f.id from public.folders f join folder_scope s on f.parent_id = s.id
    where f.owner_id = (select auth.uid())
  ), compatible as materialized (
    select e.* from public.chunk_embeddings e
    where e.owner_id = (select auth.uid()) and e.model = p_model
      and e.dimensions = extensions.vector_dims(p_embedding)
  )
  select c.id, m.id, m.name, left(c.content, 1000), c.page_number, c.slide_number,
    c.start_seconds, c.end_seconds,
    1 - (e.embedding operator(extensions.<=>) p_embedding)
  from compatible e join public.document_chunks c on c.id = e.chunk_id
  join public.materials m on m.id = c.material_id
  where m.status = 'ready' and c.source_version = m.content_version
    and (p_model <> 'gte-small-v1' or (e.config_version = p_model and e.input_hash = c.input_hash))
    and (p_folder_id is null or m.folder_id in (select id from folder_scope))
  order by (m.is_important or exists (
    select 1 from public.topic_chunks tc join public.topics t on t.id = tc.topic_id
    where tc.chunk_id = c.id and t.is_important and t.owner_id = (select auth.uid())
  )) desc, e.embedding operator(extensions.<=>) p_embedding, c.id
  limit greatest(1, least(coalesce(p_limit, 20), 100));
end;
$$;

commit;
