// Small UI primitives and null-safe formatters for the city view. Kept local so the city planner
// stays self-contained (src/components/ui.jsx serves the nationwide dashboard).
import { useEffect, useState } from 'react'

export const BASE = import.meta.env.BASE_URL
export const QCT_URL = 'https://www.huduser.gov/portal/datasets/qct.html'
export const ISSUE_URL = 'https://github.com/AHasenbein/lepus-solutions/issues/new'
export const IV_COLORS = ['#818cf8', '#34d399', '#fbbf24', '#f472b6', '#38bdf8', '#a78bfa']

// ---------- formatting (null-safe) ----------
export const ND = 'no data'
export const isNum = (n) => n != null && n !== '' && Number.isFinite(Number(n))
export const fmtInt = (n) => (isNum(n) ? Math.round(n).toLocaleString() : ND)
export function fmtMoney(n) {
  if (!isNum(n)) return ND
  const a = Math.abs(n)
  if (a >= 1e9) return `$${(n / 1e9).toFixed(2)}B`
  if (a >= 1e6) return `$${(n / 1e6).toFixed(a >= 1e8 ? 0 : 1)}M`
  if (a >= 1e3) return `$${Math.round(n / 1e3)}K`
  return `$${Math.round(n)}`
}
export const fmtPct = (n, digits = 1) => (isNum(n) ? `${Number(n).toFixed(digits)}%` : ND)

// Some ACS pipelines emit rates as 0..1 fractions; normalise to percent for display.
export const asPct = (vals) => {
  const nums = vals.filter(isNum)
  const scale = nums.length && Math.max(...nums) <= 1 ? 100 : 1
  return (v) => (isNum(v) ? v * scale : null)
}

/** Fetches JSON; returns { data, error, loading } for the current url, and a retry function. */
export function useJson(url) {
  const [state, setState] = useState({ url: null, data: null, error: null })
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!url) return undefined
    let alive = true
    fetch(url)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status} for ${url.replace(BASE, '/')}`)
        return r.json()
      })
      .then((data) => alive && setState({ url, data, error: null, attempt }))
      .catch((e) => alive && setState({ url, data: null, error: e.message || String(e), attempt }))
    return () => {
      alive = false
    }
  }, [url, attempt])
  const loading = !!url && (state.url !== url || state.attempt !== attempt)
  return { data: loading ? null : state.data, error: loading ? null : state.error, loading, retry: () => setAttempt((a) => a + 1) }
}

export const Panel = ({ title, subtitle, action, children, className = '', bodyClass = 'p-5', id }) => (
  <section id={id} className={`min-w-0 rounded-xl border border-zinc-800 bg-zinc-900/60 ${className}`}>
    {(title || action) && (
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 border-b border-zinc-800 px-5 py-3.5">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-zinc-100">{title}</h3>
          {subtitle && <p className="mt-0.5 text-xs text-zinc-400">{subtitle}</p>}
        </div>
        {action}
      </div>
    )}
    <div className={bodyClass}>{children}</div>
  </section>
)

const TONES = {
  neutral: 'bg-zinc-800 text-zinc-300 ring-zinc-700',
  good: 'bg-emerald-500/10 text-emerald-300 ring-emerald-500/30',
  bad: 'bg-rose-500/10 text-rose-300 ring-rose-500/30',
  warn: 'bg-amber-500/10 text-amber-300 ring-amber-500/30',
  brand: 'bg-indigo-500/10 text-indigo-300 ring-indigo-500/30',
}
export const Pill = ({ tone = 'neutral', children, className = '' }) => (
  <span className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${TONES[tone]} ${className}`}>{children}</span>
)

export const Kpi = ({ label, value, hint, valueClass = 'text-zinc-50' }) => (
  <div className="min-w-0">
    <div className="text-xs font-medium text-zinc-400">{label}</div>
    <div className={`tabular mt-1 truncate text-xl font-semibold tracking-tight ${valueClass}`}>{value}</div>
    {hint && <div className="mt-0.5 text-xs text-zinc-400">{hint}</div>}
  </div>
)

const BTN = {
  primary: 'bg-indigo-500 text-white hover:bg-indigo-400',
  secondary: 'bg-zinc-800 text-zinc-100 hover:bg-zinc-700 ring-1 ring-inset ring-zinc-700',
  ghost: 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100',
  good: 'bg-emerald-500/10 text-emerald-300 ring-1 ring-inset ring-emerald-500/30 hover:bg-emerald-500/20',
  bad: 'bg-rose-500/10 text-rose-300 ring-1 ring-inset ring-rose-500/30 hover:bg-rose-500/20',
}
export const Btn = ({ variant = 'secondary', className = '', children, ...p }) => (
  <button type="button" className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${BTN[variant]} ${className}`} {...p}>
    {children}
  </button>
)

export const Toggle = ({ checked, onChange, label, hint, disabled }) => (
  <label className={`flex items-start gap-3 ${disabled ? 'opacity-50' : 'cursor-pointer'}`}>
    <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-indigo-500" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
    <span className="min-w-0">
      <span className="block text-sm text-zinc-200">{label}</span>
      {hint && <span className="mt-0.5 block text-xs leading-relaxed text-zinc-400">{hint}</span>}
    </span>
  </label>
)

/** Required on every screen. */
export const PoweredByLepus = () => (
  <p className="text-xs text-zinc-400">
    Powered by <span className="font-semibold text-indigo-300">Lepus Analytics</span>
  </p>
)

export function SourceLink({ source, fallback }) {
  if (!source) return fallback ? <span>{fallback}</span> : null
  if (typeof source === 'string') {
    return /^https?:/.test(source) ? <a className="break-all text-indigo-300 hover:underline" href={source} target="_blank" rel="noreferrer">{source}</a> : <span>{source}</span>
  }
  const label = [source.publisher, source.title, source.year].filter(Boolean).join(', ')
  return source.url ? (
    <a className="break-words text-indigo-300 hover:underline" href={source.url} target="_blank" rel="noreferrer">{label || source.url}</a>
  ) : (
    <span>{label}</span>
  )
}

export function EmptyState({ title, children, action }) {
  return (
    <div className="rounded-xl border border-dashed border-zinc-700 bg-zinc-900/40 p-10 text-center">
      <h3 className="text-base font-semibold text-zinc-100">{title}</h3>
      <div className="mx-auto mt-2 max-w-xl text-sm leading-relaxed text-zinc-400">{children}</div>
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}

/** Placeholder that mirrors the loaded layout (KPI strip, controls column, map), so the page does not jump. */
export function CitySkeleton({ label }) {
  const bar = 'animate-pulse rounded-md bg-zinc-800/80'
  return (
    <div role="status" aria-live="polite" className="space-y-5">
      <span className="sr-only">{label}</span>
      <div className="grid grid-cols-2 gap-4 rounded-xl border border-zinc-800 bg-zinc-900/60 p-5 md:grid-cols-5">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="space-y-2"><div className={`${bar} h-3 w-20`} /><div className={`${bar} h-6 w-24`} /></div>
        ))}
      </div>
      <div className="grid gap-5 lg:grid-cols-[320px_1fr]">
        <div className="space-y-5">
          {[0, 1].map((i) => <div key={i} className={`${bar} h-44 rounded-xl`} />)}
        </div>
        <div className="flex h-96 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900/40">
          <div className="flex items-center gap-3 text-sm text-zinc-400">
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-zinc-700 border-t-indigo-400 motion-reduce:animate-none" />
            {label}
          </div>
        </div>
      </div>
    </div>
  )
}

export const BuildNote = () => (
  <span>
    Any U.S. county can be added with <code className="mono break-all rounded bg-zinc-800 px-1.5 py-0.5 text-xs text-zinc-200">node scripts/build-cities.mjs &lt;countyFIPS&gt;</code>, or{' '}
    <a className="text-indigo-300 hover:underline" href={ISSUE_URL} target="_blank" rel="noreferrer">request your city</a>.
  </span>
)

/** Triggers a browser download of text content. */
export function downloadText(name, text, type = 'text/csv;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
