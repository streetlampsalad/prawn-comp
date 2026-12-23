-- Judge Robo-Prawn can now be Family friendly or Adult, and can see the submitted Judges'
-- scorecards (SPEC-v13, ADR 0012). Existing rows were all kind and all blind, which is what
-- the defaults say.
alter table public.competitions
  add column if not exists ai_judge_tone text not null default 'family'
    check (ai_judge_tone in ('family', 'adult'));

alter table public.ai_verdicts
  add column if not exists tone text not null default 'family'
    check (tone in ('family', 'adult')),
  add column if not exists judges_seen_count integer not null default 0
    check (judges_seen_count >= 0);

comment on column public.competitions.ai_judge_tone is
  'Tone for the next AI Verdict: family or adult.';
comment on column public.ai_verdicts.tone is
  'Tone this AI Verdict was written in.';
comment on column public.ai_verdicts.judges_seen_count is
  'How many submitted Judges this AI Verdict was shown. 0 means it judged blind.';
