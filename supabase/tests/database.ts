import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { PGlite, type Transaction } from '@electric-sql/pglite'

// The parts of Supabase that the migrations rely on, including its wide-open
// default grants, so the tests prove that the migrations close them.
const SUPABASE_BASE = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key default gen_random_uuid());
  create function auth.uid() returns uuid language sql stable as $$
    select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid
  $$;
  grant usage on schema auth, public to anon, authenticated;
  grant execute on function auth.uid() to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant all on functions to anon, authenticated;
  create publication supabase_realtime;
`

export async function createDatabase(): Promise<PGlite> {
  const db = new PGlite()
  await db.exec(SUPABASE_BASE)
  const folder = join(import.meta.dirname, '..', 'migrations')
  for (const file of (await readdir(folder)).filter((f) => f.endsWith('.sql')).sort()) {
    await db.exec(await readFile(join(folder, file), 'utf8'))
  }
  return db
}

export async function createUser(db: PGlite): Promise<string> {
  const result = await db.query<{ id: string }>('insert into auth.users default values returning id')
  return result.rows[0].id
}

/** Runs queries exactly as the app would: as this user, limited by every security rule. */
export function asUser<T>(
  db: PGlite,
  userId: string | null,
  run: (tx: Transaction) => Promise<T>,
  ip = '',
): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claims', $1, true)", [userId ? JSON.stringify({ sub: userId }) : ''])
    await tx.query("select set_config('request.headers', $1, true)", [ip ? JSON.stringify({ 'cf-connecting-ip': ip }) : ''])
    await tx.exec(`set local role ${userId ? 'authenticated' : 'anon'}`)
    return run(tx)
  })
}
