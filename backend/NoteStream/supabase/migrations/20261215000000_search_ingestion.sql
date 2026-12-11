begin;
alter table public.transcripts add column search_segments jsonb;
alter table public.materials add column embedding_status text not null default 'pending'
  check (embedding_status in ('pending','ready','failed','skipped'));
alter table public.document_chunks drop constraint document_chunks_material_id_ordinal_key;
alter table public.document_chunks add unique(material_id,source_version,chunking_version,ordinal);
create unique index legacy_chunk_ordinal on public.document_chunks(material_id,ordinal) where chunking_version is null;

create function ns_private.enqueue_search_source() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_table_name='transcripts' then
    if tg_op='UPDATE' and new.content is not distinct from old.content then return new; end if;
    update public.materials set content_version=content_version+1,extraction_status='pending',
      embedding_status='pending',indexed_version=null,indexed_at=null,search_error_code=null
      where id=new.material_id and owner_id=new.owner_id and status='ready';
    if found then
      perform pgmq.send('search_extract',jsonb_build_object('material',new.material_id,
        'version',(select content_version from public.materials where id=new.material_id),'config','chunk-v1'));
    end if;
  elsif new.status='ready' and new.kind in ('pdf','word','powerpoint','text') then
    if tg_op='INSERT' or old.status is distinct from new.status then
      perform pgmq.send('search_extract',jsonb_build_object('material',new.id,'version',new.content_version,'config','chunk-v1'));
    end if;
  end if;
  return new;
end;
$$;
create trigger search_uploaded after insert or update of status on public.materials
for each row execute function ns_private.enqueue_search_source();
create trigger search_transcribed after insert or update of content on public.transcripts
for each row execute function ns_private.enqueue_search_source();

create function public.claim_search_job(p_queue text)
returns table(msg_id bigint,read_ct integer,message jsonb)
language plpgsql security definer set search_path='' as $$
begin
  if p_queue not in ('search_extract','search_embed') then raise exception 'Invalid queue'; end if;
  return query select q.msg_id,q.read_ct,q.message from pgmq.read(p_queue,300,1) q;
end;
$$;

create function public.finish_search_job(p_queue text,p_id bigint,p_attempt integer,p_output jsonb,p_error text default null)
returns boolean language plpgsql security definer set search_path='' as $$
declare job jsonb; material public.materials; chunk public.document_chunks; entry jsonb; chunk_number integer:=0;
begin
  if p_queue='search_extract' then
    select message into job from pgmq.q_search_extract where msg_id=p_id and read_ct=p_attempt and vt>clock_timestamp() for update;
  elsif p_queue='search_embed' then
    select message into job from pgmq.q_search_embed where msg_id=p_id and read_ct=p_attempt and vt>clock_timestamp() for update;
  else raise exception 'Invalid queue';
  end if;
  if job is null then return false; end if;
  select * into material from public.materials where id=(job->>'material')::uuid and status='ready'
    and content_version=(job->>'version')::bigint for update;
  if not found then perform pgmq.delete(p_queue,p_id); return true; end if;
  if p_error is not null or p_attempt>5 then
    if p_attempt<5 then
      perform pgmq.set_vt(p_queue,p_id,(5*power(2,p_attempt)+floor(random()*8))::integer);
    else
      update public.materials set search_error_code=case when p_queue='search_extract' then 'extraction_failed' else 'embedding_failed' end,
        extraction_status=case when p_queue='search_extract' then 'failed' else extraction_status end,
        embedding_status=case when p_queue='search_embed' then 'failed' else embedding_status end where id=material.id;
      perform pgmq.archive(p_queue,p_id);
    end if;
    return true;
  end if;
  if p_queue='search_extract' and job->>'config'='chunk-v1' and material.extraction_status<>'ready' then
    for entry in select value from jsonb_array_elements(p_output) loop
      insert into public.document_chunks(owner_id,material_id,ordinal,content,page_number,slide_number,start_seconds,end_seconds,
        source_version,chunking_version,embedding_input,input_hash,content_hash)
      values(material.owner_id,material.id,chunk_number,entry->>'text',(entry->>'page')::integer,(entry->>'slide')::integer,
        (entry->>'start')::double precision,(entry->>'end')::double precision,
        material.content_version,'chunk-v1',entry->>'input',encode(sha256(convert_to(entry->>'input','UTF8')),'hex'),
        encode(sha256(convert_to(entry->>'text','UTF8')),'hex'))
      on conflict(material_id,source_version,chunking_version,ordinal) do update set content=excluded.content, embedding_input=excluded.embedding_input,
        input_hash=excluded.input_hash,content_hash=excluded.content_hash
      returning * into chunk;
      insert into public.topic_chunks(topic_id,chunk_id,owner_id)
        select distinct tc.topic_id,chunk.id,material.owner_id from public.topic_chunks tc
        join public.document_chunks previous on previous.id=tc.chunk_id
        where previous.material_id=material.id and previous.source_version=material.content_version
          and previous.content=chunk.content and previous.id<>chunk.id
        on conflict do nothing;
      perform pgmq.send('search_embed',jsonb_build_object('material',material.id,'version',material.content_version,
        'chunk',chunk.id,'hash',chunk.input_hash,'config','gte-small-v1'));
      chunk_number:=chunk_number+1;
    end loop;
    update public.materials set extraction_status=case when chunk_number=0 then 'empty' else 'ready' end,
      embedding_status=case when chunk_number=0 then 'skipped' else 'pending' end,
      search_error_code=case when chunk_number=0 then 'no_usable_text' else null end where id=material.id;
  elsif p_queue='search_embed' and job->>'config'='gte-small-v1' then
    select * into chunk from public.document_chunks where id=(job->>'chunk')::uuid
      and material_id=material.id and source_version=material.content_version and input_hash=job->>'hash';
    if found then
      if abs(extensions.vector_norm((p_output#>>'{}')::extensions.vector)-1)>0.001 then
        raise exception 'Invalid embedding norm';
      end if;
      insert into public.chunk_embeddings(chunk_id,owner_id,model,dimensions,embedding,config_version,input_hash)
        values(chunk.id,chunk.owner_id,'gte-small-v1',384,(p_output#>>'{}')::extensions.vector,'gte-small-v1',chunk.input_hash)
        on conflict(chunk_id,model) do update set embedding=excluded.embedding,dimensions=excluded.dimensions,
          input_hash=excluded.input_hash,config_version=excluded.config_version;
      if not exists (
        select 1 from public.document_chunks c where c.material_id=material.id and c.source_version=material.content_version
          and c.chunking_version='chunk-v1' and not exists (
            select 1 from public.chunk_embeddings e where e.chunk_id=c.id and e.model='gte-small-v1'
              and e.config_version='gte-small-v1' and e.input_hash=c.input_hash and e.dimensions=384)) then
        update public.materials set embedding_status='ready',indexed_version=material.content_version,
          indexed_at=now(),search_error_code=null where id=material.id;
      end if;
    end if;
  end if;
  perform pgmq.delete(p_queue,p_id);
  return true;
end;
$$;

create function public.backfill_search(p_after uuid,p_limit integer,p_dry_run boolean,p_failed_only boolean)
returns table(material_id uuid, stage text) language plpgsql security definer set search_path='' as $$
declare m public.materials; c public.document_chunks;
begin
  for m in select a.* from public.materials a
    where a.status='ready' and (p_after is null or a.id>p_after)
      and (a.kind in ('pdf','word','powerpoint','text') or exists(select 1 from public.transcripts t where t.material_id=a.id))
      and (a.extraction_status in ('pending','failed') or a.extraction_status='ready' and (
        a.indexed_version is distinct from a.content_version or not exists (
          select 1 from public.document_chunks d where d.material_id=a.id and d.source_version=a.content_version
            and d.chunking_version='chunk-v1'
        ) or exists (
          select 1 from public.document_chunks d where d.material_id=a.id and d.source_version=a.content_version
            and d.chunking_version='chunk-v1' and not exists (
              select 1 from public.chunk_embeddings e where e.chunk_id=d.id and e.model='gte-small-v1'
                and e.config_version='gte-small-v1' and e.dimensions=384 and e.input_hash=d.input_hash
            )
        )
      ))
      and (not p_failed_only or a.search_error_code in ('embedding_failed','extraction_failed'))
    order by a.id limit greatest(1,least(200,coalesce(p_limit,50))) for update
  loop
    material_id:=m.id;
    stage:=case when m.extraction_status='ready' and exists (
      select 1 from public.document_chunks d where d.material_id=m.id and d.source_version=m.content_version
        and d.chunking_version='chunk-v1'
    ) then 'embedding' else 'extraction' end;
    if not p_dry_run then
      if stage='extraction' then
        update public.materials set extraction_status='pending' where id=m.id and extraction_status='ready';
        if not exists(select 1 from pgmq.q_search_extract q where q.message @>
           jsonb_build_object('material',m.id,'version',m.content_version)) then
          perform pgmq.send('search_extract',jsonb_build_object('material',m.id,'version',m.content_version,'config','chunk-v1'));
        end if;
      else
        for c in select d.* from public.document_chunks d where d.material_id=m.id and d.source_version=m.content_version
          and d.chunking_version='chunk-v1' and not exists(select 1 from public.chunk_embeddings e
            where e.chunk_id=d.id and e.model='gte-small-v1' and e.config_version='gte-small-v1'
              and e.dimensions=384 and e.input_hash=d.input_hash)
        loop
          if not exists(select 1 from pgmq.q_search_embed q where q.message @> jsonb_build_object('chunk',c.id,'hash',c.input_hash)) then
            perform pgmq.send('search_embed',jsonb_build_object('material',m.id,'version',m.content_version,
              'chunk',c.id,'hash',c.input_hash,'config','gte-small-v1'));
          end if;
        end loop;
      end if;
    end if;
    return next;
  end loop;
end;
$$;
revoke all on function ns_private.enqueue_search_source() from public,anon,authenticated;
revoke all on function public.claim_search_job(text),public.finish_search_job(text,bigint,integer,jsonb,text),
 public.backfill_search(uuid,integer,boolean,boolean) from public,anon,authenticated;
grant execute on function public.claim_search_job(text),public.finish_search_job(text,bigint,integer,jsonb,text),
 public.backfill_search(uuid,integer,boolean,boolean) to service_role;
create or replace function public.finish_material_conversion(p_id uuid, p_lease uuid, p_text text, p_chunks text[],
  p_audio_path text, p_error text, p_language text)
returns boolean language plpgsql set search_path = '' as $$
declare
  job public.material_conversions;
begin
  update public.material_conversions set
    status = case when p_error is null then 'ready' else 'failed' end,
    error = p_error, output_text = p_text, audio_path = p_audio_path,
    lease = null, lease_expires = null
    where id = p_id and lease = p_lease and status = 'running' and lease_expires > now()
    returning * into job;
  if not found then return false; end if;
  if p_error is null and job.action = 'transcribe' then
    insert into public.transcripts (owner_id, material_id, content, language)
    values (job.owner_id, job.material_id, p_text, p_language)
    on conflict (material_id) do update set content = excluded.content, language = excluded.language;
    delete from public.document_chunks where material_id = job.material_id and chunking_version is null;
    insert into public.document_chunks (owner_id, material_id, ordinal, content, source_version)
    select job.owner_id, job.material_id, (ordinality - 1)::integer, content,
      (select content_version from public.materials where id=job.material_id)
    from unnest(p_chunks) with ordinality as chunks(content, ordinality);
  end if;
  return true;
end;
$$;

create function public.complete_searchable_transcription(p_id uuid,p_claim uuid,p_provider_id text,
  p_text text,p_chunks text[],p_language text,p_error text,p_duration double precision,p_segments jsonb default null)
returns boolean language plpgsql set search_path='' as $$
declare saved boolean;
begin
  saved:=public.complete_assemblyai_transcription(p_id,p_claim,p_provider_id,p_text,p_chunks,p_language,p_error,p_duration);
  if saved and p_error is null then
    update public.transcripts t set search_segments=p_segments
      from public.material_conversions j where j.id=p_id and j.material_id=t.material_id;
  end if;
  return saved;
end;
$$;
revoke all on function public.complete_searchable_transcription(uuid,uuid,text,text,text[],text,text,double precision,jsonb)
  from public,anon,authenticated;
grant execute on function public.complete_searchable_transcription(uuid,uuid,text,text,text[],text,text,double precision,jsonb)
  to service_role;
commit;
