begin;

create function public.search_materials_literal(p_query text, p_limit integer default 20)
returns table(chunk_id uuid, material_id uuid, material_name text, excerpt text,
  page_number integer, slide_number integer, start_seconds double precision,
  end_seconds double precision, relevance double precision, match_type text)
language sql stable security invoker set search_path = '' as $$
  select c.id, m.id, m.name, left(c.content, 1000), c.page_number, c.slide_number,
    c.start_seconds, c.end_seconds,
    1.0 / greatest(1, position(lower(p_query) in lower(c.content)))::double precision,
    'content'::text
  from public.document_chunks c
  join public.materials m on m.id = c.material_id
  where c.owner_id = (select auth.uid())
    and m.owner_id = (select auth.uid())
    and m.status = 'ready'
    and c.source_version = m.content_version
    and position(lower(p_query) in lower(c.content)) > 0
  order by position(lower(p_query) in lower(c.content)), c.id
  limit greatest(1, least(coalesce(p_limit, 20), 100));
$$;

revoke all on function public.search_materials_literal(text, integer) from public, anon, authenticated;
grant execute on function public.search_materials_literal(text, integer) to authenticated;

commit;
