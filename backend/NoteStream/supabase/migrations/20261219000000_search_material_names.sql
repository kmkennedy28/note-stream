begin;

create index materials_name_search on public.materials
  using gin(to_tsvector('english'::regconfig, name));

create function public.search_material_names_keyword(p_query text, p_limit integer default 20)
returns table(chunk_id uuid, material_id uuid, material_name text, excerpt text,
  page_number integer, slide_number integer, start_seconds double precision,
  end_seconds double precision, relevance double precision, match_type text)
language sql stable security invoker set search_path = '' as $$
  with q as (select websearch_to_tsquery('english'::regconfig, p_query) as terms)
  select null::uuid, m.id, m.name, 'File name match: ' || m.name,
    null::integer, null::integer, null::double precision, null::double precision,
    ts_rank_cd(to_tsvector('english'::regconfig, m.name), q.terms)::double precision,
    'filename'::text
  from public.materials m cross join q
  where m.owner_id = (select auth.uid()) and m.status = 'ready'
    and to_tsvector('english'::regconfig, m.name) @@ q.terms
  order by ts_rank_cd(to_tsvector('english'::regconfig, m.name), q.terms) desc, m.id
  limit greatest(1, least(coalesce(p_limit, 20), 100));
$$;

revoke all on function public.search_material_names_keyword(text, integer) from public, anon, authenticated;
grant execute on function public.search_material_names_keyword(text, integer) to authenticated;

commit;
