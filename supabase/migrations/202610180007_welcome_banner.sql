-- Issue #27: Optional Competition Welcome Banner image

alter table public.competitions
  add column if not exists welcome_banner_path text null;

create or replace function public.can_judge_read_media(p_storage_path text)
returns boolean
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  v_headers jsonb;
  v_token text;
  v_comp_id uuid;
  v_banner_path text;
begin
  begin
    v_headers := coalesce(current_setting('request.headers', true), '{}')::jsonb;
  exception when others then
    v_headers := '{}'::jsonb;
  end;

  v_token := btrim(coalesce(v_headers ->> 'x-judge-token', ''));
  if v_token = '' then
    return false;
  end if;

  select j.competition_id, c.welcome_banner_path
  into v_comp_id, v_banner_path
  from public.judges j
  join public.competitions c on c.id = j.competition_id
  where j.invite_token = v_token
    and c.stage = 'judging';

  if v_comp_id is null then
    return false;
  end if;

  if v_banner_path is not null and v_banner_path = p_storage_path then
    return true;
  end if;

  return exists (
    select 1
    from public.prawn_media m
    where m.competition_id = v_comp_id
      and m.storage_path = p_storage_path
  );
end;
$$;

create or replace function public.judge_get_session(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_judge public.judges%rowtype;
  v_comp public.competitions%rowtype;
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

  -- Stage is 'judging': mark opened_at on first open
  if v_judge.opened_at is null then
    update public.judges
    set opened_at = now()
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

  -- Fetch prawns in alphabetical order by Prawn Label (strictly anonymous: id, label, media)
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
      order by p.label asc nulls last, p.created_at asc
    ),
    '[]'::jsonb
  )
  into v_prawns
  from public.prawns p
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
      'stage', v_comp.stage,
      'welcome_banner_path', v_comp.welcome_banner_path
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
