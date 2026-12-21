-- Cache Gemini Files API handles per Prawn media row so AI Verdict re-runs do not
-- re-upload (and re-process video for) unchanged media. Files API uploads are kept by
-- Gemini for 48 hours; the app only reuses a handle younger than 46 hours and
-- re-checks it with files.get before use.
alter table public.prawn_media
  add column if not exists gemini_file_name text,
  add column if not exists gemini_file_uri text,
  add column if not exists gemini_file_uploaded_at timestamptz;

comment on column public.prawn_media.gemini_file_name is
  'Gemini Files API resource name (files/...) of the cached upload, if any.';
comment on column public.prawn_media.gemini_file_uri is
  'Gemini Files API URI of the cached upload, if any.';
comment on column public.prawn_media.gemini_file_uploaded_at is
  'When the cached Gemini upload was created; reused for under 46 hours.';
