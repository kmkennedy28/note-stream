begin;

create function public.reserve_material_upload(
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
       or (p_kind = 'audio' and lower(v_name) ~ '\.(mp3|wav|m4a|aac|ogg|flac)$')
       or (p_kind = 'video' and lower(v_name) ~ '\.(mp4|mov|webm|m4v|avi)$')
     ) then
    raise exception 'Unsupported file type' using errcode = '22023';
  end if;
  if p_mime_type is null or btrim(p_mime_type) = '' or char_length(p_mime_type) > 255 then
    raise exception 'A valid MIME type is required' using errcode = '22023';
  end if;
  if p_byte_size is null or p_byte_size < 1 or p_byte_size > 52428800 then
    raise exception 'Files must be between 1 byte and 50 MiB' using errcode = '22023';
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

create function public.complete_material_upload(p_material_id uuid)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid := (select auth.uid());
  v_path text;
begin
  if v_owner is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  select m.storage_path into v_path
    from public.materials m
    where m.id = p_material_id and m.owner_id = v_owner and m.status = 'uploading';
  if v_path is null or not exists (
    select 1 from storage.objects
    where bucket_id = 'note-stream-materials' and name = v_path
  ) then
    raise exception 'The uploaded file was not found' using errcode = '23514';
  end if;
  update public.materials set status = 'processing', processing_error = null
    where id = p_material_id and owner_id = v_owner and status = 'uploading';
  return 'processing';
end;
$$;

create function public.fail_material_upload(p_material_id uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid := (select auth.uid());
begin
  if v_owner is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  update public.materials
    set status = 'failed', processing_error = 'File upload did not complete.'
    where id = p_material_id and owner_id = v_owner and status = 'uploading';
  if not found then
    raise exception 'The pending upload was not found' using errcode = '42501';
  end if;
end;
$$;

revoke all on function public.reserve_material_upload(uuid, text, text, text, bigint) from public, anon, authenticated;
revoke all on function public.complete_material_upload(uuid) from public, anon, authenticated;
revoke all on function public.fail_material_upload(uuid) from public, anon, authenticated;
grant execute on function public.reserve_material_upload(uuid, text, text, text, bigint) to authenticated;
grant execute on function public.complete_material_upload(uuid) to authenticated;
grant execute on function public.fail_material_upload(uuid) to authenticated;

commit;
