-- Issue #73: Opening Clip support on reveal_clips
alter table public.reveal_clips
  add column if not exists kind text not null default 'podium'
    check (kind in ('podium', 'opening'));

alter table public.reveal_clips
  alter column prawn_id drop not null;
