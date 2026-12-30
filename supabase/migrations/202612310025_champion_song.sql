-- The Champion's Song (SPEC-v16): one song per Reveal, made by Gemini or uploaded by the Host.
-- The file goes in the private reveal-media bucket, so the Host-only policies already cover it.
alter table public.reveals
  add column if not exists song_status text not null default 'none'
    check (song_status in ('none', 'generating', 'ready', 'failed')),
  add column if not exists song_source text null check (song_source in ('ai', 'upload')),
  add column if not exists song_path text null,
  add column if not exists song_lyrics text null,
  add column if not exists song_error text null,
  add column if not exists song_fingerprint text null,
  -- The request now being made, so an older one that finishes late is dropped.
  add column if not exists song_run_id uuid null;

-- Unchanged from 202612300024, except for which hand-edited lines go back to the script writer.
create or replace function public.host_swap_prawn_peelers(
  p_competition_id uuid,
  p_prawn_a uuid,
  p_peeler_a uuid,
  p_prawn_b uuid,
  p_peeler_b uuid
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_stage text;
  v_matched integer;
begin
  if p_prawn_a = p_prawn_b then
    raise exception 'Choose two different Prawns.';
  end if;

  select stage into v_stage
  from public.competitions
  where id = p_competition_id
  for update;

  if v_stage is null then
    raise exception 'Competition not found.';
  end if;
  if v_stage <> 'closed' then
    raise exception 'Peelers can only be swapped when the Competition is Closed.';
  end if;

  select count(*) into v_matched
  from (
    select 1
    from public.prawns
    where competition_id = p_competition_id
      and ((id = p_prawn_a and peeler_id = p_peeler_a)
        or (id = p_prawn_b and peeler_id = p_peeler_b))
    for update
  ) as locked;

  if v_matched <> 2 then
    raise exception 'These Prawns have changed. Refresh the page and try again.';
  end if;

  update public.prawns
  set peeler_id = case id when p_prawn_a then p_peeler_b else p_peeler_a end
  where id in (p_prawn_a, p_prawn_b);

  -- A hand-edited Unmask, finale, Hall of Shame or 1st-place line that names either Peeler is
  -- now wrong. 1st place is unmasked first, so all of its lines can name the champion.
  -- Regenerating out-of-date parts keeps hand edits, so hand them back to the script writer.
  -- Whole names only, with any punctuation in them taken literally: "Al" is not in "All hail".
  update public.reveal_lines as l
  set edited_by_host = false
  from public.peelers as p
  where l.competition_id = p_competition_id
    and l.edited_by_host
    and (l.beat_key in ('finale', 'hallOfShame')
      or l.beat_key like 'place-%/unmask'
      or l.beat_key like 'place-1/%')
    and p.id in (p_peeler_a, p_peeler_b)
    and l.text ~* ('(^|[^[:alnum:]])'
      || regexp_replace(p.name, '([^[:alnum:][:space:]])', '\\\1', 'g')
      || '($|[^[:alnum:]])');
end;
$$;

revoke execute on function public.host_swap_prawn_peelers(uuid, uuid, uuid, uuid, uuid)
  from public, anon;
grant execute on function public.host_swap_prawn_peelers(uuid, uuid, uuid, uuid, uuid)
  to authenticated;
