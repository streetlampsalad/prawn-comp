-- Issue #32: AI Judge foundation — Competition settings & AI Verdict tables
-- Strictly Host-only RLS (`public.is_host()`). Never exposed through Judge RPCs.

-- 1. Add AI Judge settings columns to competitions
alter table public.competitions
  add column if not exists ai_judge_enabled boolean not null default false,
  add column if not exists ai_judge_count_in_results boolean not null default false,
  add column if not exists ai_last_model_id text null;

-- 2. AI Verdicts table
create table if not exists public.ai_verdicts (
  id uuid primary key default gen_random_uuid(),
  competition_id uuid not null references public.competitions(id) on delete cascade,
  model_id text not null,
  status text not null check (status in ('running', 'succeeded', 'failed')),
  gemini_interaction_id text null,
  started_at timestamptz not null default now(),
  finished_at timestamptz null,
  tokens_used integer null,
  error_message text null,
  overall_commentary text null,
  top_pick_prawn_id uuid null references public.prawns(id) on delete set null,
  created_at timestamptz not null default now()
);

-- Add active_ai_verdict_id FK to competitions
alter table public.competitions
  add column if not exists active_ai_verdict_id uuid null references public.ai_verdicts(id) on delete set null;

-- Enforce at most one running AI Verdict per Competition
create unique index if not exists idx_ai_verdicts_one_running_per_competition
  on public.ai_verdicts (competition_id)
  where status = 'running';

create index if not exists idx_ai_verdicts_competition_started
  on public.ai_verdicts (competition_id, started_at desc);

-- 3. AI Verdict Scores table (1-10 integer score per Prawn per Criterion)
create table if not exists public.ai_verdict_scores (
  id uuid primary key default gen_random_uuid(),
  verdict_id uuid not null references public.ai_verdicts(id) on delete cascade,
  competition_id uuid not null references public.competitions(id) on delete cascade,
  prawn_id uuid not null references public.prawns(id) on delete cascade,
  criterion_id uuid not null references public.criteria(id) on delete cascade,
  value smallint not null check (value between 1 and 10),
  created_at timestamptz not null default now(),
  unique (verdict_id, prawn_id, criterion_id)
);

create index if not exists idx_ai_verdict_scores_verdict
  on public.ai_verdict_scores (verdict_id);

-- 4. AI Verdict Comments table (per-Prawn comment from Judge Robo-Prawn)
create table if not exists public.ai_verdict_comments (
  id uuid primary key default gen_random_uuid(),
  verdict_id uuid not null references public.ai_verdicts(id) on delete cascade,
  competition_id uuid not null references public.competitions(id) on delete cascade,
  prawn_id uuid not null references public.prawns(id) on delete cascade,
  comment text not null default '',
  created_at timestamptz not null default now(),
  unique (verdict_id, prawn_id)
);

create index if not exists idx_ai_verdict_comments_verdict
  on public.ai_verdict_comments (verdict_id);

-- 5. Enable Row Level Security (Host-only; Judges have zero access)
alter table public.ai_verdicts enable row level security;
alter table public.ai_verdict_scores enable row level security;
alter table public.ai_verdict_comments enable row level security;

create policy "Host full access on ai_verdicts"
  on public.ai_verdicts
  for all
  to authenticated
  using (public.is_host())
  with check (public.is_host());

create policy "Host full access on ai_verdict_scores"
  on public.ai_verdict_scores
  for all
  to authenticated
  using (public.is_host())
  with check (public.is_host());

create policy "Host full access on ai_verdict_comments"
  on public.ai_verdict_comments
  for all
  to authenticated
  using (public.is_host())
  with check (public.is_host());

-- 6. Add AI Verdict tables to supabase_realtime publication for live Host updates
do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'ai_verdicts'
  ) then
    alter publication supabase_realtime add table public.ai_verdicts;
  end if;

  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'ai_verdict_scores'
  ) then
    alter publication supabase_realtime add table public.ai_verdict_scores;
  end if;

  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'ai_verdict_comments'
  ) then
    alter publication supabase_realtime add table public.ai_verdict_comments;
  end if;
end $$;
