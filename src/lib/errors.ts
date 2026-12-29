import type { Key } from '../i18n/he'

const KNOWN = ['invalid_code', 'invalid_recovery', 'too_many_attempts', 'nickname_taken', 'last_organizer', 'not_allowed', 'event_started', 'past_time', 'poll_closed', 'closes_too_late', 'item_taken'] as const

export function errorKey(error: unknown): Key {
  const message = String((error as { message?: string } | null)?.message ?? error)
  const known = KNOWN.find((code) => message.includes(code))
  if (known) return `error_${known}`
  if (!navigator.onLine || /fetch|network/i.test(message)) return 'error_network'
  return 'error_unknown'
}
