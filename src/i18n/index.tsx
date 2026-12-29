import { createContext, use, useEffect, useState, type ReactNode } from 'react'
import { en } from './en'
import { he, type Key } from './he'

export type Language = 'he' | 'en'
export type Translate = (key: Key, values?: Record<string, string | number>) => string

const I18n = createContext<{ language: Language; setLanguage: (l: Language) => void; t: Translate } | null>(null)

function savedLanguage(): Language {
  try {
    return localStorage.getItem('language') === 'en' ? 'en' : 'he'
  } catch {
    return 'he'
  }
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [language, setLanguage] = useState(savedLanguage)
  useEffect(() => {
    document.documentElement.lang = language
    document.documentElement.dir = language === 'he' ? 'rtl' : 'ltr'
    try {
      localStorage.setItem('language', language)
    } catch {
      // Private browsing: the choice lasts until the page closes.
    }
  }, [language])
  const t: Translate = (key, values = {}) =>
    (language === 'he' ? he : en)[key].replace(/\{(\w+)\}/g, (_, name) => String(values[name] ?? ''))
  return <I18n value={{ language, setLanguage, t }}>{children}</I18n>
}

export function useI18n() {
  const value = use(I18n)
  if (!value) throw new Error('I18nProvider is missing')
  return value
}
