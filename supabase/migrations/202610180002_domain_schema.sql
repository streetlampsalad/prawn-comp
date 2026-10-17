-- Complete domain schema and security DEFINER RPCs for Prawn Peeling Judging App (Issues #3 - #21)

-- 1. Peelers (family list across years)
create table if not exists public.peelers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now(),
  constraint peelers_name_not_empty check (char_length(btrim(name)) > 0)
);

create unique index if not exists peelers_name_lower_idx
  on public.peelers (lower(btrim(name)));

alter table public.peelers enable row level security;

create policy "Host full access on peelers"
  on public.peelers
  for all
  to authenticated
  using (public.is_host())
  with check (public.is_host());

-- 2. Competitions
create table if not exists public.competitions (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  year integer not null,
  deadline timestamptz null,
  rules text not null default '',
  stage text not null default 'setup',
  created_at timestamptz not null default now(),
  constraint competitions_name_not_empty check (char_length(btrim(name)) > 0),
  constraint competitions_stage_valid check (stage in ('setup', 'judging', 'closed'))
);

alter table public.competitions enable row level security;

create policy "Host full access on competitions"
  on public.competitions
  for all
  to authenticated
  using (public.is_host())
  with check (public.is_host());

-- 3. Criteria (per Competition)
create table if not exists public.criteria (
  id uuid primary key default gen_random_uuid(),
  competition_id uuid not null references public.competitions(id) on delete cascade,
  name text not null,
  description text not null default '',
  weight numeric(6,2) not null default 1,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  constraint criteria_name_not_empty check (char_length(btrim(name)) > 0),
  constraint criteria_weight_positive check (weight > 0)
);

create index if not exists criteria_competition_idx
  on public.criteria (competition_id, sort_order, created_at);

alter table public.criteria enable row level security;

create policy "Host full access on criteria"
  on public.criteria
  for all
  to authenticated
  using (public.is_host())
  with check (public.is_host());

-- 4. Prawns (one per Peeler per Competition)
create table if not exists public.prawns (
  id uuid primary key default gen_random_uuid(),
  competition_id uuid not null references public.competitions(id) on delete cascade,
  peeler_id uuid not null references public.peelers(id) on delete restrict,
  label text null,
  disqualified boolean not null default false,
  created_at timestamptz not null default now(),
  constraint prawns_unique_peeler_per_competition unique (competition_id, peeler_id)
);

create index if not exists prawns_competition_idx
  on public.prawns (competition_id, created_at);

alter table public.prawns enable row level security;

create policy "Host full access on prawns"
  on public.prawns
  for all
  to authenticated
  using (public.is_host())
  with check (public.is_host());

-- 5. Prawn Media
create table if not exists public.prawn_media (
  id uuid primary key default gen_random_uuid(),
  competition_id uuid not null references public.competitions(id) on delete cascade,
  prawn_id uuid not null references public.prawns(id) on delete cascade,
  storage_path text not null,
  kind text not null,
  mime_type text not null,
  byte_size bigint not null default 0,
  caption text not null default '',
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  constraint prawn_media_kind_valid check (kind in ('photo', 'video'))
);

create index if not exists prawn_media_prawn_idx
  on public.prawn_media (prawn_id, sort_order, created_at);

alter table public.prawn_media enable row level security;

create policy "Host full access on prawn_media"
  on public.prawn_media
  for all
  to authenticated
  using (public.is_host())
  with check (public.is_host());

-- 6. Judges (Nominated Judge if nominator_peeler_id is set, Bonus Judge if null)
create table if not exists public.judges (
  id uuid primary key default gen_random_uuid(),
  competition_id uuid not null references public.competitions(id) on delete cascade,
  name text not null,
  phone text not null default '',
  nominator_peeler_id uuid null references public.peelers(id) on delete restrict,
  invite_token text not null unique default encode(gen_random_bytes(24), 'hex'),
  opened_at timestamptz null,
  rules_confirmed_at timestamptz null,
  submitted_at timestamptz null,
  entered_by_host boolean not null default false,
  excluded boolean not null default false,
  top_pick_prawn_id uuid null references public.prawns(id) on delete set null,
  prawn_order jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  constraint judges_name_not_empty check (char_length(btrim(name)) > 0)
);

-- Each Peeler can nominate at most one Judge per Competition
create unique index if not exists judges_unique_nominator_per_competition
  on public.judges (competition_id, nominator_peeler_id)
  where nominator_peeler_id is not null;

create index if not exists judges_competition_idx
  on public.judges (competition_id, created_at);

alter table public.judges enable row level security;

create policy "Host full access on judges"
  on public.judges
  for all
  to authenticated
  using (public.is_host())
  with check (public.is_host());

-- 7. Scores (1-10 per Judge, Prawn, Criterion)
create table if not exists public.scores (
  id uuid primary key default gen_random_uuid(),
  competition_id uuid not null references public.competitions(id) on delete cascade,
  judge_id uuid not null references public.judges(id) on delete cascade,
  prawn_id uuid not null references public.prawns(id) on delete cascade,
  criterion_id uuid not null references public.criteria(id) on delete cascade,
  value integer not null,
  updated_at timestamptz not null default now(),
  constraint scores_value_range check (value >= 1 and value <= 10),
  constraint scores_unique_judge_prawn_criterion unique (judge_id, prawn_id, criterion_id)
);

create index if not exists scores_competition_idx
  on public.scores (competition_id, judge_id);

alter table public.scores enable row level security;

create policy "Host full access on scores"
  on public.scores
  for all
  to authenticated
  using (public.is_host())
  with check (public.is_host());

-- 8. Prawn Comments (optional per Judge & Prawn)
create table if not exists public.prawn_comments (
  id uuid primary key default gen_random_uuid(),
  competition_id uuid not null references public.competitions(id) on delete cascade,
  judge_id uuid not null references public.judges(id) on delete cascade,
  prawn_id uuid not null references public.prawns(id) on delete cascade,
  comment text not null default '',
  updated_at timestamptz not null default now(),
  constraint prawn_comments_unique_judge_prawn unique (judge_id, prawn_id)
);

create index if not exists prawn_comments_competition_idx
  on public.prawn_comments (competition_id, judge_id);

alter table public.prawn_comments enable row level security;

create policy "Host full access on prawn_comments"
  on public.prawn_comments
  for all
  to authenticated
  using (public.is_host())
  with check (public.is_host());

-- 9. Private Storage Bucket for Prawn Media
insert into storage.buckets (id, name, public, file_size_limit)
values ('prawn-media', 'prawn-media', false, 52428800)
on conflict (id) do update
set public = false,
    file_size_limit = 52428800;

-- Host storage policies
drop policy if exists "Host can manage prawn-media objects" on storage.objects;
create policy "Host can manage prawn-media objects"
  on storage.objects
  for all
  to authenticated
  using (bucket_id = 'prawn-media' and public.is_host())
  with check (bucket_id = 'prawn-media' and public.is_host());

-- 10. Judge SECURITY DEFINER RPCs (Judges have no Supabase Auth account; Invite Link token is validated server-side)

-- Load Judge session by Invite Link token (never exposes Peeler identities or storage names)
create or replace function public.judge_get_session(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_judge public.judges%rowtype;
  v_comp public.competitions%rowtype;
  v_order jsonb;
  v_prawns jsonb;
  v_criteria jsonb;
  v_scores jsonb;
  v_comments jsonb;
begin
  if p_token is null or char_length(btrim(p_token)) = 0 then
    return jsonb_build_object('status', 'invalid_token');
  end if;

  select * into v_judge
  from public.judges
  where invite_token = btrim(p_token);

  if not found then
    return jsonb_build_object('status', 'invalid_token');
  end if;

  select * into v_comp
  from public.competitions
  where id = v_judge.competition_id;

  if not found then
    return jsonb_build_object('status', 'invalid_token');
  end if;

  -- If Competition is in Setup, do not mark opened or expose prawns
  if v_comp.stage = 'setup' then
    return jsonb_build_object(
      'status', 'setup',
      'competition', jsonb_build_object(
        'id', v_comp.id,
        'name', v_comp.name,
        'year', v_comp.year,
        'stage', v_comp.stage
      ),
      'judge', jsonb_build_object(
        'id', v_judge.id,
        'name', v_judge.name
      )
    );
  end if;

  -- If Competition is Closed, show thanks page
  if v_comp.stage = 'closed' then
    return jsonb_build_object(
      'status', 'closed',
      'competition', jsonb_build_object(
        'id', v_comp.id,
        'name', v_comp.name,
        'year', v_comp.year,
        'stage', v_comp.stage
      ),
      'judge', jsonb_build_object(
        'id', v_judge.id,
        'name', v_judge.name,
        'submitted_at', v_judge.submitted_at
      )
    );
  end if;

  -- Stage is 'judging': mark opened_at on first open and ensure shuffled prawn_order is persisted
  if v_judge.opened_at is null then
    update public.judges
    set opened_at = now()
    where id = v_judge.id
    returning * into v_judge;
  end if;

  if jsonb_typeof(v_judge.prawn_order) <> 'array' or jsonb_array_length(v_judge.prawn_order) = 0 then
    select coalesce(jsonb_agg(sub.id), '[]'::jsonb)
    into v_order
    from (
      select p.id
      from public.prawns p
      where p.competition_id = v_comp.id
      order by random()
    ) sub;

    update public.judges
    set prawn_order = v_order
    where id = v_judge.id
    returning * into v_judge;
  end if;

  -- Fetch criteria
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', c.id,
        'name', c.name,
        'description', c.description,
        'weight', c.weight,
        'sort_order', c.sort_order
      )
      order by c.sort_order asc, c.created_at asc
    ),
    '[]'::jsonb
  )
  into v_criteria
  from public.criteria c
  where c.competition_id = v_comp.id;

  -- Fetch prawns in the judge's shuffled order (strictly anonymous: id, label, media)
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', p.id,
        'label', coalesce(p.label, '?'),
        'media', coalesce(
          (
            select jsonb_agg(
              jsonb_build_object(
                'id', m.id,
                'kind', m.kind,
                'mime_type', m.mime_type,
                'caption', m.caption,
                'sort_order', m.sort_order,
                'storage_path', m.storage_path
              )
              order by m.sort_order asc, m.created_at asc
            )
            from public.prawn_media m
            where m.prawn_id = p.id
          ),
          '[]'::jsonb
        )
      )
      order by coalesce(ord.pos, 999999) asc, p.label asc
    ),
    '[]'::jsonb
  )
  into v_prawns
  from public.prawns p
  left join lateral (
    select ordinality as pos
    from jsonb_array_elements_text(v_judge.prawn_order) with ordinality as elem(val, ordinality)
    where elem.val = p.id::text
    limit 1
  ) ord on true
  where p.competition_id = v_comp.id;

  -- Fetch judge's saved scores
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'prawn_id', s.prawn_id,
        'criterion_id', s.criterion_id,
        'value', s.value
      )
    ),
    '[]'::jsonb
  )
  into v_scores
  from public.scores s
  where s.judge_id = v_judge.id;

  -- Fetch judge's saved comments
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'prawn_id', pc.prawn_id,
        'comment', pc.comment
      )
    ),
    '[]'::jsonb
  )
  into v_comments
  from public.prawn_comments pc
  where pc.judge_id = v_judge.id;

  return jsonb_build_object(
    'status', 'judging',
    'competition', jsonb_build_object(
      'id', v_comp.id,
      'name', v_comp.name,
      'year', v_comp.year,
      'deadline', v_comp.deadline,
      'rules', v_comp.rules,
      'stage', v_comp.stage
    ),
    'judge', jsonb_build_object(
      'id', v_judge.id,
      'name', v_judge.name,
      'opened_at', v_judge.opened_at,
      'rules_confirmed_at', v_judge.rules_confirmed_at,
      'submitted_at', v_judge.submitted_at,
      'top_pick_prawn_id', v_judge.top_pick_prawn_id
    ),
    'criteria', v_criteria,
    'prawns', v_prawns,
    'scores', v_scores,
    'comments', v_comments
  );
end;
$$;

-- Confirm rules read by Judge
create or replace function public.judge_confirm_rules(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_judge public.judges%rowtype;
  v_comp public.competitions%rowtype;
begin
  select * into v_judge from public.judges where invite_token = btrim(p_token);
  if not found then
    raise exception 'Invalid invite link';
  end if;

  select * into v_comp from public.competitions where id = v_judge.competition_id;
  if v_comp.stage <> 'judging' then
    raise exception 'Competition is not currently open for judging';
  end if;

  update public.judges
  set rules_confirmed_at = coalesce(rules_confirmed_at, now()),
      opened_at = coalesce(opened_at, now())
  where id = v_judge.id
  returning * into v_judge;

  return jsonb_build_object('rules_confirmed_at', v_judge.rules_confirmed_at);
end;
$$;

-- Save a single Criterion Score for a Prawn (autosave)
create or replace function public.judge_save_score(
  p_token text,
  p_prawn_id uuid,
  p_criterion_id uuid,
  p_value integer
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_judge public.judges%rowtype;
  v_comp public.competitions%rowtype;
begin
  if p_value < 1 or p_value > 10 then
    raise exception 'Score must be a whole number between 1 and 10';
  end if;

  select * into v_judge from public.judges where invite_token = btrim(p_token);
  if not found then
    raise exception 'Invalid invite link';
  end if;

  if v_judge.submitted_at is not null then
    raise exception 'Scorecard has already been submitted and is locked';
  end if;

  select * into v_comp from public.competitions where id = v_judge.competition_id;
  if v_comp.stage <> 'judging' then
    raise exception 'Competition is not currently open for judging';
  end if;

  if not exists (
    select 1 from public.prawns where id = p_prawn_id and competition_id = v_comp.id
  ) then
    raise exception 'Invalid prawn for this competition';
  end if;

  if not exists (
    select 1 from public.criteria where id = p_criterion_id and competition_id = v_comp.id
  ) then
    raise exception 'Invalid criterion for this competition';
  end if;

  insert into public.scores (competition_id, judge_id, prawn_id, criterion_id, value, updated_at)
  values (v_comp.id, v_judge.id, p_prawn_id, p_criterion_id, p_value, now())
  on conflict (judge_id, prawn_id, criterion_id)
  do update set value = excluded.value, updated_at = now();

  -- Clear explicit top_pick_prawn_id whenever a score changes so stale tie-breaker choices cannot persist
  update public.judges
  set top_pick_prawn_id = null
  where id = v_judge.id and top_pick_prawn_id is not null;

  return jsonb_build_object('saved', true, 'updated_at', now());
end;
$$;

-- Save an optional Prawn Comment (autosave)
create or replace function public.judge_save_comment(
  p_token text,
  p_prawn_id uuid,
  p_comment text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_judge public.judges%rowtype;
  v_comp public.competitions%rowtype;
begin
  select * into v_judge from public.judges where invite_token = btrim(p_token);
  if not found then
    raise exception 'Invalid invite link';
  end if;

  if v_judge.submitted_at is not null then
    raise exception 'Scorecard has already been submitted and is locked';
  end if;

  select * into v_comp from public.competitions where id = v_judge.competition_id;
  if v_comp.stage <> 'judging' then
    raise exception 'Competition is not currently open for judging';
  end if;

  if not exists (
    select 1 from public.prawns where id = p_prawn_id and competition_id = v_comp.id
  ) then
    raise exception 'Invalid prawn for this competition';
  end if;

  insert into public.prawn_comments (competition_id, judge_id, prawn_id, comment, updated_at)
  values (v_comp.id, v_judge.id, p_prawn_id, coalesce(p_comment, ''), now())
  on conflict (judge_id, prawn_id)
  do update set comment = excluded.comment, updated_at = now();

  return jsonb_build_object('saved', true, 'updated_at', now());
end;
$$;

-- Set Top Pick tie-breaker choice
create or replace function public.judge_set_top_pick(
  p_token text,
  p_prawn_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_judge public.judges%rowtype;
  v_comp public.competitions%rowtype;
begin
  select * into v_judge from public.judges where invite_token = btrim(p_token);
  if not found then
    raise exception 'Invalid invite link';
  end if;

  if v_judge.submitted_at is not null then
    raise exception 'Scorecard has already been submitted and is locked';
  end if;

  select * into v_comp from public.competitions where id = v_judge.competition_id;
  if v_comp.stage <> 'judging' then
    raise exception 'Competition is not currently open for judging';
  end if;

  if p_prawn_id is not null and not exists (
    select 1 from public.prawns where id = p_prawn_id and competition_id = v_comp.id
  ) then
    raise exception 'Invalid prawn for this competition';
  end if;

  update public.judges
  set top_pick_prawn_id = p_prawn_id
  where id = v_judge.id;

  return jsonb_build_object('top_pick_prawn_id', p_prawn_id);
end;
$$;

-- Submit Scorecard after verifying completeness and Top Pick tie resolution
create or replace function public.judge_submit_scorecard(
  p_token text,
  p_chosen_top_pick_prawn_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_judge public.judges%rowtype;
  v_comp public.competitions%rowtype;
  v_expected_count integer;
  v_actual_count integer;
  v_highest_prawn_ids uuid[];
  v_final_top_pick uuid;
begin
  select * into v_judge from public.judges where invite_token = btrim(p_token);
  if not found then
    raise exception 'Invalid invite link';
  end if;

  if v_judge.submitted_at is not null then
    raise exception 'Scorecard has already been submitted';
  end if;

  select * into v_comp from public.competitions where id = v_judge.competition_id;
  if v_comp.stage <> 'judging' then
    raise exception 'Competition is not currently open for judging';
  end if;

  select (select count(*) from public.prawns where competition_id = v_comp.id) *
         (select count(*) from public.criteria where competition_id = v_comp.id)
  into v_expected_count;

  if v_expected_count = 0 then
    raise exception 'Competition has no prawns or criteria to score';
  end if;

  select count(*)
  into v_actual_count
  from public.scores s
  where s.judge_id = v_judge.id;

  if v_actual_count < v_expected_count then
    raise exception 'Please score every Criterion for every Prawn before submitting';
  end if;

  -- Compute highest-scoring prawn(s) for this judge
  with totals as (
    select
      p.id as prawn_id,
      sum((s.value::numeric) * c.weight) as judge_total
    from public.prawns p
    join public.scores s on s.prawn_id = p.id and s.judge_id = v_judge.id
    join public.criteria c on c.id = s.criterion_id
    where p.competition_id = v_comp.id
    group by p.id
  ),
  max_total as (
    select max(judge_total) as max_val from totals
  )
  select array_agg(t.prawn_id)
  into v_highest_prawn_ids
  from totals t
  cross join max_total m
  where t.judge_total = m.max_val;

  if array_length(v_highest_prawn_ids, 1) = 1 then
    v_final_top_pick := v_highest_prawn_ids[1];
  else
    v_final_top_pick := coalesce(p_chosen_top_pick_prawn_id, v_judge.top_pick_prawn_id);
    if v_final_top_pick is null or not (v_final_top_pick = any(v_highest_prawn_ids)) then
      raise exception 'Multiple Prawns are tied for your highest total. Please choose one of the tied Prawns as your Top Pick before submitting.';
    end if;
  end if;

  update public.judges
  set top_pick_prawn_id = v_final_top_pick,
      submitted_at = now(),
      opened_at = coalesce(opened_at, now()),
      rules_confirmed_at = coalesce(rules_confirmed_at, now())
  where id = v_judge.id
  returning * into v_judge;

  return jsonb_build_object(
    'submitted_at', v_judge.submitted_at,
    'top_pick_prawn_id', v_judge.top_pick_prawn_id
  );
end;
$$;

grant execute on function public.judge_get_session(text) to anon, authenticated;
grant execute on function public.judge_confirm_rules(text) to anon, authenticated;
grant execute on function public.judge_save_score(text, uuid, uuid, integer) to anon, authenticated;
grant execute on function public.judge_save_comment(text, uuid, text) to anon, authenticated;
grant execute on function public.judge_set_top_pick(text, uuid) to anon, authenticated;
grant execute on function public.judge_submit_scorecard(text, uuid) to anon, authenticated;
