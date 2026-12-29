-- Part 3: map locations, prices and votes on where to go.

alter table public.events
  add column lat double precision,
  add column lng double precision,
  add column price numeric(8, 2) check (price >= 0),
  add constraint events_location check (
    (lat is null) = (lng is null) and lat between -90 and 90 and lng between -180 and 180);
grant insert (lat, lng, price), update (lat, lng, price) on public.events to authenticated;

create table public.polls (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 80 and title = btrim(title)),
  closes_at timestamptz not null,
  hide_votes boolean not null default false,
  -- How many members voted. Kept by a trigger, so it also updates live in hidden votes.
  voted integer not null default 0,
  created_at timestamptz not null default now(),
  unique (id, club_id)
);
create index polls_club on public.polls (club_id);

create table public.poll_options (
  id uuid primary key default gen_random_uuid(),
  poll_id uuid not null,
  club_id uuid not null,
  position smallint not null check (position between 1 and 6),
  place text not null check (char_length(place) between 1 and 120 and place = btrim(place)),
  starts_at timestamptz not null,
  lat double precision,
  lng double precision,
  price numeric(8, 2) check (price >= 0),
  check ((lat is null) = (lng is null) and lat between -90 and 90 and lng between -180 and 180),
  unique (poll_id, position),
  unique (id, poll_id),
  foreign key (poll_id, club_id) references public.polls (id, club_id) on delete cascade
);

-- The primary key is what limits each member to one vote.
create table public.poll_votes (
  poll_id uuid not null,
  member_id uuid not null,
  club_id uuid not null,
  option_id uuid not null,
  primary key (poll_id, member_id),
  foreign key (poll_id, club_id) references public.polls (id, club_id) on delete cascade,
  foreign key (option_id, poll_id) references public.poll_options (id, poll_id) on delete cascade,
  foreign key (member_id, club_id) references public.members (id, club_id) on delete cascade
);
create index poll_votes_member on public.poll_votes (member_id, club_id);
create index poll_votes_option on public.poll_votes (option_id, poll_id);

-- At most one event per vote.
alter table public.events add column poll_id uuid unique references public.polls (id) on delete set null;

create function private.count_voters() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_poll uuid := coalesce(new.poll_id, old.poll_id);
begin
  update public.polls set voted = (select count(*) from public.poll_votes where poll_id = v_poll)
    where id = v_poll;
  return null;
end $$;
create trigger count_voters after insert or delete on public.poll_votes
  for each row execute function private.count_voters();

-- In a hidden vote you see only your own vote, even as an organizer.
create function private.can_see_vote(p_poll uuid, p_member uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.polls p join public.members me on me.club_id = p.club_id
    where p.id = p_poll and me.user_id = (select auth.uid()) and (not p.hide_votes or me.id = p_member)
  );
$$;

create function public.create_poll(p_club uuid, p_title text, p_closes_at timestamptz, p_hide_votes boolean, p_options jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_poll uuid;
begin
  perform private.require_organizer(p_club);
  if p_closes_at <= now() then raise exception 'past_time'; end if;
  if jsonb_typeof(p_options) <> 'array' or jsonb_array_length(p_options) not between 2 and 6 then
    raise exception 'option_count';
  end if;
  insert into public.polls (club_id, title, closes_at, hide_votes)
    values (p_club, btrim(p_title), p_closes_at, p_hide_votes) returning id into v_poll;
  insert into public.poll_options (poll_id, club_id, position, place, starts_at, lat, lng, price)
    select v_poll, p_club, o.position, btrim(o.value ->> 'place'), (o.value ->> 'starts_at')::timestamptz,
      (o.value ->> 'lat')::double precision, (o.value ->> 'lng')::double precision, (o.value ->> 'price')::numeric
    from jsonb_array_elements(p_options) with ordinality as o (value, position);
  if exists (select 1 from public.poll_options where poll_id = v_poll and starts_at <= p_closes_at) then
    raise exception 'closes_too_late';
  end if;
  return v_poll;
end $$;

create function public.cast_vote(p_poll uuid, p_option uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_poll public.polls; v_member uuid;
begin
  -- FOR UPDATE: voting and closing happen one at a time.
  select * into v_poll from public.polls where id = p_poll for update;
  select id into v_member from public.members where club_id = v_poll.club_id and user_id = auth.uid();
  if v_member is null then raise exception 'not_allowed'; end if;
  if v_poll.closes_at <= clock_timestamp() then raise exception 'poll_closed'; end if;
  if not exists (select 1 from public.poll_options where id = p_option and poll_id = p_poll) then
    raise exception 'not_allowed';
  end if;
  insert into public.poll_votes (poll_id, member_id, club_id, option_id)
    values (p_poll, v_member, v_poll.club_id, p_option)
    on conflict (poll_id, member_id) do update set option_id = excluded.option_id;
end $$;

create function public.close_poll(p_poll uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_poll public.polls;
begin
  select * into v_poll from public.polls where id = p_poll for update;
  perform private.require_organizer(v_poll.club_id);
  update public.polls set closes_at = clock_timestamp() where id = p_poll and closes_at > clock_timestamp();
end $$;

-- Totals per place. A hidden vote gives none until it closes.
create function public.poll_result(p_poll uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_poll public.polls; v_closed boolean;
begin
  select * into v_poll from public.polls where id = p_poll;
  if not found or not private.is_member(v_poll.club_id) then raise exception 'not_allowed'; end if;
  v_closed := v_poll.closes_at <= clock_timestamp();
  return jsonb_build_object('closed', v_closed, 'totals', case when v_closed or not v_poll.hide_votes then (
    select jsonb_object_agg(o.id, (select count(*) from public.poll_votes v where v.option_id = o.id))
    from public.poll_options o where o.poll_id = p_poll) end);
end $$;

-- One tap: the winner becomes an event. In a tie, the organizer picks one of the leaders.
create function public.create_event_from_poll(p_poll uuid, p_option uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_poll public.polls; v_option public.poll_options; v_event uuid; v_votes bigint; v_top bigint;
begin
  select * into v_poll from public.polls where id = p_poll for update;
  perform private.require_organizer(v_poll.club_id);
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

alter table public.polls enable row level security;
alter table public.poll_options enable row level security;
alter table public.poll_votes enable row level security;

create policy "members read polls" on public.polls
  for select to authenticated using (private.is_member(club_id));
create policy "organizers delete polls" on public.polls
  for delete to authenticated using (private.is_organizer(club_id));
create policy "members read options" on public.poll_options
  for select to authenticated using (private.is_member(club_id));
create policy "members read votes they may see" on public.poll_votes
  for select to authenticated using (private.can_see_vote(poll_id, member_id));

revoke all on public.polls, public.poll_options, public.poll_votes from public, anon, authenticated;
grant select, delete on public.polls to authenticated;
grant select on public.poll_options, public.poll_votes to authenticated;

revoke execute on function private.count_voters(), private.can_see_vote(uuid, uuid) from public, anon, authenticated;
grant execute on function private.can_see_vote(uuid, uuid) to authenticated;
revoke execute on function
  public.create_poll(uuid, text, timestamptz, boolean, jsonb), public.cast_vote(uuid, uuid), public.close_poll(uuid),
  public.poll_result(uuid), public.create_event_from_poll(uuid, uuid)
  from public, anon;
grant execute on function
  public.create_poll(uuid, text, timestamptz, boolean, jsonb), public.cast_vote(uuid, uuid), public.close_poll(uuid),
  public.poll_result(uuid), public.create_event_from_poll(uuid, uuid)
  to authenticated;

alter publication supabase_realtime add table public.polls, public.poll_votes;
