begin;

create table public.material_conversions (
  id uuid primary key default gen_random_uuid(),
  material_id uuid not null,
  owner_id uuid not null,
  action text not null check (action in ('transcribe', 'translate', 'narrate')),
  status text not null default 'queued' check (status in ('queued', 'running', 'ready', 'failed')),
  error text,
  output_text text,
  audio_path text,
  lease uuid,
  lease_expires timestamptz,
  created_at timestamptz not null default now(),
  unique (material_id, action),
  foreign key (material_id, owner_id) references public.materials(id, owner_id) on delete cascade
);
alter table public.material_conversions enable row level security;
create policy owner_read on public.material_conversions for select to authenticated using (owner_id = auth.uid());
grant select on public.material_conversions to authenticated;
grant all on public.material_conversions to service_role;
create index material_conversions_pending on public.material_conversions(created_at) where status in ('queued', 'running');

create or replace function public.complete_material_upload(p_material_id uuid)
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
  update public.materials set status = 'ready', processing_error = null
    where id = p_material_id and owner_id = v_owner and status = 'uploading';
  return 'ready';
end;
$$;

update public.materials m set status = 'ready' where status = 'processing' and exists (
  select 1 from storage.objects o where o.bucket_id = m.storage_bucket and o.name = m.storage_path
);

create function public.enqueue_material_conversion(p_material_id uuid, p_action text)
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
  return job;
end;
$$;

create function public.claim_material_conversion() returns setof public.material_conversions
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
      and (q.action <> 'translate' or exists (
        select 1 from public.material_conversions t where t.material_id = q.material_id
          and t.action = 'transcribe' and t.status = 'ready'
      ))
    order by q.created_at limit 1 for update skip locked
  ) returning j.*;
end;
$$;

create function public.finish_material_conversion(p_id uuid, p_lease uuid, p_text text, p_chunks text[],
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
    delete from public.document_chunks where material_id = job.material_id;
    insert into public.document_chunks (owner_id, material_id, ordinal, content)
    select job.owner_id, job.material_id, (ordinality - 1)::integer, content
    from unnest(p_chunks) with ordinality as chunks(content, ordinality);
  end if;
  return true;
end;
$$;

insert into storage.buckets(id, name, public) values ('note-stream-narration', 'note-stream-narration', false);
create policy owner_narration_read on storage.objects for select to authenticated using (
  bucket_id = 'note-stream-narration' and exists (
    select 1 from public.material_conversions j where j.owner_id = auth.uid()
      and j.status = 'ready' and j.audio_path = name
  )
);

create function ns_private.enqueue_narration_cleanup() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.audio_path is not null then
    insert into public.storage_cleanup_jobs(owner_id, bucket_id, object_path)
    values (old.owner_id, 'note-stream-narration', old.audio_path)
    on conflict (bucket_id, object_path) do nothing;
  end if;
  return old;
end;
$$;
create trigger narration_cleanup after delete on public.material_conversions
for each row execute function ns_private.enqueue_narration_cleanup();

revoke all on function public.enqueue_material_conversion(uuid,text) from public, anon;
revoke all on function public.claim_material_conversion() from public, anon, authenticated;
revoke all on function public.finish_material_conversion(uuid,uuid,text,text[],text,text,text) from public, anon, authenticated;
grant execute on function public.enqueue_material_conversion(uuid,text) to authenticated;
grant execute on function public.claim_material_conversion() to service_role;
grant execute on function public.finish_material_conversion(uuid,uuid,text,text[],text,text,text) to service_role;
commit;
