// Command palette: Ctrl/Cmd+K (or "/" outside a text field) opens a searchable list of actions.
// Decoupled from the app: App.jsx builds the `actions` array.
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

/**
 * @typedef {{ id: string, label: string, group?: string, hint?: string, keywords?: string, run: () => void }} PaletteAction
 */

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)
export const PALETTE_SHORTCUT = isMac ? '⌘K' : 'Ctrl K'

const isTyping = (el) => !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))

/** Subsequence match with a bonus for word starts and contiguous runs. Higher is better; null = no match. */
function score(query, text) {
  if (!query) return 0
  const q = query.toLowerCase()
  const t = text.toLowerCase()
  const idx = t.indexOf(q)
  if (idx >= 0) return 1000 - idx * 2 - (t.length - q.length) * 0.1 + (idx === 0 || /\W/.test(t[idx - 1]) ? 200 : 0)
  let ti = 0
  let s = 0
  let run = 0
  for (const ch of q) {
    if (ch === ' ') continue
    const found = t.indexOf(ch, ti)
    if (found < 0) return null
    run = found === ti ? run + 1 : 0
    s += 10 + run * 5 + (found === 0 || /\W/.test(t[found - 1]) ? 15 : 0) - (found - ti)
    ti = found + 1
  }
  return s
}

/** Header button that opens the palette and shows its shortcut. */
export function PaletteButton({ onClick, className = '' }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Open command palette (${PALETTE_SHORTCUT})`}
      aria-keyshortcuts={isMac ? 'Meta+K' : 'Control+K'}
      className={`inline-flex items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-zinc-400 ring-1 ring-inset ring-zinc-800 transition-colors hover:bg-zinc-800 hover:text-zinc-100 ${className}`}
    >
      <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><circle cx="9" cy="9" r="5.5" /><path d="m13.5 13.5 3.5 3.5" strokeLinecap="round" /></svg>
      <span className="hidden lg:inline">Search</span>
      <kbd className="rounded bg-zinc-800 px-1.5 py-0.5 font-sans text-[10px] font-medium text-zinc-300 ring-1 ring-inset ring-zinc-700">{PALETTE_SHORTCUT}</kbd>
    </button>
  )
}

/**
 * @param {{ open: boolean, onOpenChange: (open: boolean) => void, actions: PaletteAction[] }} props
 */
export default function CommandPalette({ open, onOpenChange, actions }) {
  // Global shortcuts. "/" only when not typing, so it never steals a slash from a text field.
  useEffect(() => {
    const onKey = (e) => {
      if ((e.key === 'k' || e.key === 'K') && (e.metaKey || e.ctrlKey) && !e.altKey) {
        e.preventDefault()
        onOpenChange(!open)
      } else if (e.key === '/' && !open && !e.metaKey && !e.ctrlKey && !e.altKey && !isTyping(document.activeElement)) {
        e.preventDefault()
        onOpenChange(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onOpenChange])

  // The dialog mounts fresh on each opening, so its query and selection start empty.
  return open ? <PaletteDialog onClose={() => onOpenChange(false)} actions={actions} /> : null
}

function PaletteDialog({ onClose, actions }) {
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const inputRef = useRef(null)
  const listRef = useRef(null)
  const restoreRef = useRef(null)
  const baseId = useId()
  const listId = `${baseId}-list`

  // Remember the focused element and restore it on close (unless an action took focus elsewhere).
  useEffect(() => {
    restoreRef.current = document.activeElement
    const t = requestAnimationFrame(() => inputRef.current?.focus())
    return () => {
      cancelAnimationFrame(t)
      const el = restoreRef.current
      if (el && document.contains(el)) el.focus?.()
    }
  }, [])

  const results = useMemo(() => {
    const q = query.trim()
    const scored = []
    for (const a of actions) {
      const s = score(q, `${a.label} ${a.group ?? ''} ${a.keywords ?? ''}`)
      const labelScore = score(q, a.label)
      if (s == null && labelScore == null) continue
      scored.push({ a, s: Math.max(s ?? -Infinity, (labelScore ?? -Infinity) + 50) })
    }
    if (q) scored.sort((x, y) => y.s - x.s)
    return (q ? scored.slice(0, 60) : scored).map((x) => x.a)
  }, [actions, query])

  const activeIndex = Math.min(active, Math.max(results.length - 1, 0))

  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${activeIndex}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [activeIndex])

  const close = onClose
  const runAt = (i) => {
    const a = results[i]
    if (!a) return
    restoreRef.current = null // the action decides where focus goes next
    close()
    // Run after the dialog unmounts so scrolling and focus land on the page.
    requestAnimationFrame(() => a.run())
  }

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((activeIndex + 1) % Math.max(results.length, 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((activeIndex - 1 + results.length) % Math.max(results.length, 1)) }
    else if (e.key === 'Home' && e.ctrlKey) { e.preventDefault(); setActive(0) }
    else if (e.key === 'End' && e.ctrlKey) { e.preventDefault(); setActive(results.length - 1) }
    else if (e.key === 'PageDown') { e.preventDefault(); setActive(Math.min(activeIndex + 8, results.length - 1)) }
    else if (e.key === 'PageUp') { e.preventDefault(); setActive(Math.max(activeIndex - 8, 0)) }
    else if (e.key === 'Enter') { e.preventDefault(); runAt(activeIndex) }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close() }
    else if (e.key === 'Tab') e.preventDefault() // focus trap: the input is the only tab stop
  }

  let lastGroup = null
  return createPortal(
    <div className="fixed inset-0 z-[150] flex items-start justify-center bg-black/60 p-4 pt-[12vh] backdrop-blur-sm" onMouseDown={(e) => { if (e.target === e.currentTarget) close() }}>
      <div role="dialog" aria-modal="true" aria-label="Command palette" className="w-full max-w-xl overflow-hidden rounded-xl border border-zinc-700 bg-zinc-900 shadow-2xl shadow-black/60">
        <div className="flex items-center gap-3 border-b border-zinc-800 px-4">
          <svg viewBox="0 0 20 20" className="h-4 w-4 flex-none text-zinc-400" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><circle cx="9" cy="9" r="5.5" /><path d="m13.5 13.5 3.5 3.5" strokeLinecap="round" /></svg>
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={results.length ? `${baseId}-opt-${activeIndex}` : undefined}
            aria-label="Search states, lenses, budgets and actions"
            placeholder="Jump to a state, switch lens, apply a budget…"
            value={query}
            onChange={(e) => { setQuery(e.target.value); setActive(0) }}
            onKeyDown={onKeyDown}
            // Inline so it beats the global unlayered :focus-visible ring; the open dialog and caret already show focus.
            style={{ outline: 'none' }}
            className="h-12 w-full bg-transparent text-sm text-zinc-100 placeholder:text-zinc-500"
          />
          <kbd className="hidden rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-400 ring-1 ring-inset ring-zinc-700 sm:inline">Esc</kbd>
        </div>
        <ul ref={listRef} id={listId} role="listbox" aria-label="Commands" className="max-h-[55vh] overflow-y-auto py-2">
          {results.length === 0 && <li role="presentation" className="px-4 py-6 text-center text-sm text-zinc-400">No matches for &ldquo;{query}&rdquo;</li>}
          {results.map((a, i) => {
            const header = !query.trim() && a.group && a.group !== lastGroup ? a.group : null
            lastGroup = a.group
            const isActive = i === activeIndex
            return [
              header && <li key={`g-${header}`} role="presentation" className="px-4 pb-1 pt-3 text-[10px] font-semibold uppercase tracking-wider text-zinc-500 first:pt-1">{header}</li>,
              <li
                key={a.id}
                id={`${baseId}-opt-${i}`}
                data-index={i}
                role="option"
                aria-selected={isActive}
                onMouseMove={() => { if (!isActive) setActive(i) }}
                onClick={() => runAt(i)}
                className={`mx-2 flex cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm ${isActive ? 'bg-indigo-500/15 text-zinc-50' : 'text-zinc-300'}`}
              >
                <span className="min-w-0 truncate">{a.label}</span>
                <span className="flex flex-none items-center gap-2 text-[11px] text-zinc-400">
                  {a.hint && <span className="tabular">{a.hint}</span>}
                  {query.trim() && a.group && <span className="rounded bg-zinc-800 px-1.5 py-0.5">{a.group}</span>}
                </span>
              </li>,
            ]
          })}
        </ul>
        <div className="flex items-center justify-between gap-3 border-t border-zinc-800 px-4 py-2 text-[11px] text-zinc-400">
          <span><kbd className="font-sans">↑↓</kbd> to move · <kbd className="font-sans">Enter</kbd> to run · <kbd className="font-sans">Esc</kbd> to close</span>
          <span>{results.length} result{results.length === 1 ? '' : 's'}</span>
        </div>
      </div>
    </div>,
    document.body,
  )
}
