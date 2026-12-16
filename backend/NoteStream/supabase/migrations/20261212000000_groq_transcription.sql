begin;

create or replace function public.reserve_material_upload(
  p_folder_id uuid,
  p_name text,
  p_kind text,
  p_mime_type text,
  p_byte_size bigint
)
returns table(material_id uuid, storage_path text)
language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid := (select auth.uid());
  v_material_id uuid := gen_random_uuid();
  v_name text := btrim(p_name);
begin
  if v_owner is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_folder_id is null or not exists (
    select 1 from public.folders where id = p_folder_id and owner_id = v_owner
  ) then
    raise exception 'The selected folder is unavailable' using errcode = '42501';
  end if;
  if v_name is null or v_name = '' or char_length(v_name) > 255
     or position('/' in v_name) > 0 or position(chr(92) in v_name) > 0 then
    raise exception 'A valid file name is required' using errcode = '22023';
  end if;
  if p_kind is null or p_kind not in ('pdf', 'word', 'powerpoint', 'text', 'audio', 'video')
     or not (
       (p_kind = 'pdf' and lower(v_name) ~ '\.pdf$')
       or (p_kind = 'word' and lower(v_name) ~ '\.(doc|docx|rtf)$')
       or (p_kind = 'powerpoint' and lower(v_name) ~ '\.(ppt|pptx)$')
       or (p_kind = 'text' and lower(v_name) ~ '\.(txt|md|csv)$')
       or (p_kind = 'audio' and lower(v_name) ~ '\.(mp3|wav|m4a|ogg|flac|mpga)$')
       or (p_kind = 'video' and lower(v_name) ~ '\.(mp4|webm|mpeg)$')
     ) then
    raise exception 'Unsupported file type' using errcode = '22023';
  end if;
  if p_mime_type is null or btrim(p_mime_type) = '' or char_length(p_mime_type) > 255 then
    raise exception 'A valid MIME type is required' using errcode = '22023';
  end if;
  if p_byte_size is null or p_byte_size < 1 or p_byte_size > 52428800 then
    raise exception 'Files must be between 1 byte and 50 MiB' using errcode = '22023';
  end if;

  if p_kind in ('audio', 'video') and p_byte_size > 25000000 then
    raise exception 'Audio and video files must be 25 MB or smaller' using errcode = '22023';
  end if;

  storage_path := v_owner::text || '/' || v_material_id::text || '/' || v_name;
  material_id := v_material_id;
  insert into public.materials(
    id, owner_id, folder_id, name, kind, mime_type, byte_size, storage_path, status
  ) values (
    v_material_id, v_owner, p_folder_id, v_name, p_kind, btrim(p_mime_type), p_byte_size,
    storage_path, 'uploading'
  );
  return next;
end;
$$;

create or replace function public.complete_material_upload(p_material_id uuid)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid := (select auth.uid());
  material public.materials;
begin
  if v_owner is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  select m.* into material
    from public.materials m
    where m.id = p_material_id and m.owner_id = v_owner and m.status in ('uploading', 'ready') for no key update;
  if not found or not exists (
    select 1 from storage.objects
    where bucket_id = material.storage_bucket and name = material.storage_path
  ) then
    raise exception 'The uploaded file was not found' using errcode = '23514';
  end if;
  update public.materials set status = 'ready', processing_error = null
    where id = p_material_id and owner_id = v_owner and status = 'uploading';
  if material.kind in ('audio', 'video') then
    insert into public.material_conversions(material_id, owner_id, action)
    values (material.id, material.owner_id, 'transcribe')
    on conflict (material_id, action) do nothing;
  end if;
  return 'ready';
end;
$$;

create or replace function public.claim_material_conversion() returns setof public.material_conversions
language plpgsql set search_path = '' as $$
begin
  update public.material_conversions j set status = 'failed', error = 'Transcription failed. Retry translation to try again.'
  where j.action = 'translate' and j.status = 'queued' and exists (
    select 1 from public.material_conversions t where t.material_id = j.material_id
      and t.action = 'transcribe' and t.status = 'failed'
  );
  return query update public.material_conversions j set status = 'running', lease = gen_random_uuid(),
    lease_expires = now() + interval '20 minutes'
  where j.id = (
    select q.id from public.material_conversions q
    where (q.status = 'queued' or (q.status = 'running' and q.lease_expires < now()))
      and q.action <> 'transcribe'
      and (q.action <> 'translate' or exists (
        select 1 from public.material_conversions t where t.material_id = q.material_id
          and t.action = 'transcribe' and t.status = 'ready'
      ))
    order by q.created_at limit 1 for update skip locked
  ) returning j.*;
end;
$$;

-- Historical transcripts are already complete and should not consume Groq quota.
insert into public.material_conversions (material_id, owner_id, action, status, output_text)
select material_id, owner_id, 'transcribe', 'ready', content from public.transcripts
on conflict (material_id, action) do update set status = 'ready', output_text = excluded.output_text,
  error = null, lease = null, lease_expires = null
where material_conversions.status <> 'ready';

create function public.claim_groq_transcription(p_material_id uuid, p_owner_id uuid, p_retry boolean)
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

  if p_retry then
    insert into public.material_conversions(material_id, owner_id, action)
    values (source.id, source.owner_id, 'transcribe')
    on conflict (material_id, action) do nothing;
  end if;

  return query update public.material_conversions j set status = 'running',
    lease = gen_random_uuid(), lease_expires = now() + interval '3 minutes', error = null
  where j.material_id = source.id and j.action = 'transcribe'
    and (j.status = 'queued' or (p_retry and (
      j.status = 'failed' or (j.status = 'running' and j.lease_expires < now())
    )))
  returning j.id, j.lease, source.storage_bucket, source.storage_path,
    greatest(source.byte_size, actual_size);
end;
$$;
revoke all on function public.claim_groq_transcription(uuid,uuid,boolean) from public, anon, authenticated;
grant execute on function public.claim_groq_transcription(uuid,uuid,boolean) to service_role;
commit;
