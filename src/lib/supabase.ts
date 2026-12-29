import { createClient } from '@supabase/supabase-js'

const url: string | undefined = import.meta.env.VITE_SUPABASE_URL
const key: string | undefined = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY

export const isConfigured = Boolean(url && key)
export const supabase = createClient(url || 'http://not-configured.invalid', key || 'not-configured')

export async function currentUserId(): Promise<string | null> {
  const { data, error } = await supabase.auth.getSession()
  if (error) throw error
  return data.session?.user.id ?? null
}

let signingIn: Promise<string> | null = null

/** Signs in anonymously the first time someone creates, joins or recovers. */
export function ensureUser(): Promise<string> {
  signingIn ??= (async () => {
    const existing = await currentUserId()
    if (existing) return existing
    const { data, error } = await supabase.auth.signInAnonymously()
    if (error) throw error
    if (!data.user) throw new Error('unknown')
    return data.user.id
  })().finally(() => {
    signingIn = null
  })
  return signingIn
}
