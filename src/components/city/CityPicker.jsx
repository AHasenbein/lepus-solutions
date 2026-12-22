// Searchable jurisdiction picker (ARIA 1.2 combobox + listbox). Type a city, county or state;
// arrow keys move, Enter picks, Escape closes.
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { fmtInt } from './primitives.jsx'
import { filterCities } from './helpers.js'

export default function CityPicker({ cities, value, onChange, loading }) {
  const id = useId()
  const listId = `${id}-list`
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const wrap = useRef(null)
  const input = useRef(null)
  const listRef = useRef(null)
  const current = cities.find((c) => c.id === value)
  const matches = useMemo(() => filterCities(cities, query), [cities, query])
  const activeIdx = Math.min(active, Math.max(matches.length - 1, 0))

  useEffect(() => {
    if (!open) return undefined
    const close = (e) => { if (!wrap.current?.contains(e.target)) setOpen(false) }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [open])
  useEffect(() => {
    if (open) listRef.current?.querySelector(`[data-idx="${activeIdx}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [activeIdx, open])

  const pick = (c) => {
    if (c) onChange(c.id)
    setOpen(false)
    setQuery('')
    input.current?.blur()
  }
  const onKey = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive((a) => Math.min(a + 1, matches.length - 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)) }
    else if (e.key === 'Home' && open) { e.preventDefault(); setActive(0) }
    else if (e.key === 'End' && open) { e.preventDefault(); setActive(matches.length - 1) }
    else if (e.key === 'Enter') { if (open && matches[activeIdx]) { e.preventDefault(); pick(matches[activeIdx]) } }
    else if (e.key === 'Escape') { setOpen(false); setQuery('') }
  }
  const label = current ? `${current.name}${current.state ? `, ${current.state}` : ''}` : ''

  return (
    <div ref={wrap} className="relative w-full sm:w-80">
      <label htmlFor={`${id}-input`} className="sr-only">Jurisdiction</label>
      <div className="relative">
        <svg aria-hidden="true" viewBox="0 0 20 20" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="9" cy="9" r="6" /><path d="m14 14 4 4" strokeLinecap="round" />
        </svg>
        <input
          ref={input}
          id={`${id}-input`}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && matches[activeIdx] ? `${id}-opt-${matches[activeIdx].id}` : undefined}
          disabled={!cities.length}
          placeholder={loading ? 'Loading jurisdictions…' : label || 'Search a city or county'}
          value={open ? query : label}
          onFocus={() => { setOpen(true); setQuery(''); setActive(Math.max(matches.findIndex((c) => c.id === value), 0)) }}
          onChange={(e) => { setQuery(e.target.value); setActive(0); setOpen(true) }}
          onKeyDown={onKey}
          autoComplete="off"
          spellCheck={false}
          className="w-full rounded-lg border border-zinc-700 bg-zinc-900 py-2 pl-9 pr-9 text-sm text-zinc-100 placeholder:text-zinc-400 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 disabled:opacity-50"
        />
        <span aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-zinc-400">{open ? '▴' : '▾'}</span>
      </div>
      {open && (
        <ul
          ref={listRef}
          id={listId}
          role="listbox"
          aria-label="Jurisdictions"
          className="absolute right-0 z-40 mt-1 max-h-80 w-full overflow-auto rounded-lg border border-zinc-700 bg-zinc-900 py-1 shadow-2xl shadow-black/50"
        >
          {!matches.length && <li className="px-3 py-2 text-sm text-zinc-400">No jurisdiction matches &ldquo;{query}&rdquo;.</li>}
          {matches.map((c, i) => (
            <li
              key={c.id}
              id={`${id}-opt-${c.id}`}
              role="option"
              data-idx={i}
              aria-selected={c.id === value}
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => pick(c)}
              onMouseMove={() => setActive(i)}
              className={`flex cursor-pointer items-baseline justify-between gap-3 px-3 py-2 text-sm ${i === activeIdx ? 'bg-indigo-500/15 text-indigo-100' : 'text-zinc-200'}`}
            >
              <span className="min-w-0 truncate">
                {c.id === value && <span aria-hidden="true" className="mr-1.5 text-indigo-300">✓</span>}
                {c.name}
                {c.state && <span className="text-zinc-400">, {c.state}</span>}
              </span>
              <span className="tabular shrink-0 text-[11px] text-zinc-400">{fmtInt(c.tractCount)} tracts</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
