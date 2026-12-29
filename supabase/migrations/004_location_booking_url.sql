alter table public.locations add column booking_url text;

create or replace function public.save_location(p_practice_id uuid, p_location_id uuid, p_location jsonb)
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
    insert into public.locations (practice_id, name, address, email, phone, timezone, office_hours, is_default, booking_url)
    values (p_practice_id, p_location->>'name', p_location->>'address', p_location->>'email',
      p_location->>'phone', p_location->>'timezone', p_location->'office_hours',
      coalesce((p_location->>'is_default')::boolean, false), p_location->>'booking_url')
    returning * into saved;
  else
    update public.locations set name = p_location->>'name', address = p_location->>'address',
      email = p_location->>'email', phone = case when p_location ? 'phone' then p_location->>'phone' else phone end,
      timezone = p_location->>'timezone', office_hours = p_location->'office_hours',
      is_default = coalesce((p_location->>'is_default')::boolean, is_default),
      booking_url = case when p_location ? 'booking_url' then p_location->>'booking_url' else booking_url end
    where practice_id = p_practice_id and id = p_location_id returning * into saved;
    if not found then raise exception 'Location not found'; end if;
  end if;
  return saved;
end;
$$;
