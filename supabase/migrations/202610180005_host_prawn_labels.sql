-- Issue #26: Host-chosen Prawn Labels (unique single letter A-Z per Competition)

-- Backfill any existing prawns missing a valid single-letter label with the next free letter in their competition
do $$
declare
  r record;
  v_letter text;
  v_idx integer;
begin
  for r in
    select id, competition_id
    from public.prawns
    where label is null or label !~ '^[A-Z]$'
    order by competition_id, created_at, id
  loop
    v_letter := null;
    for v_idx in 0..25 loop
      if not exists (
        select 1
        from public.prawns p2
        where p2.competition_id = r.competition_id
          and p2.label = chr(65 + v_idx)
      ) then
        v_letter := chr(65 + v_idx);
        exit;
      end if;
    end loop;

    if v_letter is not null then
      update public.prawns
      set label = v_letter
      where id = r.id;
    end if;
  end loop;
end $$;

alter table public.prawns
  drop constraint if exists prawns_label_valid;

alter table public.prawns
  add constraint prawns_label_valid
  check (label is null or label ~ '^[A-Z]$');

alter table public.prawns
  drop constraint if exists prawns_unique_label_per_competition;

alter table public.prawns
  add constraint prawns_unique_label_per_competition
  unique (competition_id, label);
