import { useDeferredValue, useMemo, useState } from 'react'
import { allocateBudget, COMPONENT_LABELS, ENGINE_DEFAULTS } from '../../engine/allocate.js'
import { Badge, Card, CardHeader } from '../ui.jsx'
import { fmtNum } from './format.js'

// "Robustness check": how much do the headline results move when each assumption is nudged?
// Everything here is a re-run of the engine on the same cited data; no new figures are introduced.

const DELTAS = [-0.2, -0.1, 0, 0.1, 0.2]
// Sensitivity re-runs use a coarser budget split: about 4x faster and, on the real data, the same
// unit totals to within a handful of units. Rank checks use the full split so they match the page.
const SENS_CHUNKS = 250

const FIELDS = [
  { field: 'budget', label: 'Budget', kind: 'input' },
  { field: 'maxSharePerState', label: 'Max share per state', kind: 'policy' },
  { field: 'alpha', label: 'Diminishing returns', kind: 'assumption' },
  ...Object.keys(COMPONENT_LABELS).map((k) => ({ field: `weights.${k}`, label: `Weight: ${COMPONENT_LABELS[k]}`, kind: 'lens' })),
]

const pctChange = (v, base) => (base ? ((v - base) / base) * 100 : 0)
const signed = (n, d = 1) => {
  const r = Number(n.toFixed(d))
  return `${r > 0 ? '+' : r < 0 ? '−' : '±'}${Math.abs(r).toFixed(d)}%`
}

/** Dollar share of total spend per state. */
const shares = (r) => {
  const out = {}
  const t = r?.totalSpent || 0
  if (t > 0) for (const [f, b] of Object.entries(r.byState)) if (b.dollars > 0) out[f] = b.dollars / t
  return out
}
/** Share of the plan's money that sits in a different state (half the L1 distance of the share vectors), 0..100. */
const moved = (a, b) => {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)])
  let d = 0
  for (const k of keys) d += Math.abs((a[k] ?? 0) - (b[k] ?? 0))
  return (d / 2) * 100
}

/** Same scaling as engine sensitivity(), but keeps each run's per-state split for the "money moved" column. */
function scaledRuns(params, field, deltas) {
  return deltas.map((delta) => {
    const p = { ...params, weights: { ...params.weights } }
    let value
    if (field.startsWith('weights.')) {
      const k = field.slice(8)
      value = (p.weights[k] ?? 0) * (1 + delta)
      p.weights[k] = value
    } else {
      value = (params[field] ?? ENGINE_DEFAULTS[field]) * (1 + delta)
      p[field] = value
    }
    const r = allocateBudget(p)
    return { delta, value, totalUnits: r.totalUnits, statesFunded: Object.values(r.byState).filter((b) => b.dollars > 0).length, shares: shares(r) }
  })
}
const topN = (r, n = 5) => Object.entries(r?.byState ?? {}).filter(([, b]) => b.dollars > 0).sort((a, b) => a[1].rank - b[1].rank).slice(0, n).map(([f]) => f)

function whyFlat(field, params) {
  if (field === 'alpha' && !(params.alpha > 0)) return 'set to 0, so scaling it changes nothing'
  if (field === 'maxSharePerState' && (params.maxSharePerState ?? 0.25) >= 1) return 'cap is off (100%); raising it changes nothing'
  if (field.startsWith('weights.') && !(params.weights?.[field.slice(8)] > 0)) return 'weight is 0 under this lens'
  return null
}

function computeSensitivity(params) {
  const p = { ...params, chunks: SENS_CHUNKS }
  return FIELDS.map((f) => {
    const flat = whyFlat(f.field, params)
    if (flat) return { ...f, flat, rows: null }
    let rows
    try {
      rows = scaledRuns(p, f.field, DELTAS)
    } catch {
      return { ...f, flat: 'could not be re-run', rows: null }
    }
    const base = rows.find((r) => r.delta === 0)
    return {
      ...f, rows, base,
      swing: Math.max(...rows.map((r) => Math.abs(pctChange(r.totalUnits, base.totalUnits)))),
      moved: Math.max(...rows.map((r) => moved(r.shares, base.shares))),
    }
  })
}

function computeStability(params, lenses, top) {
  const scenarios = [
    ...Object.entries(lenses).map(([k, l]) => ({ key: `lens-${k}`, label: `${l.label} lens`, params: { ...params, weights: l.weights } })),
    { key: 'b-20', label: 'Budget −20%', params: { ...params, budget: params.budget * 0.8 } },
    { key: 'b+20', label: 'Budget +20%', params: { ...params, budget: params.budget * 1.2 } },
  ]
  const tops = scenarios.map((s) => {
    try {
      return { ...s, top: topN(allocateBudget(s.params)) }
    } catch {
      return { ...s, top: [] }
    }
  })
  const states = top.map((f) => ({ fips: f, in: tops.filter((t) => t.top.includes(f)).map((t) => t.key) }))
  return { scenarios: tops, states }
}

/** Two-sided bar: left = -20% outcome, right = +20% outcome, relative to the widest swing shown. */
function Tornado({ lo, hi, scale }) {
  const w = (v) => `${Math.min(Math.abs(v) / scale, 1) * 50}%`
  const bar = (v, side) => Math.abs(v) < 0.05 ? null : (
    <div
      className={`absolute top-0 h-full ${v >= 0 ? 'bg-emerald-400/70' : 'bg-rose-400/70'} ${side === 'l' ? 'rounded-l-sm' : 'rounded-r-sm'}`}
      style={v >= 0 ? { left: '50%', width: w(v) } : { right: '50%', width: w(v) }}
    />
  )
  return (
    <div className="relative h-2.5 w-full rounded-sm bg-zinc-800/70" aria-hidden="true">
      {bar(lo, 'l')}
      {bar(hi, 'r')}
      <div className="absolute inset-y-[-2px] left-1/2 w-px bg-zinc-500" />
    </div>
  )
}

/**
 * Robustness check panel. `params` are the exact allocateBudget params behind the page,
 * `result` the matching result, `lenses` the LENSES map, `states` the states map.
 */
export function Robustness({ params, result, lenses, states }) {
  const [open, setOpen] = useState(false)
  const dParams = useDeferredValue(params)
  const stale = dParams !== params
  const top = useMemo(() => topN(result), [result])
  const sens = useMemo(() => (open ? computeSensitivity(dParams) : null), [open, dParams])
  const stab = useMemo(() => (open ? computeStability(dParams, lenses, top) : null), [open, dParams, lenses, top])
  const nScen = stab?.scenarios.length ?? 0
  const solid = stab?.states.filter((s) => s.in.length === nScen) ?? []
  // Budget is the reference row and would dwarf everything else, so it is left out of the bar scale.
  const scale = Math.max(...(sens ?? []).filter((r) => r.rows && r.field !== 'budget').map((r) => r.swing), 1)

  return (
    <Card data-section="robustness">
      <CardHeader
        title="Robustness check"
        subtitle="Nudge each assumption by ±10% and ±20% and re-run the optimizer. Big swings mean the plan leans on that choice."
        action={
          <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls="robustness-body" className="whitespace-nowrap rounded-lg bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-100 ring-1 ring-inset ring-zinc-700 transition-colors hover:bg-zinc-700">
            {open ? 'Hide' : 'Run check'}
          </button>
        }
      />
      {open && sens && stab && (
        <div id="robustness-body" className={`grid gap-6 p-5 lg:grid-cols-5 ${stale ? 'opacity-60 transition-opacity' : ''}`} aria-busy={stale}>
          <section className="min-w-0 lg:col-span-3" aria-labelledby="sens-title">
            <h4 id="sens-title" className="text-xs font-medium text-zinc-400">Units funded when one input moves</h4>
            <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Sensitivity table (scrolls)">
              <table className="w-full min-w-[520px] text-xs">
                <caption className="sr-only">Percent change in units funded and states funded when each input is scaled by −20%, −10%, +10% and +20%</caption>
                <thead className="text-[11px] text-zinc-400">
                  <tr>
                    <th scope="col" className="py-1.5 pr-2 text-left font-medium">Input</th>
                    <th scope="col" className="w-[22%] px-2 py-1.5 text-center text-[10px] font-normal"><span aria-hidden="true">−20% ← → +20%</span><span className="sr-only">Swing chart</span></th>
                    {DELTAS.filter((d) => d !== 0).map((d) => <th key={d} scope="col" className="px-1.5 py-1.5 text-right font-medium">{signed(d * 100, 0)}</th>)}
                    <th scope="col" className="px-1.5 py-1.5 text-right font-medium" title="Largest share of the plan's money that ends up in a different state, across the four nudges">Money moved</th>
                    <th scope="col" className="py-1.5 pl-2 text-right font-medium">States</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/70">
                  {sens.map((r) => {
                    if (!r.rows) {
                      return (
                        <tr key={r.field}>
                          <th scope="row" className="py-2 pr-2 text-left font-normal text-zinc-300">{r.label}</th>
                          <td colSpan={7} className="px-2 py-2 text-[11px] text-zinc-400">{r.flat}</td>
                        </tr>
                      )
                    }
                    const ch = Object.fromEntries(r.rows.map((x) => [x.delta, pctChange(x.totalUnits, r.base.totalUnits)]))
                    const sf = r.rows.map((x) => x.statesFunded)
                    return (
                      <tr key={r.field}>
                        <th scope="row" className="py-2 pr-2 text-left font-normal text-zinc-300">
                          {r.label}
                          {r.kind === 'input' ? null :<span className="ml-1 text-[10px] text-zinc-400">({r.kind})</span>}
                        </th>
                        <td className="px-2 py-2"><Tornado lo={ch[-0.2]} hi={ch[0.2]} scale={scale} /></td>
                        {DELTAS.filter((d) => d !== 0).map((d) => (
                          <td key={d} className={`tabular px-1.5 py-2 text-right ${Math.abs(ch[d]) < 0.05 ? 'text-zinc-400' : ch[d] > 0 ? 'text-emerald-300' : 'text-rose-300'}`}>{signed(ch[d])}</td>
                        ))}
                        <td className={`tabular px-1.5 py-2 text-right ${r.field === 'budget' ? 'text-zinc-400' : r.moved >= 10 ? 'font-semibold text-amber-300' : r.moved >= 3 ? 'text-zinc-200' : 'text-zinc-400'}`}>
                          {r.moved < 0.05 ? '0%' : `${r.moved.toFixed(1)}%`}
                        </td>
                        <td className="tabular whitespace-nowrap py-2 pl-2 text-right text-zinc-400">{Math.min(...sf) === Math.max(...sf) ? sf[0] : `${Math.min(...sf)}–${Math.max(...sf)}`}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-[11px] text-zinc-400">
              Change in total units funded versus the current settings ({fmtNum(sens.find((r) => r.base)?.base.totalUnits)} units in this re-run). Budget is the reference: units should move almost one-for-one with it (its bar is drawn off-scale). &ldquo;Money moved&rdquo; is the largest share of dollars that lands in a different state; amber marks 10% or more. Weights are rescaled together, so raising one shifts emphasis away from the others.
            </p>
          </section>

          <section className="min-w-0 lg:col-span-2" aria-labelledby="stab-title">
            <h4 id="stab-title" className="text-xs font-medium text-zinc-400">Do the top 5 states hold up?</h4>
            <p className="mt-1 text-xs text-zinc-300">
              {top.length === 0
                ? 'No states are funded under the current settings.'
                : solid.length === top.length
                  ? `All ${top.length} stay in the top 5 under every lens and with ±20% budget: a robust core.`
                  : `${solid.length} of ${top.length} stay in the top 5 across all ${nScen} alternative scenarios.`}
            </p>
            <ul className="mt-3 space-y-2">
              {stab.states.map((s) => {
                const n = s.in.length
                const tone = n === nScen ? 'good' : n >= nScen / 2 ? 'warn' : 'bad'
                return (
                  <li key={s.fips} className="rounded-lg px-3 py-2 ring-1 ring-inset ring-zinc-800">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-zinc-100">{states[s.fips]?.name ?? s.fips}</span>
                      <Badge tone={tone}>{n}/{nScen} scenarios</Badge>
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-1" aria-label={`Top 5 in: ${stab.scenarios.filter((t) => s.in.includes(t.key)).map((t) => t.label).join(', ') || 'none'}`}>
                      {stab.scenarios.map((t) => {
                        const inIt = s.in.includes(t.key)
                        return (
                          <span key={t.key} title={`${inIt ? 'Top 5' : 'Not top 5'} under ${t.label}`} className={`rounded px-1.5 py-px text-[10px] ring-1 ring-inset ${inIt ? 'bg-emerald-500/10 text-emerald-300 ring-emerald-500/30' : 'text-zinc-400 ring-zinc-800 line-through'}`}>
                            {t.label.replace(' lens', '')}
                          </span>
                        )
                      })}
                    </div>
                  </li>
                )
              })}
            </ul>
          </section>
        </div>
      )}
    </Card>
  )
}

export default Robustness
