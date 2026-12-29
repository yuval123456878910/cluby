import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from './supabase'

type State<T> = { key: string; data?: T; error?: unknown }

/** Loads data, then reloads it when one of the tables changes or the app returns to the screen. */
export function useLive<T>(key: string, tables: string, load: () => Promise<T>) {
  const [state, setState] = useState<State<T>>({ key })
  const loadRef = useRef(load)
  loadRef.current = load
  const latest = useRef(0)

  const reload = useCallback(async () => {
    const request = ++latest.current
    try {
      const data = await loadRef.current()
      if (request === latest.current) setState({ key, data })
    } catch (error) {
      // Keep showing what we have if a background refresh fails.
      if (request === latest.current) setState((old) => (old.key === key && old.data !== undefined ? old : { key, error }))
    }
  }, [key])

  useEffect(() => {
    void reload()
    let timer: ReturnType<typeof setTimeout> | undefined
    const soon = () => {
      clearTimeout(timer)
      timer = setTimeout(reload, 150)
    }
    const visible = () => document.visibilityState === 'visible' && soon()
    document.addEventListener('visibilitychange', visible)
    window.addEventListener('online', soon)

    const channel = tables ? supabase.channel(`${key}:${crypto.randomUUID()}`) : null
    if (channel) {
      for (const table of tables.split(',')) {
        channel.on('postgres_changes', { event: '*', schema: 'public', table }, soon)
      }
      // Reload once connected, to catch changes made while connecting. Database changes can
      // start flowing after 'SUBSCRIBED'; the 'system' message says when they really do.
      channel.on('system', {}, soon)
      channel.subscribe((status) => status === 'SUBSCRIBED' && soon())
    }
    return () => {
      latest.current++
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', visible)
      window.removeEventListener('online', soon)
      if (channel) void supabase.removeChannel(channel)
    }
  }, [key, tables, reload])

  const current: State<T> = state.key === key ? state : { key }
  const retry = () => {
    setState({ key })
    void reload()
  }
  return { data: current.data, error: current.error, loading: current.data === undefined && current.error === undefined, reload, retry }
}
