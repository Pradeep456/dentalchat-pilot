create table public.practice_demo_requests (
  id uuid primary key default gen_random_uuid(),
  practice_name text not null check (length(trim(practice_name)) between 1 and 120),
  work_email text not null check (length(trim(work_email)) between 3 and 254),
  created_at timestamptz not null default now()
);

create unique index practice_demo_requests_daily_idx on public.practice_demo_requests
  (work_email, lower(practice_name), ((created_at at time zone 'UTC')::date));

alter table public.practice_demo_requests enable row level security;
revoke all on public.practice_demo_requests from public, anon, authenticated, service_role;
grant insert on public.practice_demo_requests to service_role;
