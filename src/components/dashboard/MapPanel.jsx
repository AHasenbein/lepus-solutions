import USMap from '../USMap.jsx'
import { COMPONENT_LABELS } from '../../engine/allocate.js'
import { Badge, Button, Card, CardHeader } from '../ui.jsx'
import { NeedBars } from './Controls.jsx'
import { fmtMoney, fmtNum, fmtPct, fmtUSD, STATE_FIELDS, sourceFor, WEIGHT_LABELS } from './format.js'

export const METRICS = [
  { key: 'dollars', label: 'Dollars allocated', fmt: fmtMoney, get: (s, r) => r?.byState?.[s.fips]?.dollars ?? null },
  { key: 'need', label: 'Need score', fmt: (n) => (n == null ? 'no data' : `${Math.round(n * 100)}/100`), get: (s, r) => r?.needScores?.[s.fips] ?? null },
  { key: 'shortage', label: 'ELI shortage', fmt: fmtNum, get: (s) => s.eliUnitShortage ?? null },
  { key: 'homeless', label: 'Homeless count', fmt: fmtNum, get: (s) => s.homelessPIT ?? null },
  { key: 'burden', label: 'Severe rent burden %', fmt: (n) => fmtPct(n), get: (s) => s.severelyRentBurdenedPct ?? null },
]

export function MapPanel({ states, result, metric, onMetric, selected, onSelect }) {
  const m = METRICS.find((x) => x.key === metric) ?? METRICS[0]
  const values = {}
  for (const s of Object.values(states)) {
    const v = m.get(s, result)
    if (v != null) values[s.fips] = v
  }
  const markers = Object.fromEntries(Object.entries(result?.byState ?? {}).filter(([, b]) => b.units > 0).map(([f, b]) => [f, b.units]))
  const names = Object.fromEntries(Object.values(states).map((s) => [s.fips, s.name]))
  return (
    <Card className="overflow-clip" data-tour="map">
      <CardHeader title="Where the money goes" subtitle="Circles show units funded. Click a state for its detail." />
      <div className="flex flex-wrap gap-1.5 border-b border-zinc-800 px-5 py-3">
        {METRICS.map((x) => (
          <button
            key={x.key}
            type="button"
            onClick={() => onMetric(x.key)}
            aria-pressed={x.key === m.key}
            className={`rounded-md px-2.5 py-1 text-xs font-medium ring-1 ring-inset transition-colors ${x.key === m.key ? 'bg-indigo-500/15 text-indigo-200 ring-indigo-500/40' : 'text-zinc-400 ring-zinc-800 hover:text-zinc-200'}`}
          >
            {x.label}
          </button>
        ))}
      </div>
      <div className="p-4">
        <USMap values={values} selectedFips={selected} onSelect={onSelect} formatValue={m.fmt} legendLabel={m.label} markers={markers} names={names} />
      </div>
    </Card>
  )
}

function SourceLink({ src }) {
  if (!src?.url) return null
  return (
    <a href={src.url} target="_blank" rel="noreferrer" title={`${src.title ?? ''}${src.year ? ` (${src.year})` : ''}`} aria-label={`Source: ${src.title ?? 'source'} (opens in new tab)`} className="text-[11px] text-indigo-400 hover:text-indigo-300">
      source
    </a>
  )
}

/** Shown when no state is selected: a national summary with shortcuts into the top-funded states. */
function NationalSummary({ states, result, onSelect }) {
  const funded = Object.entries(result?.byState ?? {}).filter(([, b]) => b.dollars > 0).sort((a, b) => a[1].rank - b[1].rank)
  const top = funded.slice(0, 5)
  const topDollars = top.reduce((a, [, b]) => a + b.dollars, 0)
  return (
    <Card data-tour="detail" className="flex h-full min-h-60 flex-col">
      <CardHeader title="National picture" subtitle="Pick a state on the map, in the ranking, or below." />
      <div className="flex flex-1 flex-col gap-5 p-5">
        <dl className="grid grid-cols-2 gap-4">
          <div>
            <dt className="text-xs text-zinc-400">States funded</dt>
            <dd className="tabular mt-0.5 text-xl font-semibold text-zinc-50">{funded.length}<span className="text-sm font-normal text-zinc-400"> of {Object.keys(states).length}</span></dd>
          </div>
          <div>
            <dt className="text-xs text-zinc-400">Top 5 share</dt>
            <dd className="tabular mt-0.5 text-xl font-semibold text-zinc-50">{result?.totalSpent ? fmtPct((topDollars / result.totalSpent) * 100, 0) : 'no data'}</dd>
          </div>
        </dl>
        {top.length > 0 && (
          <div>
            <div className="mb-2 text-xs font-medium text-zinc-400">Top-funded states</div>
            <ul className="space-y-1.5">
              {top.map(([f, b]) => (
                <li key={f}>
                  <button type="button" onClick={() => onSelect?.(f)} className="group flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left ring-1 ring-inset ring-zinc-800 transition-colors hover:bg-zinc-800/60 hover:ring-zinc-700">
                    <span className="tabular w-5 text-xs text-zinc-400">#{b.rank}</span>
                    <span className="flex-1 text-sm font-medium text-zinc-100 group-hover:text-indigo-200">{states[f]?.name ?? f}</span>
                    <span className="tabular text-xs text-zinc-400">{fmtMoney(b.dollars)} · {fmtNum(b.units)} units</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        <p className="mt-auto text-xs text-zinc-400">Each state shows every metric, why the optimizer scored it as it did, its allocation by building approach, and the source behind each number.</p>
      </div>
    </Card>
  )
}

/** Raw figure behind each need component, so the 0..1 bar reads as something real. */
const COMPONENT_RAW = {
  shortage: (s) => (s.eliUnitShortage != null ? `${fmtNum(s.eliUnitShortage)} unit shortage${s.affordableUnitsPer100Eli != null ? `, ${s.affordableUnitsPer100Eli} affordable per 100 ELI` : ''}` : null),
  homelessness: (s) => (s.homelessPIT != null ? `${fmtNum(s.homelessPIT)} homeless${s.unshelteredPIT != null ? `, ${fmtNum(s.unshelteredPIT)} unsheltered` : ''}` : null),
  rentBurden: (s) => (s.severelyRentBurdenedPct != null ? `${fmtPct(s.severelyRentBurdenedPct)} of renters pay 50%+ of income` : null),
  costEfficiency: (s) => (s.constructionCostIndex != null ? `cost index ${s.constructionCostIndex.toFixed(2)} (national = 1.00)` : null),
}

/** "Why this state?": each need component's normalized value, its lens weight and its share of the score. */
export function NeedBreakdown({ state, result, weights }) {
  const comps = result?.needComponents?.[state.fips]
  if (!comps || !weights) return null
  const keys = Object.keys(WEIGHT_LABELS)
  const active = keys.filter((k) => comps[k] != null && (weights[k] ?? 0) > 0)
  const wsum = active.reduce((a, k) => a + weights[k], 0)
  const wTotal = keys.reduce((a, k) => a + Math.max(weights[k] ?? 0, 0), 0) || 1
  const rows = keys.map((k) => {
    const value = comps[k]
    const w = Math.max(weights[k] ?? 0, 0)
    const contrib = value != null && w > 0 && wsum > 0 ? (w * value) / wsum : 0
    return { k, value, w: w / wTotal, contrib }
  })
  const score = rows.reduce((a, r) => a + r.contrib, 0)
  const driver = result?.byState?.[state.fips]?.driver ?? [...rows].sort((a, b) => b.contrib - a.contrib)[0]?.k
  const driverRow = rows.find((r) => r.k === driver)
  const scores = Object.values(result?.needScores ?? {})
  const needRank = scores.filter((v) => v > score + 1e-12).length + 1
  const maxContrib = Math.max(...rows.map((r) => r.contrib), 1e-9)
  return (
    <section aria-labelledby={`why-${state.fips}`}>
      <div className="mb-1.5 flex items-baseline justify-between gap-2">
        <h4 id={`why-${state.fips}`} className="text-xs font-medium text-zinc-400">Why this state?</h4>
        <span className="tabular text-[11px] text-zinc-400">need {Math.round(score * 100)}/100 · #{needRank} of {scores.length}</span>
      </div>
      {driverRow && score > 0 && (
        <p className="mb-2.5 text-xs text-zinc-300">
          Need is driven mostly by <span className="font-medium text-indigo-300">{COMPONENT_LABELS[driver] ?? WEIGHT_LABELS[driver]}</span> ({Math.round((driverRow.contrib / score) * 100)}% of its score under these weights).
        </p>
      )}
      <ul className="space-y-2">
        {rows.map((r) => {
          const raw = COMPONENT_RAW[r.k]?.(state)
          const isDriver = r.k === driver && score > 0
          return (
            <li key={r.k}>
              <div className="flex items-baseline justify-between gap-2 text-[11px]">
                <span className={isDriver ? 'font-medium text-indigo-200' : 'text-zinc-300'}>{WEIGHT_LABELS[r.k]}{isDriver && <span className="ml-1.5 rounded bg-indigo-500/15 px-1 py-px text-[10px] text-indigo-300 ring-1 ring-inset ring-indigo-500/30">driver</span>}</span>
                <span className="tabular text-zinc-400">{r.value == null ? 'no data' : `${Math.round(r.value * 100)}/100`} · weight {Math.round(r.w * 100)}%</span>
              </div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-zinc-800" role="img" aria-label={`${WEIGHT_LABELS[r.k]}: contributes ${Math.round(r.contrib * 100)} of ${Math.round(score * 100)} need points`}>
                <div className={`h-full rounded-full ${isDriver ? 'bg-indigo-400' : 'bg-zinc-500'}`} style={{ width: `${(r.contrib / maxContrib) * 100}%` }} />
              </div>
              {raw && <div className="mt-0.5 text-[10px] text-zinc-400">{raw}</div>}
            </li>
          )
        })}
      </ul>
      <p className="mt-2 text-[10px] text-zinc-400">Bars show each component&rsquo;s weighted contribution. Values are normalized 0&ndash;100 across states; missing metrics drop out and the other weights are rescaled.</p>
    </section>
  )
}

export function StateDetail({ fips, states, result, interventions, sources, fieldSources, excluded, onExclude, onRestore, onClose, weights, onSelect, pinned = [], onTogglePin, maxPinned = 3 }) {
  const s = fips ? states[fips] : null
  if (!s) return <NationalSummary states={states} result={result} onSelect={onSelect} />
  const isPinned = pinned.includes(fips)
  const pinFull = !isPinned && pinned.length >= maxPinned
  const b = result?.byState?.[fips]
  const ivName = Object.fromEntries(interventions.map((i) => [i.id, i.name]))
  const allocs = (result?.allocations ?? []).filter((a) => a.fips === fips && a.dollars > 0)
  const missing = result?.missingData?.[fips] ?? STATE_FIELDS.filter((f) => s[f.key] == null).map((f) => f.label)
  const isExcluded = excluded.includes(fips)
  return (
    <Card data-tour="detail">
      <CardHeader
        title={`${s.name} (${s.abbr})`}
        subtitle={b ? `Rank #${b.rank} of ${Object.keys(result.byState).length} · ${fmtMoney(b.dollars)} · ${fmtNum(b.units)} units` : isExcluded ? 'Rejected: no allocation' : 'No allocation'}
        action={<Button variant="ghost" className="px-2 py-1 text-xs" onClick={onClose} aria-label={`Close ${s.name} detail`}>✕</Button>}
      />
      <div className="space-y-4 p-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs text-zinc-400">Need <NeedBars score={b?.needScore ?? result?.needScores?.[fips]} /></div>
          <div className="flex flex-wrap justify-end gap-1.5">
            {onTogglePin && (
              <Button
                variant="secondary"
                className="px-2.5 py-1 text-xs"
                onClick={() => onTogglePin(fips)}
                disabled={pinFull}
                aria-pressed={isPinned}
                title={pinFull ? `You can compare up to ${maxPinned} states` : undefined}
              >
                {isPinned ? 'Comparing ✓' : 'Compare'}
              </Button>
            )}
            {isExcluded ? (
              <Button variant="secondary" className="px-2.5 py-1 text-xs" onClick={() => onRestore(fips)}>Restore state</Button>
            ) : (
              <Button variant="danger" className="px-2.5 py-1 text-xs" onClick={() => onExclude(fips)}>Reject state</Button>
            )}
          </div>
        </div>
        <NeedBreakdown state={s} result={result} weights={weights} />
        {allocs.length > 0 && (
          <div>
            <div className="mb-1.5 text-xs font-medium text-zinc-400">Allocation by building approach</div>
            <ul className="space-y-1">
              {allocs.map((a) => (
                <li key={a.interventionId} className="tabular flex justify-between text-xs text-zinc-300">
                  <span>{ivName[a.interventionId] ?? a.interventionId}</span>
                  <span>{fmtMoney(a.dollars)} · {fmtNum(a.units)} units</span>
                </li>
              ))}
            </ul>
            {b?.units > 0 && result?.avgCostPerUnit > 0 && (() => {
              const here = b.dollars / b.units
              const diff = (here / result.avgCostPerUnit - 1) * 100
              return (
                <p className="tabular mt-2 text-[11px] text-zinc-400">
                  Average cost here <span className="text-zinc-200">{fmtUSD(here)}</span>/unit, {Math.abs(diff) < 0.5 ? 'the same as' : <><span className={diff < 0 ? 'text-emerald-300' : 'text-amber-300'}>{fmtPct(Math.abs(diff), 0)} {diff < 0 ? 'below' : 'above'}</span> </>} the plan average ({fmtUSD(result.avgCostPerUnit)}){s.constructionCostIndex != null ? `; construction cost index ${s.constructionCostIndex.toFixed(2)}` : ''}.
                </p>
              )
            })()}
          </div>
        )}
        <dl className="grid grid-cols-1 gap-x-4 gap-y-1.5 text-xs sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
          {STATE_FIELDS.map((f) => (
            <div key={f.key} className="flex items-baseline justify-between gap-2 border-b border-zinc-800/60 pb-1">
              <dt className="text-zinc-400">{f.label}</dt>
              <dd className="tabular flex items-baseline gap-1.5 text-zinc-100">
                <span className={s[f.key] == null ? 'text-zinc-400' : ''}>{f.fmt(s[f.key])}</span>
                <SourceLink src={sourceFor(sources, fieldSources?.[f.key])} />
              </dd>
            </div>
          ))}
        </dl>
        {missing.length > 0 && (
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
            <Badge tone="warn">Missing data</Badge> <span className="ml-1">{missing.join(', ')}. Treated conservatively by the optimizer, never estimated.</span>
          </div>
        )}
      </div>
    </Card>
  )
}
