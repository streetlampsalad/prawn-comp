-- Issue #56: Host Tie-break position on prawns to settle Shared Places in the Ranking

alter table public.prawns
  add column if not exists tiebreak_position integer null;
