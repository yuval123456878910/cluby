-- Part 1: clubs, members, invites and recovery codes.
-- Everything is blocked unless it is granted here.

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

-- ---------------------------------------------------------------- tables

create table public.clubs (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 60 and name = btrim(name)),
  created_at timestamptz not null default now()
);

create table public.members (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  nickname text not null check (char_length(nickname) between 1 and 24 and nickname = btrim(nickname)),
  role text not null default 'member' check (role in ('organizer', 'member')),
  joined_at timestamptz not null default now(),
  unique (club_id, user_id),
  -- Lets later tables prove that a member belongs to the same club.
  unique (id, club_id)
);
create unique index members_nickname_per_club on public.members (club_id, lower(nickname));
create index members_user_id on public.members (user_id);

create table public.club_invites (
  club_id uuid primary key references public.clubs (id) on delete cascade,
  code text not null unique,
  created_at timestamptz not null default now()
);

-- Only the hash of a recovery code is ever stored.
create table public.recovery_codes (
  user_id uuid primary key references auth.users (id) on delete cascade,
  code_hash bytea not null unique,
  created_at timestamptz not null default now()
);

create table public.code_attempts (
  id bigint generated always as identity primary key,
  user_id uuid not null,
  ip text,
  attempted_at timestamptz not null default now()
);
create index code_attempts_user on public.code_attempts (user_id, attempted_at);
create index code_attempts_ip on public.code_attempts (ip, attempted_at);

-- ---------------------------------------------------------------- helpers

-- SECURITY DEFINER so that the policy on "members" does not call itself.
create function private.is_member(p_club uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.members m
    where m.club_id = p_club and m.user_id = (select auth.uid())
  );
$$;

create function private.is_organizer(p_club uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.members m
    where m.club_id = p_club and m.user_id = (select auth.uid()) and m.role = 'organizer'
  );
$$;

-- gen_random_uuid() is cryptographically random: 122 random bits per code.
create function private.new_invite_code() returns text
language sql volatile set search_path = '' as $$
  select replace(gen_random_uuid()::text, '-', '');
$$;

create function private.hash_code(p_code text) returns bytea
language sql immutable set search_path = '' as $$
  select sha256(convert_to(regexp_replace(lower(coalesce(p_code, '')), '[^0-9a-f]', '', 'g'), 'UTF8'));
$$;

create function private.require_user() returns uuid
language plpgsql stable set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  return auth.uid();
end $$;

create function private.require_organizer(p_club uuid) returns void
language plpgsql stable set search_path = '' as $$
begin
  if not private.is_organizer(p_club) then raise exception 'not_allowed'; end if;
end $$;

create function private.request_ip() returns text
language plpgsql stable set search_path = '' as $$
declare h jsonb := nullif(current_setting('request.headers', true), '')::jsonb;
begin
  return coalesce(h ->> 'cf-connecting-ip', btrim(split_part(h ->> 'x-forwarded-for', ',', 1)));
exception when others then
  return null;
end $$;

-- 5 wrong codes per person, or 30 per network, in 15 minutes.
create function private.too_many_attempts() returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare v_ip text := private.request_ip();
begin
  -- Parallel guesses by one person wait for each other.
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text, 0));
  delete from public.code_attempts where attempted_at < now() - interval '1 day';
  return (select count(*) >= 5 from public.code_attempts a
          where a.user_id = auth.uid() and a.attempted_at > now() - interval '15 minutes')
      or (v_ip is not null and
          (select count(*) >= 30 from public.code_attempts a
           where a.ip = v_ip and a.attempted_at > now() - interval '15 minutes'));
end $$;

create function private.record_failed_attempt() returns void
language sql volatile security definer set search_path = '' as $$
  insert into public.code_attempts (user_id, ip) values (auth.uid(), private.request_ip());
$$;

-- ---------------------------------------------------------------- functions the app calls
-- Functions that check codes RETURN errors: raising one would undo the attempt record.

create function public.create_club(p_name text, p_nickname text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_user uuid := private.require_user(); v_club uuid;
begin
  insert into public.clubs (name) values (btrim(p_name)) returning id into v_club;
  insert into public.members (club_id, user_id, nickname, role)
    values (v_club, v_user, btrim(p_nickname), 'organizer');
  insert into public.club_invites (club_id, code) values (v_club, private.new_invite_code());
  return v_club;
end $$;

create function public.preview_invite(p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_user uuid := private.require_user(); v_club public.clubs;
begin
  if private.too_many_attempts() then return jsonb_build_object('error', 'too_many_attempts'); end if;
  select c.* into v_club from public.club_invites i
    join public.clubs c on c.id = i.club_id where i.code = p_code;
  if not found then
    perform private.record_failed_attempt();
    return jsonb_build_object('error', 'invalid_code');
  end if;
  return jsonb_build_object(
    'club_id', v_club.id,
    'name', v_club.name,
    'already_member', exists (
      select 1 from public.members m where m.club_id = v_club.id and m.user_id = v_user));
end $$;

create function public.join_club(p_code text, p_nickname text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_user uuid := private.require_user(); v_club uuid;
begin
  if private.too_many_attempts() then return jsonb_build_object('error', 'too_many_attempts'); end if;
  -- FOR SHARE: a link being replaced right now cannot also be used.
  select i.club_id into v_club from public.club_invites i where i.code = p_code for share;
  if not found then
    perform private.record_failed_attempt();
    return jsonb_build_object('error', 'invalid_code');
  end if;
  if exists (select 1 from public.members m where m.club_id = v_club and m.user_id = v_user) then
    return jsonb_build_object('club_id', v_club);
  end if;
  begin
    insert into public.members (club_id, user_id, nickname) values (v_club, v_user, btrim(p_nickname));
  exception when unique_violation then
    return jsonb_build_object('error', 'nickname_taken');
  end;
  return jsonb_build_object('club_id', v_club);
end $$;

create function public.replace_invite(p_club uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare v_code text := private.new_invite_code();
begin
  perform private.require_organizer(p_club);
  update public.club_invites set code = v_code, created_at = now() where club_id = p_club;
  return v_code;
end $$;

create function public.set_member_role(p_member uuid, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_club uuid;
begin
  select club_id into v_club from public.members where id = p_member;
  if v_club is null then raise exception 'not_allowed'; end if;
  -- One role change per club at a time, so two organizers cannot demote each other.
  perform 1 from public.clubs where id = v_club for update;
  perform private.require_organizer(v_club);
  update public.members set role = p_role where id = p_member;
  if not exists (select 1 from public.members where club_id = v_club and role = 'organizer') then
    raise exception 'last_organizer';
  end if;
end $$;

-- An organizer removes someone, or a member leaves.
create function public.remove_member(p_member uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_user uuid := private.require_user(); v_target public.members;
begin
  select * into v_target from public.members where id = p_member;
  if not found then raise exception 'not_allowed'; end if;
  perform 1 from public.clubs where id = v_target.club_id for update;
  if v_target.user_id <> v_user then
    perform private.require_organizer(v_target.club_id);
    -- The removed person may still have the old link.
    update public.club_invites set code = private.new_invite_code(), created_at = now()
      where club_id = v_target.club_id;
  end if;
  delete from public.members where id = p_member;
  if not exists (select 1 from public.members where club_id = v_target.club_id and role = 'organizer') then
    raise exception 'last_organizer';
  end if;
end $$;

create function public.has_recovery_code() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.recovery_codes where user_id = auth.uid());
$$;

-- Returns the code once. Making a new one cancels the old one.
create function public.new_recovery_code() returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := private.require_user();
  -- 96 random bits: the first 12 hex digits of two random UUIDs.
  v_raw text := left(private.new_invite_code(), 12) || left(private.new_invite_code(), 12);
begin
  insert into public.recovery_codes (user_id, code_hash) values (v_user, private.hash_code(v_raw))
    on conflict (user_id) do update set code_hash = excluded.code_hash, created_at = now();
  return upper(rtrim(regexp_replace(v_raw, '(.{4})', '\1-', 'g'), '-'));
end $$;

-- Moves every club from the old phone to this one. The old phone loses access.
create function public.recover_access(p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_user uuid := private.require_user(); v_old uuid; v_moved integer;
begin
  if private.too_many_attempts() then return jsonb_build_object('error', 'too_many_attempts'); end if;
  select user_id into v_old from public.recovery_codes
    where code_hash = private.hash_code(p_code) for update;
  if not found then
    perform private.record_failed_attempt();
    return jsonb_build_object('error', 'invalid_code');
  end if;
  if v_old = v_user then return jsonb_build_object('clubs', 0); end if;

  -- If this phone already joined one of the same clubs, keep the original member
  -- (with their answers) and the higher of the two roles.
  update public.members o set role = 'organizer'
    from public.members n
    where o.user_id = v_old and n.user_id = v_user and n.club_id = o.club_id and n.role = 'organizer';
  delete from public.members n using public.members o
    where n.user_id = v_user and o.user_id = v_old and n.club_id = o.club_id;

  update public.members set user_id = v_user where user_id = v_old;
  get diagnostics v_moved = row_count;
  delete from public.recovery_codes where user_id = v_user;
  update public.recovery_codes set user_id = v_user where user_id = v_old;
  return jsonb_build_object('clubs', v_moved);
end $$;

-- ---------------------------------------------------------------- row level security

alter table public.clubs enable row level security;
alter table public.members enable row level security;
alter table public.club_invites enable row level security;
alter table public.recovery_codes enable row level security;
alter table public.code_attempts enable row level security;

create policy "members read their clubs" on public.clubs
  for select to authenticated using (private.is_member(id));
create policy "organizers edit their clubs" on public.clubs
  for update to authenticated using (private.is_organizer(id)) with check (private.is_organizer(id));
create policy "members read club members" on public.members
  for select to authenticated using (private.is_member(club_id));
create policy "organizers read the invite" on public.club_invites
  for select to authenticated using (private.is_organizer(club_id));
-- recovery_codes and code_attempts have no policies on purpose: nobody can read them.

-- ---------------------------------------------------------------- grants

revoke all on public.clubs, public.members, public.club_invites, public.recovery_codes, public.code_attempts
  from public, anon, authenticated;
grant select on public.clubs, public.members, public.club_invites to authenticated;
grant update (name) on public.clubs to authenticated;

revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function private.is_member(uuid), private.is_organizer(uuid) to authenticated;

revoke execute on function
  public.create_club(text, text), public.preview_invite(text), public.join_club(text, text),
  public.replace_invite(uuid), public.set_member_role(uuid, text), public.remove_member(uuid),
  public.has_recovery_code(), public.new_recovery_code(), public.recover_access(text)
  from public, anon;
grant execute on function
  public.create_club(text, text), public.preview_invite(text), public.join_club(text, text),
  public.replace_invite(uuid), public.set_member_role(uuid, text), public.remove_member(uuid),
  public.has_recovery_code(), public.new_recovery_code(), public.recover_access(text)
  to authenticated;

-- ---------------------------------------------------------------- realtime

alter publication supabase_realtime add table public.clubs, public.members;
