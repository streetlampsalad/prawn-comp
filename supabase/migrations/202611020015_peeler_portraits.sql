-- Issue #69 & ADR 0005: Peeler Portraits and Cartoon Portraits
alter table public.peelers
  add column if not exists portrait_path text null,
  add column if not exists cartoon_portrait_path text null,
  add column if not exists cartoon_status text not null default 'none'
    check (cartoon_status in ('none', 'pending', 'ready', 'failed')),
  add column if not exists cartoon_error text null,
  add column if not exists cartoon_model_id text null;

insert into storage.buckets (id, name, public, file_size_limit)
values ('peeler-portraits', 'peeler-portraits', false, 26214400)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'storage'
      and tablename = 'objects'
      and policyname = 'Host full access to peeler-portraits'
  ) then
    create policy "Host full access to peeler-portraits"
      on storage.objects
      for all
      to authenticated
      using (bucket_id = 'peeler-portraits' and public.is_host())
      with check (bucket_id = 'peeler-portraits' and public.is_host());
  end if;
end $$;
