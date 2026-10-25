-- Issue #44: Store raw Gemini error code, status, and message alongside friendly error_message on AI Verdicts

alter table public.ai_verdicts
  add column if not exists raw_error_code integer null,
  add column if not exists raw_error_status text null,
  add column if not exists raw_error_message text null,
  add column if not exists attempt_count integer not null default 1;
