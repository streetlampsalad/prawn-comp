-- Issue #66: Resumable Podium Clip turn progress columns
-- Tracks completed turns and last completed interaction id so multi-turn Omni Flash clips
-- can resume across serverless timeouts instead of getting stuck on `generating`.

alter table public.reveal_clips
  add column if not exists completed_turns integer not null default 0,
  add column if not exists last_completed_interaction_id text null;
