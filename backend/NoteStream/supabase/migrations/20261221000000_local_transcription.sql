begin;

-- Retire the remote callback before handing pending work to local workers.
drop function if exists public.complete_searchable_transcription(uuid,uuid,text,text,text[],text,text,double precision,jsonb);
drop function if exists public.claim_assemblyai_transcription(uuid,uuid,boolean);
drop function if exists public.register_assemblyai_transcription(uuid,uuid,text);
drop function if exists public.complete_assemblyai_transcription(uuid,uuid,text,text,text[],text,text,double precision);

update public.material_conversions
set status='queued', lease=null, lease_expires=null, processing_started_at=null, error=null
where action='transcribe' and status='running';

create or replace function public.request_transcription(p_material_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.material_conversions as job(material_id,owner_id,action)
  select id,owner_id,'transcribe' from public.materials
  where id=p_material_id and owner_id=auth.uid() and kind in ('audio','video') and status='ready'
  on conflict (material_id,action) do update set status='queued', error=null, lease=null, lease_expires=null,
    processing_started_at=null, completed_at=null
    where job.status='failed' or (job.status='running' and job.lease_expires < now());
end;
$$;
revoke all on function public.request_transcription(uuid) from public,anon;
grant execute on function public.request_transcription(uuid) to authenticated;

create or replace function public.claim_local_transcription(p_material_id uuid, p_owner_id uuid, p_retry boolean)
returns table(job_id uuid, claim_token uuid, bucket text, object_path text, byte_size bigint)
language plpgsql set search_path = '' as $$
declare
  source public.materials;
  actual_size bigint;
begin
  select * into source from public.materials
  where id = p_material_id and owner_id = p_owner_id and status = 'ready'
    and kind in ('audio', 'video') for no key update;
  if not found then return; end if;

  select case when o.metadata->>'size' ~ '^[0-9]{1,12}$' then (o.metadata->>'size')::bigint end
  into actual_size from storage.objects o
  where o.bucket_id = source.storage_bucket and o.name = source.storage_path;
  if not found then return; end if;

  return query update public.material_conversions j set status = 'running', lease = gen_random_uuid(),
    lease_expires = now() + interval '3 minutes', processing_started_at = now(),
    completed_at = null, error = null
  where j.material_id = source.id and j.action = 'transcribe'
    and (j.status = 'queued' or (p_retry and (
      (j.status = 'running' and j.lease_expires < now())
    )))
  returning j.id, j.lease, source.storage_bucket, source.storage_path,
    greatest(source.byte_size, actual_size);
end;
$$;

create or replace function public.complete_searchable_transcription(
  p_id uuid,p_claim uuid,p_text text,p_chunks text[],p_language text,p_error text,
  p_duration double precision,p_segments jsonb default null)
returns boolean language plpgsql set search_path='' as $$
declare material uuid;
begin
  if not public.finish_material_conversion(p_id,p_claim,p_text,p_chunks,null,p_error,p_language)
    then return false; end if;
  update public.material_conversions set completed_at=now() where id=p_id returning material_id into material;
  if p_error is null then
    update public.transcripts set search_segments=p_segments,duration_seconds=p_duration where material_id=material;
  end if;
  return true;
end;
$$;
revoke all on function public.claim_local_transcription(uuid,uuid,boolean),
 public.complete_searchable_transcription(uuid,uuid,text,text[],text,text,double precision,jsonb)
 from public,anon,authenticated;
grant execute on function public.claim_local_transcription(uuid,uuid,boolean),
 public.complete_searchable_transcription(uuid,uuid,text,text[],text,text,double precision,jsonb)
 to service_role;
notify pgrst, 'reload schema';
commit;
