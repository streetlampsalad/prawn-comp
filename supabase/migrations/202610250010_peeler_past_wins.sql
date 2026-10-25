-- Issue #42: Peeler Past Wins (years a Peeler is recorded by the Host as having won)
-- Each year has at most one winner across all Peelers. Never exposed to Judges or AI Judge.

create table if not exists public.peeler_past_wins (
  id uuid primary key default gen_random_uuid(),
  peeler_id uuid not null references public.peelers(id) on delete cascade,
  year integer not null,
  created_at timestamptz not null default now(),
  constraint peeler_past_wins_year_four_digits check (
    year >= 1000 and year <= 9999 and year <= extract(year from now())::integer
  ),
  constraint peeler_past_wins_year_unique unique (year)
);

create index if not exists peeler_past_wins_peeler_year_idx
  on public.peeler_past_wins (peeler_id, year);

alter table public.peeler_past_wins enable row level security;

create policy "Host full access on peeler_past_wins"
  on public.peeler_past_wins
  for all
  to authenticated
  using (public.is_host())
  with check (public.is_host());
