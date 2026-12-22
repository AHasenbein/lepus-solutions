import { useEffect, useRef, useState } from 'react'
import { Button, Card, CardHeader, PoweredBy } from '../ui.jsx'
import { fmtMoney, STATE_FIELDS } from './format.js'
import statesData from '../../data/states.json'

const STATES = Object.values(statesData.states)
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])'

// Lazy-loaded from App.jsx: only fetched the first time someone opens Sources.
export default function SourcesModal({ open, ...rest }) {
  if (!open) return null
  return <SourcesDialog {...rest} />
}

function SourcesDialog({ onClose, sources, fieldSources, interventions, presets, explanation }) {
  const panelRef = useRef(null)
  // App passes an inline onClose; keep the latest in a ref so the dialog effect runs once per open.
  const closeRef = useRef(onClose)
  useEffect(() => { closeRef.current = onClose }, [onClose])

  // Dialog behavior: focus moves in, Tab stays inside, Escape closes, focus returns on close.
  useEffect(() => {
    const opener = document.activeElement
    const panel = panelRef.current
    panel?.querySelector(FOCUSABLE)?.focus()
    const onKey = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); closeRef.current?.(); return }
      if (e.key !== 'Tab' || !panel) return
      const items = [...panel.querySelectorAll(FOCUSABLE)].filter((el) => el.offsetParent !== null)
      if (!items.length) return
      const first = items[0]
      const last = items[items.length - 1]
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', onKey, true)
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey, true)
      document.body.style.overflow = prevOverflow
      if (opener && typeof opener.focus === 'function') opener.focus()
    }
  }, [])

  const usedBy = {}
  Object.entries(fieldSources ?? {}).forEach(([field, id]) => { (usedBy[id] ??= []).push(field) })
  interventions.forEach((iv) => (iv.sourceIds ?? []).forEach((id) => { (usedBy[id] ??= []).push(iv.short || iv.name) }))
  const list = Object.entries(sources ?? {})
  return (
    <div className="fixed inset-0 z-[100] flex items-start justify-center overflow-y-auto bg-black/70 p-4 backdrop-blur-sm sm:p-10" onClick={onClose}>
      <div ref={panelRef} role="dialog" aria-modal="true" aria-labelledby="sources-title" className="w-full max-w-3xl" onClick={(e) => e.stopPropagation()}>
        <Card className="bg-zinc-900">
          <CardHeader title={<span id="sources-title">Sources &amp; methodology</span>} subtitle="Every number on this page comes from one of these public sources. Missing values stay missing." action={<Button variant="ghost" className="px-2 py-1 text-xs" onClick={onClose} aria-label="Close sources and methodology">Close ✕</Button>} />
          <div className="space-y-6 p-5 text-sm">
            <section>
              <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-400">Methodology</h4>
              <ul className="list-disc space-y-1 pl-5 text-zinc-300">
                {(explanation?.length ? explanation : ['Need score blends ELI shortage, homelessness, severe rent burden and cost efficiency by the selected lens weights.']).map((e, i) => <li key={i}>{e}</li>)}
              </ul>
            </section>
            <DataCoverage sources={sources} fieldSources={fieldSources} />
            <VintageTimeline sources={sources} />
            <section>
              <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-400">Data sources ({list.length})</h4>
              {list.length === 0 && <p className="text-zinc-400">No sources yet: the data files are still placeholders.</p>}
              <ul className="space-y-2">
                {list.map(([id, s]) => (
                  <li key={id} className="rounded-lg border border-zinc-800 px-3 py-2">
                    <a href={s.url} target="_blank" rel="noreferrer" className="font-medium text-indigo-300 hover:text-indigo-200">{s.title ?? id}</a>
                    <div className="text-xs text-zinc-400">{[s.publisher, s.year, s.accessed && `accessed ${s.accessed}`].filter(Boolean).join(' · ')}</div>
                    {usedBy[id] && <div className="mt-1 text-[11px] text-zinc-400">Used for: {[...new Set(usedBy[id])].join(', ')}</div>}
                  </li>
                ))}
              </ul>
            </section>
            <section>
              <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-400">Budget presets</h4>
              <ul className="space-y-2">
                {presets.map((p) => (
                  <li key={p.label} className="rounded-lg border border-zinc-800 px-3 py-2">
                    <a href={p.source.url} target="_blank" rel="noreferrer" className="font-medium text-indigo-300 hover:text-indigo-200">{p.label}: {fmtMoney(p.amount)}</a>
                    <div className="text-xs text-zinc-400">{p.source.title} · {p.source.year}</div>
                  </li>
                ))}
              </ul>
            </section>
            <PoweredBy />
          </div>
        </Card>
      </div>
    </div>
  )
}

const has = (v) => typeof v === 'number' && Number.isFinite(v)

/** For each state field: how many states have a value, which are missing, and where it comes from. */
function DataCoverage({ sources, fieldSources }) {
  const [open, setOpen] = useState(null)
  const total = STATES.length
  const rows = STATE_FIELDS.map((f) => {
    const missing = STATES.filter((s) => !has(s[f.key])).map((s) => s.abbr ?? s.name).sort()
    const src = sources?.[fieldSources?.[f.key]]
    return { ...f, n: total - missing.length, missing, src }
  })
  const complete = rows.filter((r) => r.missing.length === 0).length
  return (
    <section aria-labelledby="coverage-title">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <h4 id="coverage-title" className="text-xs font-semibold uppercase tracking-wide text-zinc-400">Data coverage</h4>
        <span className="text-[11px] text-zinc-400">{complete} of {rows.length} fields complete for all {total} states</span>
      </div>
      <p className="mb-3 text-xs text-zinc-400">States counted: the 50 states and DC in src/data/states.json. A missing value is left blank and never estimated; the need score reweights the remaining components for that state.</p>
      <ul className="divide-y divide-zinc-800/70 rounded-lg border border-zinc-800">
        {rows.map((r) => {
          const pct = total ? (r.n / total) * 100 : 0
          const full = r.missing.length === 0
          const isOpen = open === r.key
          return (
            <li key={r.key} className="px-3 py-2">
              <div className="grid grid-cols-[minmax(0,1fr)_7.5rem] items-center gap-x-3 gap-y-1 sm:grid-cols-[minmax(0,13rem)_minmax(0,1fr)_7.5rem]">
                <span className="truncate text-xs font-medium text-zinc-200" title={r.label}>{r.label}</span>
                <span className="col-span-2 row-start-2 flex items-center gap-2 sm:col-span-1 sm:row-start-auto">
                  <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-zinc-800" role="img" aria-label={`${r.n} of ${total} states have ${r.label}`}>
                    <span className={`block h-full rounded-full ${full ? 'bg-emerald-400' : 'bg-amber-400'}`} style={{ width: `${pct}%` }} />
                  </span>
                  <span className={`tabular w-12 text-right text-[11px] ${full ? 'text-zinc-400' : 'text-amber-300'}`}>{r.n}/{total}</span>
                </span>
                <span className="row-start-1 text-right text-[11px] text-zinc-400 sm:row-start-auto">
                  {r.src?.url ? <a href={r.src.url} target="_blank" rel="noreferrer" className="text-indigo-300 hover:text-indigo-200" title={r.src.title}>{shortPublisher(r.src.publisher)}{r.src.year ? ` ${r.src.year}` : ''}</a> : 'no source'}
                </span>
              </div>
              {!full && (
                <div className="mt-1">
                  <button type="button" onClick={() => setOpen(isOpen ? null : r.key)} aria-expanded={isOpen} className="text-[11px] text-zinc-400 hover:text-zinc-200">
                    {r.missing.length} missing {isOpen ? '▴' : '▾'}
                  </button>
                  {isOpen && <p className="mt-1 text-[11px] leading-relaxed text-amber-200/90">{r.missing.join(', ')}</p>}
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function shortPublisher(p = '') {
  if (/Census/i.test(p)) return 'Census ACS'
  if (/Low Income Housing/i.test(p)) return 'NLIHC'
  if (/Public and Indian/i.test(p)) return 'HUD PIH'
  if (/Housing and Urban/i.test(p)) return 'HUD'
  return p || 'source'
}

/** Each source's year next to when it was accessed, so readers see the vintages differ. */
function VintageTimeline({ sources }) {
  const list = Object.entries(sources ?? {})
    .map(([id, s]) => ({ id, title: s.title ?? id, url: s.url, publisher: s.publisher, year: Number(s.year), accessed: s.accessed ? new Date(`${s.accessed}T00:00:00`) : null }))
    .filter((s) => Number.isFinite(s.year))
    .sort((a, b) => a.year - b.year || a.title.localeCompare(b.title))
  if (!list.length) return null
  const accYear = (d) => (d ? d.getFullYear() + d.getMonth() / 12 + (d.getDate() - 1) / 365 : null)
  const lo = Math.floor(Math.min(...list.map((s) => s.year)))
  const hi = Math.ceil(Math.max(...list.map((s) => Math.max(s.year, accYear(s.accessed) ?? s.year)))) + 1
  const x = (v) => ((v - lo) / (hi - lo)) * 100
  const years = []
  for (let y = lo; y <= hi; y++) years.push(y)
  return (
    <section aria-labelledby="vintage-title">
      <h4 id="vintage-title" className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-400">Data vintages</h4>
      <p className="mb-3 text-xs text-zinc-400">
        <span className="mr-3 inline-flex items-center gap-1.5"><span aria-hidden="true" className="inline-block h-2.5 w-2.5 rounded-full bg-indigo-400" />Source year</span>
        <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="inline-block h-2.5 w-2.5 rounded-sm border border-zinc-400" />Accessed</span>
        <span className="ml-3">Sources come from different years, so figures from different sources describe slightly different moments.</span>
      </p>
      <div className="rounded-lg border border-zinc-800 p-3">
        <ul className="space-y-2.5">
          {list.map((s) => {
            const a = accYear(s.accessed)
            const start = x(s.year)
            const end = a != null ? x(a) : start
            return (
              <li key={s.id} className="grid grid-cols-1 gap-1 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)] sm:items-center sm:gap-3">
                <a href={s.url} target="_blank" rel="noreferrer" className="truncate text-[11px] text-zinc-300 hover:text-indigo-200" title={s.title}>{s.title}</a>
                <div className="relative h-4" role="img" aria-label={`${s.title}: source year ${s.year}${s.accessed ? `, accessed ${s.accessed.toISOString().slice(0, 10)}` : ''}`}>
                  <span aria-hidden="true" className="absolute left-0 right-0 top-1/2 h-px -translate-y-1/2 bg-zinc-800" />
                  {a != null && <span aria-hidden="true" className="absolute top-1/2 h-0.5 -translate-y-1/2 bg-indigo-400/40" style={{ left: `${start}%`, width: `${Math.max(end - start, 0)}%` }} />}
                  <span aria-hidden="true" className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-indigo-400" style={{ left: `${start}%` }} />
                  {a != null && <span aria-hidden="true" className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-sm border border-zinc-400 bg-zinc-900" style={{ left: `${end}%` }} />}
                </div>
              </li>
            )
          })}
        </ul>
        <div aria-hidden="true" className="mt-2 grid grid-cols-1 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)] sm:gap-3">
          <span className="hidden sm:block" />
          <div className="tabular relative h-4 text-[10px] text-zinc-400">
            {years.map((y) => (
              <span key={y} className="absolute -translate-x-1/2" style={{ left: `${x(y)}%` }}>{y}</span>
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}
