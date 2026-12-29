set search_path = public, extensions;

alter table public.practices
  add column widget_title text not null default 'DentalChat Assistant',
  add column welcome_message text not null default 'Hi! How can we help you today?';

alter table public.locations
  add column phone text,
  add column is_default boolean not null default false;

create unique index locations_one_default_idx on public.locations (practice_id) where is_default;

alter table public.conversations add column visitor_id text;

alter table public.leads
  add column email_sent boolean generated always as (delivery_status = 'sent') stored,
  add column email_sent_to text generated always as (notification_recipient) stored;

alter table public.document_chunks rename column title to page_title;

create or replace function public.create_practice_for_user()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.practices (owner_id, name, website_url, notification_email)
  values (
    new.id,
    left(coalesce(nullif(trim(new.raw_user_meta_data->>'practice_name'), ''), 'Dental practice'), 120),
    nullif(left(trim(new.raw_user_meta_data->>'website_url'), 2048), ''),
    coalesce(nullif(left(trim(new.raw_user_meta_data->>'notification_email'), 254), ''), new.email)
  );
  return new;
end;
$$;

create or replace function public.match_document_chunks(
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
  select d.id, d.practice_id, d.location_id, d.source_url, d.page_title,
         d.content, d.created_at, 1 - (d.embedding <=> p_query_embedding) as similarity
  from public.document_chunks d
  where d.practice_id = p_practice_id
    and d.embedding_model = p_embedding_model
    and (d.location_id is null or d.location_id = p_location_id)
    and 1 - (d.embedding <=> p_query_embedding) >= p_min_similarity
  order by d.embedding <=> p_query_embedding
  limit greatest(0, least(p_match_count, 50));
$$;

create or replace function public.replace_document_chunks(
  p_practice_id uuid,
  p_chunks jsonb,
  p_crawled_at timestamptz
)
returns void
language plpgsql security invoker set search_path = public, extensions
as $$
begin
  update public.practices set last_crawled_at = p_crawled_at where id = p_practice_id;
  if not found then raise exception 'Practice not found'; end if;

  delete from public.document_chunks where practice_id = p_practice_id;
  insert into public.document_chunks (practice_id, location_id, source_url, page_title, content, embedding, embedding_model)
  select p_practice_id, chunk.location_id, chunk.source_url, chunk.page_title, chunk.content,
         (chunk.embedding::text)::vector(1536), chunk.embedding_model
  from jsonb_to_recordset(p_chunks) as chunk(
    location_id uuid, source_url text, page_title text, content text, embedding jsonb, embedding_model text
  );
end;
$$;

create function public.save_location(p_practice_id uuid, p_location_id uuid, p_location jsonb)
returns public.locations
language plpgsql security invoker set search_path = public
as $$
declare
  saved public.locations;
begin
  perform 1 from public.practices where id = p_practice_id for update;
  if not found then raise exception 'Practice not found'; end if;

  if (p_location->>'is_default')::boolean then
    update public.locations set is_default = false
    where practice_id = p_practice_id and is_default and id is distinct from p_location_id;
  end if;
  if p_location_id is null then
    insert into public.locations (practice_id, name, address, email, phone, timezone, office_hours, is_default)
    values (p_practice_id, p_location->>'name', p_location->>'address', p_location->>'email',
      p_location->>'phone', p_location->>'timezone', p_location->'office_hours', coalesce((p_location->>'is_default')::boolean, false))
    returning * into saved;
  else
    update public.locations set name = p_location->>'name', address = p_location->>'address',
      email = p_location->>'email', phone = case when p_location ? 'phone' then p_location->>'phone' else phone end,
      timezone = p_location->>'timezone', office_hours = p_location->'office_hours',
      is_default = coalesce((p_location->>'is_default')::boolean, is_default)
    where practice_id = p_practice_id and id = p_location_id returning * into saved;
    if not found then raise exception 'Location not found'; end if;
  end if;
  return saved;
end;
$$;

revoke execute on function public.save_location(uuid, uuid, jsonb) from public, anon;
grant execute on function public.save_location(uuid, uuid, jsonb) to authenticated, service_role;

create function public.append_conversation_turn(
  p_practice_id uuid, p_conversation_id uuid, p_location_id uuid, p_messages jsonb, p_visitor_id text
)
returns public.conversations
language plpgsql security invoker set search_path = public
as $$
declare
  saved public.conversations;
begin
  update public.conversations
  set messages = messages || p_messages, location_id = p_location_id,
      visitor_id = coalesce(visitor_id, p_visitor_id), updated_at = now()
  where practice_id = p_practice_id and id = p_conversation_id
    and (visitor_id is null or visitor_id = p_visitor_id)
  returning * into saved;
  if not found then raise exception 'Conversation not found'; end if;
  return saved;
end;
$$;

revoke execute on function public.append_conversation_turn(uuid, uuid, uuid, jsonb, text) from public, anon, authenticated;
grant execute on function public.append_conversation_turn(uuid, uuid, uuid, jsonb, text) to service_role;
