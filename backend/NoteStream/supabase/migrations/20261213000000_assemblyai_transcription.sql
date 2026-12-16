begin;

alter table public.material_conversions
  add column assemblyai_job_id text unique,
  add column processing_started_at timestamptz,
  add column completed_at timestamptz;

-- A previous provider's active attempt cannot publish after this migration.
update public.material_conversions set status = 'queued', error = null,
  lease = null, lease_expires = null
where action = 'transcribe' and status = 'running';

revoke execute on function public.claim_groq_transcription(uuid,uuid,boolean) from service_role;

create function public.claim_assemblyai_transcription(p_material_id uuid, p_owner_id uuid, p_retry boolean)
returns table(job_id uuid, claim_token uuid, bucket text, object_path text, byte_size bigint, provider_id text)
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

  if p_retry then
    insert into public.material_conversions(material_id, owner_id, action)
    values (source.id, source.owner_id, 'transcribe')
    on conflict (material_id, action) do nothing;

    -- Recover a missed callback by retrieving the existing provider job.
    return query select j.id, j.lease, source.storage_bucket, source.storage_path,
      greatest(source.byte_size, actual_size), j.assemblyai_job_id
    from public.material_conversions j
    where j.material_id = source.id and j.action = 'transcribe' and j.status = 'running'
      and j.assemblyai_job_id is not null;
    if found then return; end if;
  end if;

  return query update public.material_conversions j set status = 'running', lease = gen_random_uuid(),
    lease_expires = now() + interval '3 minutes', processing_started_at = now(),
    completed_at = null, error = null, assemblyai_job_id = null
  where j.material_id = source.id and j.action = 'transcribe'
    and (j.status = 'queued' or (p_retry and (
      j.status = 'failed' or (j.status = 'running' and j.assemblyai_job_id is null and j.lease_expires < now())
    )))
  returning j.id, j.lease, source.storage_bucket, source.storage_path,
    greatest(source.byte_size, actual_size), j.assemblyai_job_id;
end;
$$;

create function public.register_assemblyai_transcription(p_id uuid, p_claim uuid, p_provider_id text)
returns boolean language plpgsql set search_path = '' as $$
begin
  update public.material_conversions set assemblyai_job_id = p_provider_id, lease_expires = null
  where id = p_id and lease = p_claim and action = 'transcribe' and status = 'running'
    and (assemblyai_job_id is null or assemblyai_job_id = p_provider_id);
  return found;
end;
$$;

create function public.complete_assemblyai_transcription(p_id uuid, p_claim uuid, p_provider_id text,
  p_text text, p_chunks text[], p_language text, p_error text, p_duration double precision)
returns boolean language plpgsql set search_path = '' as $$
declare
  material uuid;
begin
  update public.material_conversions set assemblyai_job_id = p_provider_id,
    lease_expires = now() + interval '1 minute', completed_at = now()
  where id = p_id and lease = p_claim and action = 'transcribe' and status = 'running'
    and (assemblyai_job_id is null or assemblyai_job_id = p_provider_id)
  returning material_id into material;
  if not found then return false; end if;
  perform public.finish_material_conversion(p_id, p_claim, p_text, p_chunks, null, p_error, p_language);
  if p_error is null and p_duration is not null then
    update public.transcripts set duration_seconds = p_duration where material_id = material;
  end if;
  return true;
end;
$$;

create or replace function public.enqueue_material_conversion(p_material_id uuid, p_action text)
returns public.material_conversions language plpgsql security definer set search_path = '' as $$
declare
  material public.materials;
  job public.material_conversions;
begin
  select * into material from public.materials
    where id = p_material_id and owner_id = auth.uid() and status = 'ready' for no key update;
  if not found or not exists (select 1 from storage.objects
      where bucket_id = material.storage_bucket and name = material.storage_path) then
    raise exception 'The uploaded material is unavailable' using errcode = '42501';
  end if;
  if p_action is null or not (
    (material.kind in ('audio','video') and p_action in ('transcribe','translate'))
    or (material.kind in ('text','pdf','word','powerpoint') and p_action = 'narrate')
  ) then raise exception 'Unsupported conversion' using errcode = '22023'; end if;

  if p_action = 'translate' then
    perform public.enqueue_material_conversion(p_material_id, 'transcribe');
  end if;

  insert into public.material_conversions as existing (material_id, owner_id, action)
  values (material.id, material.owner_id, p_action)
  on conflict (material_id, action) do update set
    status = case when existing.status = 'failed' then 'queued' else existing.status end,
    error = case when existing.status = 'failed' then null else existing.error end
  returning * into job;
  job.lease := null;
  job.assemblyai_job_id := null;
  return job;
end;
$$;

-- Lease tokens and provider IDs are for server-to-server use only.
revoke select on public.material_conversions from authenticated;
grant select (id, material_id, owner_id, action, status, error, output_text, audio_path, lease_expires,
  created_at, processing_started_at, completed_at) on public.material_conversions to authenticated;

revoke all on function public.claim_assemblyai_transcription(uuid,uuid,boolean),
  public.register_assemblyai_transcription(uuid,uuid,text),
  public.complete_assemblyai_transcription(uuid,uuid,text,text,text[],text,text,double precision)
from public, anon, authenticated;
grant execute on function public.claim_assemblyai_transcription(uuid,uuid,boolean),
  public.register_assemblyai_transcription(uuid,uuid,text),
  public.complete_assemblyai_transcription(uuid,uuid,text,text,text[],text,text,double precision)
to service_role;
commit;
