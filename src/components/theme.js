// Light/dark theme store. Dark is the Lepus Analytics default; a saved choice wins.
// index.html applies the saved theme before first paint, so there is no flash.
import { useSyncExternalStore } from 'react'

export const THEME_KEY = 'lepus-theme'
const listeners = new Set()

export function getTheme() {
  if (typeof document === 'undefined') return 'dark'
  return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'
}

export function setTheme(theme) {
  const t = theme === 'light' ? 'light' : 'dark'
  document.documentElement.dataset.theme = t
  document.documentElement.style.colorScheme = t
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t === 'light' ? '#f7f7f8' : '#09090b')
  try { localStorage.setItem(THEME_KEY, t) } catch { /* private mode: theme lasts this visit */ }
  listeners.forEach((l) => l())
}

function subscribe(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Current theme ('dark' | 'light'), re-rendering on change. */
export function useTheme() {
  return useSyncExternalStore(subscribe, getTheme, () => 'dark')
}
