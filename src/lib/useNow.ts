import { useEffect, useState } from 'react'

/** The current time, refreshed so that deadlines pass on screen without a reload. */
export function useNow() {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 10_000)
    return () => clearInterval(timer)
  }, [])
  return now
}
