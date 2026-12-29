create schema if not exists extensions;
create extension if not exists vector with schema extensions;
set search_path = public, extensions;

create table public.practices (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null unique references auth.users(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 120),
  website_url text,
  notification_email text not null,
  brand_color text not null default '#0f766e' check (brand_color ~ '^#[0-9a-fA-F]{6}$'),
  last_crawled_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.locations (
  id uuid primary key default gen_random_uuid(),
  practice_id uuid not null references public.practices(id) on delete cascade,
  name text not null,
  address text not null,
  email text,
  timezone text not null default 'UTC',
  office_hours jsonb not null default '{}' check (jsonb_typeof(office_hours) = 'object'),
  created_at timestamptz not null default now(),
  unique (practice_id, id)
);

create table public.document_chunks (
  id uuid primary key default gen_random_uuid(),
  practice_id uuid not null references public.practices(id) on delete cascade,
  location_id uuid,
  source_url text not null,
  title text not null,
  content text not null,
  embedding vector(1536) not null,
  embedding_model text not null,
  created_at timestamptz not null default now(),
  foreign key (practice_id, location_id) references public.locations(practice_id, id) on delete cascade
);

create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  practice_id uuid not null references public.practices(id) on delete cascade,
  location_id uuid,
  messages jsonb not null default '[]' check (jsonb_typeof(messages) = 'array'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (practice_id, id),
  foreign key (practice_id, location_id) references public.locations(practice_id, id) on delete set null (location_id)
);

create table public.leads (
  id uuid primary key default gen_random_uuid(),
  practice_id uuid not null references public.practices(id) on delete cascade,
  location_id uuid,
  conversation_id uuid,
  name text not null,
  phone text not null,
  email text not null,
  message text not null,
  intent text not null check (intent in ('appointment', 'new_patient', 'insurance', 'general_inquiry')),
  delivery_status text not null default 'pending' check (delivery_status in ('pending', 'sent', 'simulated', 'failed')),
  notification_recipient text,
  notified_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (practice_id, location_id) references public.locations(practice_id, id) on delete set null (location_id),
  foreign key (practice_id, conversation_id) references public.conversations(practice_id, id) on delete set null (conversation_id)
);

create index document_chunks_practice_model_location_idx on public.document_chunks (practice_id, embedding_model, location_id);
create index conversations_practice_updated_idx on public.conversations (practice_id, updated_at desc);
create index leads_practice_created_idx on public.leads (practice_id, created_at desc);

alter table public.practices enable row level security;
alter table public.locations enable row level security;
alter table public.document_chunks enable row level security;
alter table public.conversations enable row level security;
alter table public.leads enable row level security;

revoke all on public.practices, public.locations, public.document_chunks, public.conversations, public.leads from anon;
grant select, insert, update, delete on public.practices, public.locations, public.document_chunks, public.conversations, public.leads to authenticated, service_role;

create policy own_practice on public.practices for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

create policy own_locations on public.locations for all to authenticated
  using (practice_id in (select id from public.practices where owner_id = (select auth.uid())))
  with check (practice_id in (select id from public.practices where owner_id = (select auth.uid())));

create policy own_chunks on public.document_chunks for all to authenticated
  using (practice_id in (select id from public.practices where owner_id = (select auth.uid())))
  with check (practice_id in (select id from public.practices where owner_id = (select auth.uid())));

create policy own_conversations on public.conversations for all to authenticated
  using (practice_id in (select id from public.practices where owner_id = (select auth.uid())))
  with check (practice_id in (select id from public.practices where owner_id = (select auth.uid())));

create policy own_leads on public.leads for all to authenticated
  using (practice_id in (select id from public.practices where owner_id = (select auth.uid())))
  with check (practice_id in (select id from public.practices where owner_id = (select auth.uid())));

create function public.create_practice_for_user()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.practices (owner_id, name, notification_email)
  values (new.id, left(coalesce(nullif(trim(new.raw_user_meta_data->>'practice_name'), ''), 'Dental practice'), 120), new.email);
  return new;
end;
$$;

revoke all on function public.create_practice_for_user() from public, anon, authenticated;
create trigger create_practice_after_signup
  after insert on auth.users for each row
  when (new.email is not null)
  execute function public.create_practice_for_user();

create function public.match_document_chunks(
  p_practice_id uuid,
  p_query_embedding vector(1536),
  p_embedding_model text,
  p_location_id uuid default null,
  p_match_count integer default 5,
  p_min_similarity double precision default 0
)
returns table (
  id uuid, practice_id uuid, location_id uuid, source_url text, title text,
  content text, created_at timestamptz, similarity double precision
)
language sql stable security invoker set search_path = public, extensions
as $$
  select d.id, d.practice_id, d.location_id, d.source_url, d.title, d.content,
         d.created_at, 1 - (d.embedding <=> p_query_embedding) as similarity
  from public.document_chunks d
  where d.practice_id = p_practice_id
    and d.embedding_model = p_embedding_model
    and (d.location_id is null or d.location_id = p_location_id)
    and 1 - (d.embedding <=> p_query_embedding) >= p_min_similarity
  order by d.embedding <=> p_query_embedding
  limit greatest(0, least(p_match_count, 50));
$$;

revoke execute on function public.match_document_chunks(uuid, vector, text, uuid, integer, double precision) from public, anon;
grant execute on function public.match_document_chunks(uuid, vector, text, uuid, integer, double precision) to authenticated, service_role;

create function public.replace_document_chunks(
  p_practice_id uuid,
  p_chunks jsonb,
  p_crawled_at timestamptz
)
returns void
language plpgsql security invoker set search_path = public, extensions
as $$
begin
  update public.practices set last_crawled_at = p_crawled_at where id = p_practice_id;
  if not found then
    raise exception 'Practice not found';
  end if;

  delete from public.document_chunks where practice_id = p_practice_id;
  insert into public.document_chunks (practice_id, location_id, source_url, title, content, embedding, embedding_model)
  select p_practice_id, chunk.location_id, chunk.source_url, chunk.title, chunk.content,
         (chunk.embedding::text)::vector(1536), chunk.embedding_model
  from jsonb_to_recordset(p_chunks) as chunk(
    location_id uuid, source_url text, title text, content text, embedding jsonb, embedding_model text
  );
end;
$$;

revoke execute on function public.replace_document_chunks(uuid, jsonb, timestamptz) from public, anon;
grant execute on function public.replace_document_chunks(uuid, jsonb, timestamptz) to authenticated, service_role;
