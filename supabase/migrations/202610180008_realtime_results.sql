-- Issue #31: Live results with live indicator
-- Add competitions, prawns, judges, scores, and prawn_comments to supabase_realtime publication
-- so the Host competition page receives live Postgres change events.
-- Host-only RLS policies on these tables remain unchanged.

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'competitions'
  ) then
    alter publication supabase_realtime add table public.competitions;
  end if;

  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'prawns'
  ) then
    alter publication supabase_realtime add table public.prawns;
  end if;

  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'judges'
  ) then
    alter publication supabase_realtime add table public.judges;
  end if;

  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'scores'
  ) then
    alter publication supabase_realtime add table public.scores;
  end if;

  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'prawn_comments'
  ) then
    alter publication supabase_realtime add table public.prawn_comments;
  end if;
end $$;
