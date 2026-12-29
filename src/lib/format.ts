import type { Language } from '../i18n'

const locale = (language: Language) => (language === 'he' ? 'he-IL' : 'en-GB')

export const formatDate = (iso: string, language: Language) =>
  new Intl.DateTimeFormat(locale(language), { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(iso))
export const formatTime = (iso: string, language: Language) =>
  new Intl.DateTimeFormat(locale(language), { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso))

const two = (n: number) => String(n).padStart(2, '0')
/** Values for date and time inputs, in the phone's own time zone. */
export function toInputs(date: Date) {
  return {
    date: `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`,
    time: `${two(date.getHours())}:${two(date.getMinutes())}`,
  }
}

export const wazeLink = (place: string) => `https://waze.com/ul?q=${encodeURIComponent(place)}&navigate=yes`
