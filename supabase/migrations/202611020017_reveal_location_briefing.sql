-- Issue #72: Location Briefing on reveals
alter table public.reveals
  add column if not exists location_briefing text null,
  add column if not exists briefing_status text not null default 'none'
    check (briefing_status in ('none', 'generating', 'ready', 'failed')),
  add column if not exists briefing_error text null;
