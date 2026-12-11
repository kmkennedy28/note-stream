select
  to_regclass('public.material_conversions') is not null as conversion_table_exists,
  to_regprocedure('public.claim_assemblyai_transcription(uuid,uuid,boolean)') is not null as edge_claim_exists,
  exists (
    select 1 from storage.buckets where id = 'note-stream-materials' and not public
  ) as media_bucket_is_private,
  exists (
    select 1 from supabase_migrations.schema_migrations where version = '20261213000000'
  ) as migration_recorded,
  (select jsonb_object_agg(status, job_count)
   from (
     select status, count(*) as job_count from public.material_conversions
     where action = 'transcribe' group by status
   ) counts) as transcription_jobs;
