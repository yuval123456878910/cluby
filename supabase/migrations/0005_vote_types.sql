-- Votes on places, times, food or anything else. Existing votes stay votes on places.

alter table public.polls
  add column kind text not null default 'place' check (kind in ('place', 'time', 'food', 'other'));

alter table public.poll_options
  add column label text check (char_length(label) between 1 and 120 and label = btrim(label)),
  alter column place drop not null,
  alter column starts_at drop not null,
  add constraint poll_options_not_empty check (coalesce(place, label) is not null or starts_at is not null);

-- p_kind is last and optional, so the previous version of the app keeps working.
drop function public.create_poll(uuid, text, timestamptz, boolean, jsonb);
create function public.create_poll(
  p_club uuid, p_title text, p_closes_at timestamptz, p_hide_votes boolean, p_options jsonb, p_kind text default 'place')
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_poll uuid; v_place boolean := p_kind = 'place'; v_text boolean := p_kind in ('food', 'other');
begin
  perform private.require_organizer(p_club);
  if p_closes_at <= now() then raise exception 'past_time'; end if;
  if jsonb_typeof(p_options) <> 'array' or jsonb_array_length(p_options) not between 2 and 6 then
    raise exception 'option_count';
  end if;
  insert into public.polls (club_id, title, closes_at, hide_votes, kind)
    values (p_club, btrim(p_title), p_closes_at, p_hide_votes, p_kind) returning id into v_poll;
  -- Each type keeps only its own details.
  insert into public.poll_options (poll_id, club_id, position, label, place, starts_at, lat, lng, price)
    select v_poll, p_club, o.position,
      case when v_text then btrim(o.value ->> 'label') end,
      case when v_place then btrim(o.value ->> 'place') end,
      case when not v_text then (o.value ->> 'starts_at')::timestamptz end,
      case when v_place then (o.value ->> 'lat')::double precision end,
      case when v_place then (o.value ->> 'lng')::double precision end,
      case when p_kind <> 'time' then (o.value ->> 'price')::numeric end
    from jsonb_array_elements(p_options) with ordinality as o (value, position);
  if exists (select 1 from public.poll_options where poll_id = v_poll and (
    (v_text and label is null) or (v_place and place is null) or (not v_text and starts_at is null))) then
    raise exception 'option_incomplete';
  end if;
  if exists (select 1 from public.poll_options where poll_id = v_poll and starts_at <= p_closes_at) then
    raise exception 'closes_too_late';
  end if;
  return v_poll;
end $$;

-- Same as before, except that only a vote on places holds enough to become an event.
create or replace function public.create_event_from_poll(p_poll uuid, p_option uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_poll public.polls; v_option public.poll_options; v_event uuid; v_votes bigint; v_top bigint;
begin
  select * into v_poll from public.polls where id = p_poll for update;
  perform private.require_organizer(v_poll.club_id);
  if v_poll.kind <> 'place' then raise exception 'not_allowed'; end if;
  if v_poll.closes_at > clock_timestamp() then raise exception 'poll_open'; end if;
  select id into v_event from public.events where poll_id = p_poll;
  if found then return v_event; end if;
  select * into v_option from public.poll_options where id = p_option and poll_id = p_poll;
  if not found then raise exception 'not_allowed'; end if;
  select count(*) into v_votes from public.poll_votes where option_id = p_option;
  select coalesce(max(n), 0) into v_top
    from (select count(*) as n from public.poll_votes where poll_id = p_poll group by option_id) counts;
  if v_votes < v_top then raise exception 'not_winner'; end if;
  insert into public.events (club_id, title, starts_at, place, lat, lng, price, poll_id)
    values (v_poll.club_id, v_poll.title, v_option.starts_at, v_option.place, v_option.lat, v_option.lng, v_option.price, p_poll)
    returning id into v_event;
  return v_event;
end $$;

revoke execute on function public.create_poll(uuid, text, timestamptz, boolean, jsonb, text) from public, anon;
grant execute on function public.create_poll(uuid, text, timestamptz, boolean, jsonb, text) to authenticated;
