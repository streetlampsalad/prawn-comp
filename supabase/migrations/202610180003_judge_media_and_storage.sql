-- Allow validated Judge Invite Link token (via x-judge-token header) to generate expiring signed URLs for media in their Competition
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

  select j.competition_id
  into v_comp_id
  from public.judges j
  join public.competitions c on c.id = j.competition_id
  where j.invite_token = v_token
    and c.stage = 'judging';

  if v_comp_id is null then
    return false;
  end if;

  return exists (
    select 1
    from public.prawn_media m
    where m.competition_id = v_comp_id
      and m.storage_path = p_storage_path
  );
end;
$$;

grant execute on function public.can_judge_read_media(text) to anon, authenticated;

create policy "Judge with valid token can read competition prawn-media"
  on storage.objects
  for select
  to anon, authenticated
  using (
    bucket_id = 'prawn-media'
    and public.can_judge_read_media(name)
  );

-- Helper RPC for Host to compute total storage bytes used across all Competitions
create or replace function public.host_storage_bytes_used()
returns bigint
language sql
security definer
set search_path = public
stable
as $$
  select case
    when public.is_host() then coalesce((select sum(byte_size)::bigint from public.prawn_media), 0)
    else 0
  end;
$$;

grant execute on function public.host_storage_bytes_used() to authenticated;
