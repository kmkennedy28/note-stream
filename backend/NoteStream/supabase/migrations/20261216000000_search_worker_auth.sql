begin;
create function public.is_search_worker() returns boolean
language sql stable security invoker set search_path='' as $$
  select current_user = 'service_role'
$$;
revoke all on function public.is_search_worker() from public,anon,authenticated;
grant execute on function public.is_search_worker() to service_role;
commit;
