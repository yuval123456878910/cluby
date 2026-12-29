import { createContext, use, useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { useI18n } from '../i18n'
import type { Key } from '../i18n/he'
import { errorKey } from '../lib/errors'

export function Page({ title, back, action, children }: { title: string; back?: string; action?: ReactNode; children: ReactNode }) {
  const { t } = useI18n()
  useEffect(() => {
    document.title = title ? `${title} · Club` : 'Club'
  }, [title])
  return (
    <div className="page">
      <header className="top">
        {back && (
          <Link className="icon-button" to={back} aria-label={t('back')}>
            <svg className="flip" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
          </Link>
        )}
        <h1 dir="auto">{title}</h1>
        {action}
      </header>
      <main>{children}</main>
    </div>
  )
}

export function SettingsLink() {
  const { t } = useI18n()
  return (
    <Link className="icon-button" to="/settings" aria-label={t('settings')}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h9M19 7h1M4 17h1M11 17h9" /><circle cx="16" cy="7" r="3" /><circle cx="8" cy="17" r="3" /></svg>
    </Link>
  )
}

export function Loading() {
  const { t } = useI18n()
  return (
    <div className="loading" role="status">
      <span className="sr-only">{t('loading')}</span>
      <div className="bone" /><div className="bone" /><div className="bone short" />
    </div>
  )
}

export function Message({ title, text, children }: { title: string; text?: string; children?: ReactNode }) {
  return (
    <section className="message">
      <h2>{title}</h2>
      {text && <p>{text}</p>}
      {children}
    </section>
  )
}

export function LoadError({ error, retry }: { error: unknown; retry: () => void }) {
  const { t } = useI18n()
  return (
    <Message title={t(errorKey(error))}>
      <button className="button primary" onClick={retry}>{t('retry')}</button>
    </Message>
  )
}

export function Field({ label, hint, value, onChange, ...input }: {
  label: string; hint?: string; value: string; onChange: (value: string) => void
  maxLength?: number; placeholder?: string; autoFocus?: boolean; dir?: string; autoCapitalize?: string; type?: string; min?: string; max?: string; step?: string
  inputMode?: 'decimal'; required?: boolean
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <input dir="auto" autoComplete="off" required value={value} onChange={(e) => onChange(e.target.value)} {...input} />
      {hint && <small>{hint}</small>}
    </label>
  )
}

const Toast = createContext<(key: Key) => void>(() => {})
export const useToast = () => use(Toast)

export function ToastProvider({ children }: { children: ReactNode }) {
  const { t } = useI18n()
  const [message, setMessage] = useState<{ key: Key } | null>(null)
  const show = useCallback((key: Key) => setMessage({ key }), [])
  useEffect(() => {
    if (!message) return
    const timer = setTimeout(() => setMessage(null), 5000)
    return () => clearTimeout(timer)
  }, [message])
  return (
    <Toast value={show}>
      {children}
      <div className="toast-area" role="status">{message && <div className="toast">{t(message.key)}</div>}</div>
    </Toast>
  )
}

/** Runs one action at a time and shows a toast if it fails. */
export function useAction() {
  const toast = useToast()
  const running = useRef(false)
  const [busy, setBusy] = useState(false)
  const run = async (action: () => Promise<unknown>) => {
    if (running.current) return
    running.current = true
    setBusy(true)
    try {
      await action()
    } catch (error) {
      toast(errorKey(error))
    } finally {
      running.current = false
      setBusy(false)
    }
  }
  return { busy, run }
}

export function useCopy() {
  const toast = useToast()
  return async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      toast('copied')
    } catch {
      toast('error_unknown')
    }
  }
}
