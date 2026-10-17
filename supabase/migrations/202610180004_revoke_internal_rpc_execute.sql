-- Tighten EXECUTE grants on internal helper functions so anon cannot invoke them directly via /rest/v1/rpc
revoke execute on function public.is_host() from public, anon;
grant execute on function public.is_host() to authenticated;

revoke execute on function public.host_storage_bytes_used() from public, anon;
grant execute on function public.host_storage_bytes_used() to authenticated;
