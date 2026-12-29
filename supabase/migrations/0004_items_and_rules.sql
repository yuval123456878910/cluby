-- Parts 4 and 5: what to bring, and club rules.

alter table public.clubs add column rules text not null default '' check (char_length(rules) <= 5000);
grant update (rules) on public.clubs to authenticated;

create table public.items (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null,
  club_id uuid not null,
  name text not null check (char_length(name) between 1 and 60 and name = btrim(name)),
  claimed_by uuid,
  created_at timestamptz not null default now(),
  foreign key (event_id, club_id) references public.events (id, club_id) on delete cascade,
  -- When a member leaves, their items become free again.
  foreign key (claimed_by, club_id) references public.members (id, club_id) on delete set null (claimed_by)
);
create index items_event on public.items (event_id, club_id);
create index items_claimed_by on public.items (claimed_by, club_id);

-- One UPDATE that only matches a free item, so two people can never both get it.
create function public.claim_item(p_item uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_member uuid;
begin
  select m.id into v_member from public.items i
    join public.members m on m.club_id = i.club_id and m.user_id = auth.uid() where i.id = p_item;
  if v_member is null then raise exception 'not_allowed'; end if;
  update public.items set claimed_by = v_member
    where id = p_item and (claimed_by is null or claimed_by = v_member);
  if not found then raise exception 'item_taken'; end if;
end $$;

create function public.release_item(p_item uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.items i set claimed_by = null from public.members m
    where i.id = p_item and m.id = i.claimed_by and m.user_id = auth.uid();
  if not found then raise exception 'not_allowed'; end if;
end $$;

alter table public.items enable row level security;
create policy "members read items" on public.items
  for select to authenticated using (private.is_member(club_id));
create policy "organizers add items" on public.items
  for insert to authenticated with check (private.is_organizer(club_id));
create policy "organizers delete items" on public.items
  for delete to authenticated using (private.is_organizer(club_id));

revoke all on public.items from public, anon, authenticated;
grant select, delete on public.items to authenticated;
grant insert (event_id, club_id, name) on public.items to authenticated;

revoke execute on function public.claim_item(uuid), public.release_item(uuid) from public, anon;
grant execute on function public.claim_item(uuid), public.release_item(uuid) to authenticated;

alter publication supabase_realtime add table public.items;
