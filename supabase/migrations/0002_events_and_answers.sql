-- Part 2: events and who's coming.

create table public.events (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 80 and title = btrim(title)),
  starts_at timestamptz not null,
  place text not null check (char_length(place) between 1 and 120 and place = btrim(place)),
  notes text not null default '' check (char_length(notes) <= 1000),
  created_at timestamptz not null default now(),
  unique (id, club_id)
);
create index events_club on public.events (club_id, starts_at);

-- club_id is part of both references, so an answer can never mix two clubs.
create table public.event_answers (
  event_id uuid not null,
  member_id uuid not null,
  club_id uuid not null,
  answer text not null check (answer in ('yes', 'maybe', 'no')),
  updated_at timestamptz not null default now(),
  primary key (event_id, member_id),
  foreign key (event_id, club_id) references public.events (id, club_id) on delete cascade,
  foreign key (member_id, club_id) references public.members (id, club_id) on delete cascade
);
create index event_answers_member on public.event_answers (member_id, club_id);
create index event_answers_club on public.event_answers (club_id);

-- The only way to answer. It takes no member, so you can only answer for yourself,
-- and it uses the database clock, so a phone's clock does not matter.
create function public.answer_event(p_event uuid, p_answer text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_event public.events; v_member uuid;
begin
  -- FOR SHARE: the start time cannot change halfway through.
  select * into v_event from public.events where id = p_event for share;
  select id into v_member from public.members
    where club_id = v_event.club_id and user_id = auth.uid();
  if v_member is null then raise exception 'not_allowed'; end if;
  if v_event.starts_at <= clock_timestamp() then raise exception 'event_started'; end if;
  insert into public.event_answers (event_id, member_id, club_id, answer)
    values (p_event, v_member, v_event.club_id, p_answer)
    on conflict (event_id, member_id) do update set answer = excluded.answer, updated_at = now();
end $$;

alter table public.events enable row level security;
alter table public.event_answers enable row level security;

create policy "members read events" on public.events
  for select to authenticated using (private.is_member(club_id));
create policy "organizers add events" on public.events
  for insert to authenticated with check (private.is_organizer(club_id));
create policy "organizers edit events" on public.events
  for update to authenticated using (private.is_organizer(club_id)) with check (private.is_organizer(club_id));
create policy "organizers delete events" on public.events
  for delete to authenticated using (private.is_organizer(club_id));
create policy "members read answers" on public.event_answers
  for select to authenticated using (private.is_member(club_id));

revoke all on public.events, public.event_answers from public, anon, authenticated;
grant select, delete on public.events to authenticated;
grant insert (club_id, title, starts_at, place, notes) on public.events to authenticated;
grant update (title, starts_at, place, notes) on public.events to authenticated;
grant select on public.event_answers to authenticated;

revoke execute on function public.answer_event(uuid, text) from public, anon;
grant execute on function public.answer_event(uuid, text) to authenticated;

alter publication supabase_realtime add table public.events, public.event_answers;
