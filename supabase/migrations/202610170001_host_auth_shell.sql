-- Initial schema for Prawn Peeling Judging App (Issue #1)
-- Host access control and domain foundation

create table if not exists public.host_allowlist (
  email text primary key,
  created_at timestamptz not null default now()
);

alter table public.host_allowlist enable row level security;

-- Helper function to check whether the current authenticated user is an allowed Host
create or replace function public.is_host()
returns boolean
language sql
security definer
set search_path = ''
stable
as $$
  select exists (
    select 1
    from public.host_allowlist
    where lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;

-- Only an authenticated Host can read the allowlist
create policy "Host can read allowlist"
  on public.host_allowlist
  for select
  to authenticated
  using (public.is_host());

-- Seed initial Host email
insert into public.host_allowlist (email)
values ('jackbares@gmail.com')
on conflict (email) do nothing;
