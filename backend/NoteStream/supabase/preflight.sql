-- Read-only inventory before deployment. Contains structure, not private row data.
begin read only;
select version() as postgres_version;
select e.extname, e.extversion, n.nspname as extension_schema
from pg_extension e join pg_namespace n on n.oid = e.extnamespace
order by e.extname;
select table_schema, table_name, column_name, data_type, is_nullable
from information_schema.columns
where table_schema = 'public'
order by table_name, ordinal_position;
select schemaname, tablename, policyname, roles, cmd, qual, with_check
from pg_policies where schemaname in ('public', 'storage')
order by schemaname, tablename, policyname;
select n.nspname as schema_name, c.relname as conflicting_object
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relname in (
  'profiles','workspaces','folders','materials','transcripts','document_chunks','chunk_embeddings',
  'topics','topic_chunks','summaries','summary_citations','search_history','storage_cleanup_jobs','visible_materials'
);
select n.nspname as conflicting_schema from pg_namespace n where n.nspname = 'ns_private';
select p.proname as conflicting_function from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname in ('initialize_account','search_materials_keyword','search_materials_semantic');
select id, public, file_size_limit from storage.buckets where id = 'note-stream-materials';
select to_regclass('supabase_migrations.schema_migrations') as migration_history_table;
rollback;
