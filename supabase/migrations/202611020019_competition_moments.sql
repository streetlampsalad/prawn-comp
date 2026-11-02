-- Issue #74: Competition Moments table and private storage bucket
-- Strictly Host-only RLS (`public.is_host()`). Never exposed to Judges.

create table if not exists public.competition_moments (
  id uuid primary key default gen_random_uuid(),
  competition_id uuid not null references public.competitions(id) on delete cascade,
  sort_order integer not null default 0,
  text text null,
  media_path text null,
  media_kind text null check (media_kind in ('photo', 'video')),
  mime_type text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint competition_moments_content_check check (
    (text is not null and length(btrim(text)) > 0) or media_path is not null
  )
);

create index if not exists idx_competition_moments_comp_sort
  on public.competition_moments (competition_id, sort_order, created_at);

alter table public.competition_moments enable row level security;

create policy "Host full access on competition_moments"
  on public.competition_moments
  for all
  to authenticated
  using (public.is_host())
  with check (public.is_host());

insert into storage.buckets (id, name, public, file_size_limit)
values ('competition-moments', 'competition-moments', false, 52428800)
on conflict (id) do update
set public = false,
    file_size_limit = 52428800;

create policy "Host can manage competition-moments objects"
  on storage.objects
  for all
  to authenticated
  using (bucket_id = 'competition-moments' and public.is_host())
  with check (bucket_id = 'competition-moments' and public.is_host());
