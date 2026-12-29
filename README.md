# Club

A mobile-first web app that helps a small club decide where to go and see who's coming. It runs in the phone's browser with nothing to install. Members join from a WhatsApp link and choose a nickname; the app never asks for an email, phone number or full name.

React, Vite and TypeScript, with Supabase for the database, live updates and anonymous sign-in. Hosted on Vercel.

## Set up Supabase

1. Create a project at [supabase.com](https://supabase.com/dashboard).
2. Open **Authentication → Sign In / Providers**, turn on **Allow anonymous sign-ins** and save.
3. Open **SQL Editor** and run each file in `supabase/migrations`, in order, one time each:
   1. `0001_clubs_and_joining.sql`
   2. `0002_events_and_answers.sql`
   3. `0003_places_prices_and_votes.sql`
   4. `0004_items_and_rules.sql`
   5. `0005_vote_types.sql`

Each file ends with "Success. No rows returned". Together they create the tables, the security rules and the live updates.

## Environment variables

| Name | Where to find it |
|---|---|
| `VITE_SUPABASE_URL` | **Connect** at the top of the Supabase project page |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | **Project Settings → API Keys**, starts with `sb_publishable_` |

Both are safe in the browser, because the database rules decide what each person can do.

**Never use a key that starts with `sb_secret_` or `eyJ`.** It bypasses every rule. Never put a secret in a variable whose name starts with `VITE_`, because those are visible to every visitor.

## Deploy on Vercel

1. In Vercel, choose **Add New → Project** and import this GitHub repository.
2. Add the two variables above for **Production** and **Preview**.
3. Deploy. `vercel.json` already makes links such as `/join/abc` and `/event/123` open correctly.

If the project isn't connected to GitHub, deploy from this folder with `vercel deploy --prod`. After changing a variable, deploy again.

When a change includes a new migration, run it in Supabase before deploying.

## Run it on your computer

You need Node.js 24.

```sh
npm install
npm run dev:local
```

This opens the app with a throwaway database that is erased when it stops. It has no live updates, so refresh to see other people's changes. To use the real Supabase project, copy `.env.example` to `.env.local`, fill it in and run `npm run dev`.

## Tests

| Command | What it checks |
|---|---|
| `npm test` | Security rules and deadlines, in a local Postgres |
| `npm run test:live` | The same rules plus live updates, on the project in `.env.local` |
| `npm run build` | Types and the production build |

`test:live` leaves a club named "Club live check" and a few anonymous users in the database. It also uses up part of Supabase's hourly limit on new anonymous users per internet connection. To remove what it leaves, run this in the SQL Editor:

```sql
delete from auth.users where id in (
  select m.user_id from public.members m join public.clubs c on c.id = m.club_id
  where c.name = 'Club live check'
) and id not in (
  select m.user_id from public.members m join public.clubs c on c.id = m.club_id
  where c.name <> 'Club live check'
);
delete from public.clubs where name = 'Club live check';
```

## How it stays private

- Row Level Security is on for every table. Members read only their own clubs.
- Joining, answering, voting and claiming items go through database functions that work out who you are, so nobody can act for someone else.
- Answers close when the event starts and votes close on time, by the database's clock.
- Invite codes are long and random, and are replaced when an organizer removes someone.
- Recovery codes are stored only as hashes. Five wrong codes block a person for 15 minutes.
- In a secret vote, nobody can see who chose what, and totals appear only after closing.
- Maps load from OpenStreetMap only when an organizer opens one, which shows OpenStreetMap their internet address.

## Good to know

- A member's identity lives in their browser. If they clear it or change phones, they need their recovery code (**Settings → Recovery code**).
- Prices are for information only. The app doesn't handle payments.
