-- Migration: Add secondary Host email (jack.bares@bunnings.com.au) to host_allowlist
insert into public.host_allowlist (email)
values ('jack.bares@bunnings.com.au')
on conflict (email) do nothing;
