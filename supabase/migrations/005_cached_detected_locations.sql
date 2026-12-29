alter table public.practices
  add column detected_locations jsonb,
  add column detected_locations_crawled_at timestamptz;
