import { useCallback, useState } from 'react'

// Kept apart from Tour.jsx so the app shell can read the flag without loading the tour itself.
const SEEN_KEY = 'lepus-solutions:tour-seen'

export function useTourSeen() {
  const [seen, setSeen] = useState(() => {
    try {
      return window.localStorage.getItem(SEEN_KEY) === '1'
    } catch {
      return false
    }
  })
  const markSeen = useCallback(() => {
    setSeen(true)
    try {
      window.localStorage.setItem(SEEN_KEY, '1')
    } catch {
      /* storage unavailable: the flag only lives for this session */
    }
  }, [])
  return [seen, markSeen]
}
