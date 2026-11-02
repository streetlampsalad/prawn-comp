-- Issue #71: Competition Location (nickname + Google Places address search)
alter table public.competitions
  add column if not exists location_nickname text null,
  add column if not exists location_address text null,
  add column if not exists location_place_id text null,
  add column if not exists location_lat double precision null,
  add column if not exists location_lng double precision null;
