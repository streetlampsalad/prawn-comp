-- Issue #58: Reveal foundation & full-screen web player
-- Strictly Host-only RLS (`public.is_host()`). Never exposed through Judge RPCs.

-- 1. Add hidden_in_reveal flag to prawn_comments
alter table public.prawn_comments
  add column if not exists hidden_in_reveal boolean not null default false;

-- 2. Reveals table (one per Competition)
create table if not exists public.reveals (
  id uuid primary key default gen_random_uuid(),
  competition_id uuid not null unique references public.competitions(id) on delete cascade,
  status text not null default 'ready' check (status in ('generating', 'ready', 'failed')),
  plan_fingerprint text not null,
  error_message text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_reveals_competition
  on public.reveals (competition_id);

-- 3. Reveal Lines table (one per beat in RevealPlan)
create table if not exists public.reveal_lines (
  id uuid primary key default gen_random_uuid(),
  reveal_id uuid not null references public.reveals(id) on delete cascade,
  competition_id uuid not null references public.competitions(id) on delete cascade,
  beat_key text not null,
  text text not null,
  edited_by_host boolean not null default false,
  source_fingerprint text not null,
  model_id text null,
  audio_path text null,
  audio_status text not null default 'pending' check (audio_status in ('pending', 'ready', 'failed')),
  audio_error text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (reveal_id, beat_key)
);

create index if not exists idx_reveal_lines_reveal
  on public.reveal_lines (reveal_id);

-- 4. Reveal Clips table (one per Podium place 1..3)
create table if not exists public.reveal_clips (
  id uuid primary key default gen_random_uuid(),
  reveal_id uuid not null references public.reveals(id) on delete cascade,
  competition_id uuid not null references public.competitions(id) on delete cascade,
  place integer not null,
  prawn_id uuid not null references public.prawns(id) on delete cascade,
  target_seconds integer not null,
  status text not null default 'pending' check (status in ('pending', 'generating', 'ready', 'failed')),
  model_id text null,
  gemini_interaction_id text null,
  storage_path text null,
  error_message text null,
  raw_error_code integer null,
  raw_error_status text null,
  raw_error_message text null,
  attempt_count integer not null default 1,
  source_fingerprint text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (reveal_id, place)
);

create index if not exists idx_reveal_clips_reveal
  on public.reveal_clips (reveal_id);

-- 5. Enable Row Level Security (Host-only)
alter table public.reveals enable row level security;
alter table public.reveal_lines enable row level security;
alter table public.reveal_clips enable row level security;

create policy "Host full access on reveals"
  on public.reveals
  for all
  to authenticated
  using (public.is_host())
  with check (public.is_host());

create policy "Host full access on reveal_lines"
  on public.reveal_lines
  for all
  to authenticated
  using (public.is_host())
  with check (public.is_host());

create policy "Host full access on reveal_clips"
  on public.reveal_clips
  for all
  to authenticated
  using (public.is_host())
  with check (public.is_host());

-- 6. Private Storage Bucket for Reveal Media (TTS audio & Podium Clips)
insert into storage.buckets (id, name, public, file_size_limit)
values ('reveal-media', 'reveal-media', false, 52428800)
on conflict (id) do update
set public = false,
    file_size_limit = 52428800;

drop policy if exists "Host can manage reveal-media objects" on storage.objects;
create policy "Host can manage reveal-media objects"
  on storage.objects
  for all
  to authenticated
  using (bucket_id = 'reveal-media' and public.is_host())
  with check (bucket_id = 'reveal-media' and public.is_host());

-- 7. Add Reveal tables to supabase_realtime publication for live Host updates
do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'reveals'
  ) then
    alter publication supabase_realtime add table public.reveals;
  end if;

  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'reveal_lines'
  ) then
    alter publication supabase_realtime add table public.reveal_lines;
  end if;

  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'reveal_clips'
  ) then
    alter publication supabase_realtime add table public.reveal_clips;
  end if;
end $$;
