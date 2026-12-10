-- Read-only checks after migration. Raises an error if critical objects differ.
begin read only;
do $$
declare
  v_table text;
begin
  foreach v_table in array array['profiles','workspaces','folders','materials','transcripts','document_chunks',
    'chunk_embeddings','topics','topic_chunks','summaries','summary_citations','search_history','storage_cleanup_jobs'] loop
    if not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = v_table and c.relrowsecurity) then
      raise exception 'Missing table or RLS: %', v_table;
    end if;
    if has_table_privilege('anon', 'public.' || v_table, 'SELECT') then
      raise exception 'Unexpected anonymous SELECT grant on %', v_table;
    end if;
  end loop;
  if not exists (select 1 from storage.buckets where id = 'note-stream-materials' and not public
                and file_size_limit = 52428800) then
    raise exception 'Missing or misconfigured private material bucket';
  end if;
  if has_function_privilege('anon', 'public.initialize_account(text,text)', 'EXECUTE')
    or has_function_privilege('anon', 'public.search_materials_keyword(text,uuid,integer)', 'EXECUTE')
    or has_function_privilege('anon', 'public.search_materials_semantic(extensions.vector,text,uuid,integer)', 'EXECUTE')
    or has_function_privilege('anon', 'public.reserve_material_upload(uuid,text,text,text,bigint)', 'EXECUTE')
    or has_function_privilege('anon', 'public.complete_material_upload(uuid)', 'EXECUTE')
    or has_function_privilege('anon', 'public.fail_material_upload(uuid)', 'EXECUTE') then
    raise exception 'Anonymous access to application RPCs must be disabled';
  end if;
  if not has_function_privilege('authenticated', 'public.reserve_material_upload(uuid,text,text,text,bigint)', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.complete_material_upload(uuid)', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.fail_material_upload(uuid)', 'EXECUTE') then
    raise exception 'Authenticated upload RPCs are missing';
  end if;
  if has_column_privilege('authenticated','public.materials','status','UPDATE')
    or has_column_privilege('authenticated','public.summaries','content','INSERT')
    or has_table_privilege('authenticated','public.chunk_embeddings','INSERT') then
    raise exception 'Generated content must remain backend-only';
  end if;
end;
$$;
select c.relname as table_name, c.relrowsecurity as rls_enabled
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r' order by c.relname;
select schemaname, tablename, indexname from pg_indexes
where schemaname = 'public' order by tablename, indexname;
select schemaname, tablename, policyname, cmd from pg_policies
where schemaname in ('public', 'storage')
order by schemaname, tablename, policyname;
select 'Note Stream deployed schema checks passed.' as result;
rollback;
