import { createServer } from 'node:http'
import { asUser, createDatabase, createUser } from './database.ts'

// A small stand-in for Supabase, for trying the app on this computer only.
// It runs the real migrations and security rules. It has no realtime, checks no
// signatures and forgets everything when it stops. Never deploy it.

const isName = (value: string) => /^[a-z_]+$/.test(value)
const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')

export async function startLocalServer(port: number) {
  const db = await createDatabase()

  const server = createServer(async (req, res) => {
    const send = (status: number, body?: unknown) => {
      res.writeHead(status, {
        'content-type': 'application/json',
        'access-control-allow-origin': '*',
        'access-control-allow-headers': '*, authorization',
        'access-control-allow-methods': '*',
      })
      res.end(body === undefined ? undefined : JSON.stringify(body))
    }
    if (req.method === 'OPTIONS') return send(200)

    try {
      const url = new URL(req.url ?? '/', 'http://local')
      let text = ''
      for await (const chunk of req) text += chunk
      const body = text ? JSON.parse(text) : {}

      if (url.pathname === '/auth/v1/signup') {
        const id = await createUser(db)
        const exp = Math.floor(Date.now() / 1000) + 30 * 86400
        const token = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: id, role: 'authenticated', exp })}.local`
        return send(200, {
          access_token: token, token_type: 'bearer', expires_in: 30 * 86400, expires_at: exp, refresh_token: id,
          user: { id, aud: 'authenticated', role: 'authenticated', is_anonymous: true, app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() },
        })
      }

      const payload = req.headers.authorization?.split('.')[1]
      const user: string | null = payload ? JSON.parse(Buffer.from(payload, 'base64url').toString()).sub : null

      const rpc = url.pathname.match(/^\/rest\/v1\/rpc\/([a-z_]+)$/)
      if (rpc) {
        const names = Object.keys(body)
        if (!names.every(isName)) return send(400, { message: 'bad request' })
        const args = names.map((name, i) => `${name} => $${i + 1}`).join(', ')
        const result = await asUser(db, user, (tx) =>
          tx.query<{ r: unknown }>(`select public.${rpc[1]}(${args}) as r`, Object.values(body)))
        return send(200, result.rows[0].r === '' ? null : result.rows[0].r)
      }

      const table = url.pathname.match(/^\/rest\/v1\/([a-z_]+)$/)?.[1]
      if (table) {
        const values: unknown[] = []
        const filters: string[] = []
        for (const [column, value] of url.searchParams) {
          if (!value.startsWith('eq.')) continue
          if (!isName(column)) return send(400, { message: 'bad request' })
          values.push(value.slice(3))
          filters.push(`${column}::text = $${values.length}`)
        }
        const where = filters.length ? ` where ${filters.join(' and ')}` : ''
        if (req.method === 'GET') {
          return send(200, (await asUser(db, user, (tx) => tx.query(`select * from public.${table}${where}`, values))).rows)
        }
        if (req.method === 'POST') {
          const columns = Object.keys(body)
          if (!columns.every(isName)) return send(400, { message: 'bad request' })
          const sql = `insert into public.${table} (${columns.join(', ')}) values (${columns.map((_, i) => `$${i + 1}`).join(', ')}) returning *`
          return send(201, (await asUser(db, user, (tx) => tx.query(sql, Object.values(body)))).rows)
        }
        if (req.method === 'DELETE' && where) {
          return send(200, (await asUser(db, user, (tx) => tx.query(`delete from public.${table}${where} returning *`, values))).rows)
        }
        if (req.method === 'PATCH' && where) {
          const columns = Object.keys(body)
          if (!columns.every(isName)) return send(400, { message: 'bad request' })
          const set = columns.map((c) => `${c} = $${values.push(body[c])}`).join(', ')
          return send(200, (await asUser(db, user, (tx) => tx.query(`update public.${table} set ${set}${where} returning *`, values))).rows)
        }
      }
      send(404, { message: 'not found' })
    } catch (error) {
      send(400, { message: error instanceof Error ? error.message : String(error) })
    }
  })

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', resolve)
  })
}
