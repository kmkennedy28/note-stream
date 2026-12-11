-- Run as postgres on a Supabase staging database with pgvector and pgmq.
begin;
create function pg_temp.check_result(ok boolean, description text) returns void language plpgsql as $$
begin
  if ok is distinct from true then raise exception 'FAIL: %', description; end if;
  raise notice 'PASS: %', description;
end
$$;
select set_config('search_test.owner',gen_random_uuid()::text,true);
select set_config('search_test.other',gen_random_uuid()::text,true);
select set_config('search_test.material',gen_random_uuid()::text,true);
select set_config('search_test.request',gen_random_uuid()::text,true);
insert into auth.users(id) values (current_setting('search_test.owner')::uuid),(current_setting('search_test.other')::uuid);
set local role authenticated;
select set_config('request.jwt.claim.sub',current_setting('search_test.owner'),true);
select public.initialize_account('hs_' || left(current_setting('search_test.owner'),8));
select set_config('search_test.parent',(select id::text from public.folders where is_default),true);
with inserted as (
  insert into public.folders(owner_id,workspace_id,parent_id,name)
  select owner_id,workspace_id,id,'Search fixture child' from public.folders where is_default returning id
) select set_config('search_test.child',id::text,true) from inserted;
reset role;
insert into public.materials(id,owner_id,folder_id,name,kind,mime_type,byte_size,storage_path,status)
values(current_setting('search_test.material')::uuid,current_setting('search_test.owner')::uuid,
 current_setting('search_test.child')::uuid,'Fixture','pdf','application/pdf',10,
 current_setting('search_test.owner')||'/'||current_setting('search_test.material')||'/fixture.pdf','ready');

select pg_temp.check_result(count(*)=1,'upload inserts one transactional extraction message')
from pgmq.q_search_extract where message->>'material'=current_setting('search_test.material');
update pgmq.q_search_extract set read_ct=1,vt=now()+interval '5 minutes'
where message->>'material'=current_setting('search_test.material');
select set_config('search_test.job',(select msg_id::text from pgmq.q_search_extract
  where message->>'material'=current_setting('search_test.material')),true);
set local role service_role;
select pg_temp.check_result(public.finish_search_job('search_extract',current_setting('search_test.job')::bigint,1,
  '[{"text":"Pyruvate and mitochondria","input":"Pyruvate and mitochondria","page":2},{"text":"Pyruvate again","input":"Pyruvate again","page":3}]'), 'extraction commits');
select pg_temp.check_result(not public.finish_search_job('search_extract',current_setting('search_test.job')::bigint,1,'[]'),
  'duplicate completion cannot overwrite committed chunks');
reset role;
update pgmq.q_search_embed set read_ct=1,vt=now()+interval '5 minutes'
where message->>'material'=current_setting('search_test.material');
select pg_temp.check_result(public.finish_search_job('search_embed',msg_id,1,
 ('[1'||repeat(',0',383)||']')::jsonb),'native 384-dimensional vector commits')
from pgmq.q_search_embed where message->>'material'=current_setting('search_test.material');
set local role authenticated;
select pg_temp.check_result(not has_function_privilege(current_user,'public.claim_search_job(text)','execute'),
  'authenticated role cannot operate the queues');
select public.begin_hybrid_search('pyruvate',current_setting('search_test.parent')::uuid,current_setting('search_test.request')::uuid);
select public.begin_hybrid_search('pyruvate',current_setting('search_test.parent')::uuid,current_setting('search_test.request')::uuid);
select pg_temp.check_result(count(*)=1,'private history is deduplicated') from public.search_history
where request_id=current_setting('search_test.request')::uuid;
select pg_temp.check_result(answer->>'mode'='hybrid' and jsonb_array_length(answer->'results')=1,
  'hybrid ranks descendant chunks and deduplicates material')
from public.search_materials_hybrid('pyruvate',current_setting('search_test.parent')::uuid,
 ('[1'||repeat(',0',383)||']')::extensions.vector) answer;
select pg_temp.check_result(jsonb_array_length(public.search_materials_hybrid('giraffes',null,null)->'results')=0,
  'keyword search returns no unrelated result');
select set_config('request.jwt.claim.sub',current_setting('search_test.other'),true);
select pg_temp.check_result(jsonb_array_length(public.search_materials_hybrid('pyruvate',null,null)->'results')=0,
  'direct RPC respects ownership');
select pg_temp.check_result(count(*)=0,'history is invisible to another account')
from public.search_history where request_id=current_setting('search_test.request')::uuid;
reset role;
select pg_temp.check_result((select count(*)=0 from public.backfill_search(null,50,true,false)
  where material_id=current_setting('search_test.material')::uuid),'backfill skips an indexed source');
delete from public.chunk_embeddings where chunk_id in (select id from public.document_chunks
  where material_id=current_setting('search_test.material')::uuid);
select pg_temp.check_result((select count(*)=1 from public.backfill_search(null,50,true,false)
  where material_id=current_setting('search_test.material')::uuid and stage='embedding'),
  'backfill detects missing vectors on an indexed source');
update public.materials set status='processing' where id=current_setting('search_test.material')::uuid;
update public.materials set status='ready' where id=current_setting('search_test.material')::uuid;
update pgmq.q_search_extract set read_ct=1,vt=now()+interval '5 minutes'
where message->>'material'=current_setting('search_test.material');
select set_config('search_test.job',(select msg_id::text from pgmq.q_search_extract
  where message->>'material'=current_setting('search_test.material')),true);
delete from public.materials where id=current_setting('search_test.material')::uuid;
select pg_temp.check_result(public.finish_search_job('search_extract',current_setting('search_test.job')::bigint,1,
  '[{"text":"Outdated","input":"Outdated"}]'), 'deleted-source delivery is discarded');
select pg_temp.check_result(not exists(select 1 from public.document_chunks
  where material_id=current_setting('search_test.material')::uuid),'late writes cannot recreate deleted chunks');
rollback;
