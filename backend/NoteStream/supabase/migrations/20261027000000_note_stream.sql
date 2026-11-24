-- Note Stream SRS v1: private, single-owner workspaces.
-- Deliberately fail on conflicting application objects rather than replacing them.
begin;

create schema if not exists extensions;
create extension if not exists vector with schema extensions;
create schema ns_private;
revoke all on schema ns_private from public, anon, authenticated;

create table public.profiles (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  username text not null check (username = btrim(username) and char_length(username) between 3 and 40),
  display_name text check (char_length(display_name) <= 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index profiles_username_unique on public.profiles (lower(username));

create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null unique references public.profiles(owner_id) on delete cascade,
  name text not null default 'My Workspace' check (btrim(name) <> ''),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, owner_id)
);

create table public.folders (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null,
  workspace_id uuid not null,
  parent_id uuid,
  name text not null check (btrim(name) <> ''),
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, owner_id),
  foreign key (workspace_id, owner_id) references public.workspaces(id, owner_id) on delete cascade,
  foreign key (parent_id, owner_id) references public.folders(id, owner_id) on delete cascade,
  check (parent_id is distinct from id),
  check (not is_default or parent_id is null)
);
create unique index folders_one_default on public.folders(workspace_id) where is_default;
create index folders_parent on public.folders(owner_id, parent_id);
create index folders_workspace on public.folders(workspace_id, owner_id);

create table public.materials (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(owner_id) on delete cascade,
  folder_id uuid not null,
  name text not null check (btrim(name) <> ''),
  kind text not null check (kind in ('pdf', 'word', 'powerpoint', 'text', 'audio', 'video')),
  mime_type text not null check (btrim(mime_type) <> ''),
  byte_size bigint not null check (byte_size > 0),
  storage_bucket text not null default 'note-stream-materials' check (storage_bucket = 'note-stream-materials'),
  storage_path text not null unique,
  status text not null default 'uploading' check (status in ('uploading', 'processing', 'ready', 'failed')),
  processing_error text,
  is_important boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, owner_id),
  foreign key (folder_id, owner_id) references public.folders(id, owner_id) on delete cascade,
  check (split_part(storage_path, '/', 1) = owner_id::text
     and split_part(storage_path, '/', 2) = id::text
     and split_part(storage_path, '/', 3) <> '')
);
create index materials_folder on public.materials(folder_id, owner_id);
create index materials_owner_status on public.materials(owner_id, status, created_at desc);

create table public.transcripts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null,
  material_id uuid not null unique,
  content text not null,
  language text,
  duration_seconds double precision check (duration_seconds >= 0 and duration_seconds < 'Infinity'::float8),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, owner_id),
  foreign key (material_id, owner_id) references public.materials(id, owner_id) on delete cascade
);

create table public.document_chunks (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null,
  material_id uuid not null,
  ordinal integer not null check (ordinal >= 0),
  content text not null check (btrim(content) <> ''),
  page_number integer check (page_number > 0),
  slide_number integer check (slide_number > 0),
  start_seconds double precision check (start_seconds >= 0 and start_seconds < 'Infinity'::float8),
  end_seconds double precision check (end_seconds >= start_seconds and end_seconds < 'Infinity'::float8),
  search_vector tsvector generated always as (to_tsvector('english'::regconfig, content)) stored,
  created_at timestamptz not null default now(),
  unique (id, owner_id),
  unique (material_id, ordinal),
  foreign key (material_id, owner_id) references public.materials(id, owner_id) on delete cascade,
  check (end_seconds is null or start_seconds is not null)
);
create index transcripts_owner on public.transcripts(owner_id);
create index chunks_owner on public.document_chunks(owner_id);
create index chunks_full_text on public.document_chunks using gin(search_vector);

-- No fixed dimensions or ANN index until an embedding model is selected.
create table public.chunk_embeddings (
  chunk_id uuid not null,
  owner_id uuid not null,
  model text not null check (btrim(model) <> ''),
  dimensions integer not null check (dimensions > 0),
  embedding extensions.vector not null,
  created_at timestamptz not null default now(),
  primary key (chunk_id, model),
  foreign key (chunk_id, owner_id) references public.document_chunks(id, owner_id) on delete cascade,
  check (extensions.vector_dims(embedding) = dimensions),
  check (extensions.vector_norm(embedding) > 0)
);
create index embeddings_owner_model on public.chunk_embeddings(owner_id, model, dimensions);

create table public.topics (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(owner_id) on delete cascade,
  name text not null check (btrim(name) <> ''),
  is_important boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, owner_id)
);
create unique index topics_name_unique on public.topics(owner_id, lower(name));

create table public.topic_chunks (
  topic_id uuid not null,
  chunk_id uuid not null,
  owner_id uuid not null,
  primary key (topic_id, chunk_id),
  foreign key (topic_id, owner_id) references public.topics(id, owner_id) on delete cascade,
  foreign key (chunk_id, owner_id) references public.document_chunks(id, owner_id) on delete cascade
);
create index topic_chunks_chunk on public.topic_chunks(chunk_id, owner_id);
create index topic_chunks_owner on public.topic_chunks(owner_id);

create table public.summaries (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(owner_id) on delete cascade,
  topic_id uuid,
  query text not null check (btrim(query) <> ''),
  content text,
  status text not null default 'pending' check (status in ('pending', 'processing', 'ready', 'failed')),
  processing_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, owner_id),
  foreign key (topic_id, owner_id) references public.topics(id, owner_id) on delete set null (topic_id),
  check (status <> 'ready' or nullif(btrim(content), '') is not null)
);
create index summaries_owner on public.summaries(owner_id, created_at desc);
create index summaries_topic on public.summaries(topic_id, owner_id);

create table public.summary_citations (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null,
  summary_id uuid not null,
  material_id uuid,
  source_name text not null,
  excerpt text not null,
  location jsonb not null default '{}'::jsonb check (jsonb_typeof(location) = 'object'),
  created_at timestamptz not null default now(),
  foreign key (summary_id, owner_id) references public.summaries(id, owner_id) on delete cascade,
  foreign key (material_id, owner_id) references public.materials(id, owner_id) on delete set null (material_id)
);
create index citations_summary on public.summary_citations(summary_id, owner_id);
create index citations_material on public.summary_citations(material_id, owner_id);
create index citations_owner on public.summary_citations(owner_id);

create table public.search_history (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(owner_id) on delete cascade,
  folder_id uuid,
  query text not null check (btrim(query) <> ''),
  mode text not null default 'keyword' check (mode in ('keyword', 'semantic')),
  status text not null default 'pending' check (status in ('pending', 'completed', 'failed')),
  result_count integer check (result_count >= 0),
  processing_error text,
  created_at timestamptz not null default now(),
  foreign key (folder_id, owner_id) references public.folders(id, owner_id) on delete set null (folder_id)
);
create index history_owner_date on public.search_history(owner_id, created_at desc);
create index history_folder on public.search_history(folder_id, owner_id);

-- Retain jobs after completion to prevent deleted object paths being reused.
-- No FK to profiles: jobs must survive account deletion.
create table public.storage_cleanup_jobs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null,
  bucket_id text not null,
  object_path text not null,
  attempts integer not null default 0 check (attempts >= 0),
  last_error text,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  unique (bucket_id, object_path)
);
create index cleanup_pending on public.storage_cleanup_jobs(created_at) where completed_at is null;

create function ns_private.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create function ns_private.guard_folder() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Serialize tree writes per owner so concurrent moves cannot introduce a cycle.
  perform pg_advisory_xact_lock(hashtextextended(coalesce(new.owner_id, old.owner_id)::text, 0));
  if tg_op = 'DELETE' then
    if old.is_default and exists (select 1 from public.workspaces where id = old.workspace_id) then
      raise exception 'The default folder cannot be deleted' using errcode = '23514';
    end if;
    return old;
  end if;
  if tg_op = 'UPDATE' then
    if new.owner_id <> old.owner_id or new.workspace_id <> old.workspace_id
       or new.is_default <> old.is_default or new.id <> old.id then
      raise exception 'Folder identity cannot be changed' using errcode = '23514';
    end if;
    if old.is_default and (new.name <> old.name or new.parent_id is not null) then
      raise exception 'The default folder cannot be renamed or moved' using errcode = '23514';
    end if;
  end if;
  if new.parent_id is not null and exists (
    with recursive ancestors as (
      select id, parent_id from public.folders where id = new.parent_id and owner_id = new.owner_id
      union
      select f.id, f.parent_id from public.folders f join ancestors a on f.id = a.parent_id
      where f.owner_id = new.owner_id
    ) select 1 from ancestors where id = new.id
  ) then
    raise exception 'A folder cannot be moved into itself or its descendants' using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger folders_guard before insert or update or delete on public.folders
for each row execute function ns_private.guard_folder();

create function ns_private.enqueue_storage_cleanup() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.storage_cleanup_jobs(owner_id, bucket_id, object_path)
  values (old.owner_id, old.storage_bucket, old.storage_path)
  on conflict (bucket_id, object_path) do nothing;
  return old;
end;
$$;
create trigger materials_cleanup after delete on public.materials
for each row execute function ns_private.enqueue_storage_cleanup();

create function ns_private.guard_material_storage() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and (new.id <> old.id or new.owner_id <> old.owner_id
    or new.storage_bucket <> old.storage_bucket or new.storage_path <> old.storage_path
    or new.kind <> old.kind or new.mime_type <> old.mime_type or new.byte_size <> old.byte_size) then
    raise exception 'Material identity and storage location are immutable' using errcode = '23514';
  end if;
  if exists (select 1 from public.storage_cleanup_jobs
             where bucket_id = new.storage_bucket and object_path = new.storage_path) then
    raise exception 'Deleted storage paths cannot be reused' using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger materials_storage_guard before insert or update on public.materials
for each row execute function ns_private.guard_material_storage();

create function ns_private.guard_transcript() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from public.materials
    where id = new.material_id and owner_id = new.owner_id and kind in ('audio', 'video')) then
    raise exception 'A transcript must belong to an audio or video material' using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger transcripts_guard before insert or update on public.transcripts
for each row execute function ns_private.guard_transcript();

-- Explicit onboarding after Auth signup avoids silently inventing usernames.
create function public.initialize_account(p_username text, p_display_name text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid := auth.uid();
  v_workspace uuid;
begin
  if v_owner is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_owner::text, 0));
  select id into v_workspace from public.workspaces where owner_id = v_owner;
  if v_workspace is not null then return v_workspace; end if;
  insert into public.profiles(owner_id, username, display_name)
    values (v_owner, btrim(p_username), p_display_name);
  insert into public.workspaces(owner_id) values (v_owner) returning id into v_workspace;
  insert into public.folders(owner_id, workspace_id, name, is_default)
    values (v_owner, v_workspace, 'Unfiled', true);
  return v_workspace;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array['profiles','workspaces','folders','materials','transcripts','topics','summaries'] loop
    execute format('create trigger touch_updated_at before update on public.%I for each row execute function ns_private.touch_updated_at()', t);
  end loop;
  foreach t in array array['profiles','workspaces','folders','materials','transcripts','document_chunks',
    'chunk_embeddings','topics','topic_chunks','summaries','summary_citations','search_history','storage_cleanup_jobs'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    if t <> 'storage_cleanup_jobs' then
      execute format('create policy owner_select on public.%I for select to authenticated using (owner_id = (select auth.uid()))', t);
      execute format('grant select on public.%I to authenticated', t);
    end if;
  end loop;
  foreach t in array array['profiles','workspaces','folders','materials','topics'] loop
    execute format('create policy owner_update on public.%I for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()))', t);
  end loop;
  foreach t in array array['folders','topics','summaries','search_history'] loop
    execute format('create policy owner_insert on public.%I for insert to authenticated with check (owner_id = (select auth.uid()))', t);
  end loop;
  foreach t in array array['folders','materials','topics','summaries','search_history'] loop
    execute format('create policy owner_delete on public.%I for delete to authenticated using (owner_id = (select auth.uid()))', t);
    execute format('grant delete on public.%I to authenticated', t);
  end loop;
end;
$$;

grant usage on schema public, extensions to authenticated, service_role;
grant update (username, display_name) on public.profiles to authenticated;
grant update (name) on public.workspaces to authenticated;
grant insert (owner_id, workspace_id, parent_id, name), update (parent_id, name) on public.folders to authenticated;
grant update (folder_id, name, is_important) on public.materials to authenticated;
grant insert (owner_id, name, is_important), update (name, is_important) on public.topics to authenticated;
grant insert (owner_id, topic_id, query) on public.summaries to authenticated;
grant insert (owner_id, folder_id, query, mode) on public.search_history to authenticated;

create view public.visible_materials with (security_invoker = true) as
select * from public.materials where status = 'ready';
revoke all on public.visible_materials from public, anon, authenticated;
grant select on public.visible_materials to authenticated, service_role;

-- These read-only RPCs deliberately do not log searches as a side effect.
-- The caller first inserts search_history; a trusted backend completes the entry.
create function public.search_materials_keyword(p_query text, p_folder_id uuid default null, p_limit integer default 20)
returns table(chunk_id uuid, material_id uuid, material_name text, excerpt text,
  page_number integer, slide_number integer, start_seconds double precision,
  end_seconds double precision, relevance double precision)
language sql stable security invoker set search_path = '' as $$
  with recursive folder_scope as (
    select id from public.folders where id = p_folder_id and owner_id = (select auth.uid())
    union all
    select f.id from public.folders f join folder_scope s on f.parent_id = s.id
    where f.owner_id = (select auth.uid())
  ), q as (select websearch_to_tsquery('english'::regconfig, p_query) as terms)
  select c.id, m.id, m.name, left(c.content, 1000), c.page_number, c.slide_number,
    c.start_seconds, c.end_seconds, ts_rank_cd(c.search_vector, q.terms)::double precision
  from public.document_chunks c join public.materials m on m.id = c.material_id
  cross join q
  where c.owner_id = (select auth.uid()) and m.status = 'ready'
    and c.search_vector @@ q.terms
    and (p_folder_id is null or m.folder_id in (select id from folder_scope))
  order by (m.is_important or exists (
    select 1 from public.topic_chunks tc join public.topics t on t.id = tc.topic_id
    where tc.chunk_id = c.id and t.is_important and t.owner_id = (select auth.uid())
  )) desc, ts_rank_cd(c.search_vector, q.terms) desc, c.id
  limit greatest(1, least(coalesce(p_limit, 20), 100));
$$;

create function public.search_materials_semantic(p_embedding extensions.vector, p_model text,
  p_folder_id uuid default null, p_limit integer default 20)
returns table(chunk_id uuid, material_id uuid, material_name text, excerpt text,
  page_number integer, slide_number integer, start_seconds double precision,
  end_seconds double precision, relevance double precision)
language plpgsql stable security invoker set search_path = '' as $$
begin
  if p_embedding is null or extensions.vector_norm(p_embedding) = 0 or nullif(btrim(p_model), '') is null then
    raise exception 'A model and nonzero query embedding are required' using errcode = '22023';
  end if;
  return query
  with recursive folder_scope as (
    select id from public.folders where id = p_folder_id and owner_id = (select auth.uid())
    union all
    select f.id from public.folders f join folder_scope s on f.parent_id = s.id
    where f.owner_id = (select auth.uid())
  ), compatible as materialized (
    select e.* from public.chunk_embeddings e
    where e.owner_id = (select auth.uid()) and e.model = p_model
      and e.dimensions = extensions.vector_dims(p_embedding)
  )
  select c.id, m.id, m.name, left(c.content, 1000), c.page_number, c.slide_number,
    c.start_seconds, c.end_seconds,
    1 - (e.embedding operator(extensions.<=>) p_embedding)
  from compatible e join public.document_chunks c on c.id = e.chunk_id
  join public.materials m on m.id = c.material_id
  where m.status = 'ready'
    and (p_folder_id is null or m.folder_id in (select id from folder_scope))
  order by (m.is_important or exists (
    select 1 from public.topic_chunks tc join public.topics t on t.id = tc.topic_id
    where tc.chunk_id = c.id and t.is_important and t.owner_id = (select auth.uid())
  )) desc, e.embedding operator(extensions.<=>) p_embedding, c.id
  limit greatest(1, least(coalesce(p_limit, 20), 100));
end;
$$;

-- Prevent recycling a deleted object's path while an asynchronous cleanup is pending.
create function ns_private.storage_path_available(p_bucket text, p_path text)
returns boolean language sql stable security definer set search_path = '' as $$
  select split_part(p_path, '/', 1) = (select auth.uid())::text
    and not exists (select 1 from public.storage_cleanup_jobs
                    where bucket_id = p_bucket and object_path = p_path);
$$;

insert into storage.buckets(id, name, public, file_size_limit)
values ('note-stream-materials', 'note-stream-materials', false, 52428800);

create policy ns_materials_storage_read on storage.objects for select to authenticated
using (bucket_id = 'note-stream-materials'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and ns_private.storage_path_available(bucket_id, name));
create policy ns_materials_storage_upload on storage.objects for insert to authenticated
with check (bucket_id = 'note-stream-materials'
  and name ~ ('^' || (select auth.uid())::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[^/]+$')
  and ns_private.storage_path_available(bucket_id, name));
-- No client UPDATE/DELETE policies: use fresh paths and backend cleanup.

revoke all on all functions in schema ns_private from public, anon, authenticated;
grant usage on schema ns_private to authenticated;
grant execute on function ns_private.storage_path_available(text, text) to authenticated;
revoke all on function public.initialize_account(text, text) from public, anon, authenticated;
revoke all on function public.search_materials_keyword(text, uuid, integer) from public, anon, authenticated;
revoke all on function public.search_materials_semantic(extensions.vector, text, uuid, integer) from public, anon, authenticated;
grant execute on function public.initialize_account(text, text) to authenticated;
grant execute on function public.search_materials_keyword(text, uuid, integer) to authenticated;
grant execute on function public.search_materials_semantic(extensions.vector, text, uuid, integer) to authenticated;

commit;
