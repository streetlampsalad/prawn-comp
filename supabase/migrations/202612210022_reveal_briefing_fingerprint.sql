-- Fingerprint of the inputs (competition name, year, location nickname and coordinates)
-- the stored Location Briefing was generated from. When it still matches, regenerating
-- the Reveal skips the grounded Gemini call. Existing rows have no fingerprint, so
-- their briefing is regenerated once and then tracked.
alter table public.reveals
  add column if not exists briefing_fingerprint text;

comment on column public.reveals.briefing_fingerprint is
  'Hash of the inputs the current location_briefing was generated from.';
