import { Fragment } from 'react'
import { Button, Card, CardHeader } from '../ui.jsx'
import { NeedBars } from './Controls.jsx'
import { fmtMoney, fmtNum, fmtUSD, isNum, STATE_FIELDS } from './format.js'

// Side-by-side comparison of up to three pinned states. Data rows come straight from
// states.json (cited in the detail panel); plan rows are engine outputs.

// Which direction signals more need (or lower cost) per field. Fields left out are context only.
const NEED_DIR = {
  rentBurdenedPct: 1,
  severelyRentBurdenedPct: 1,
  eliRenterHouseholds: 1,
  affordableUnitsPer100Eli: -1,
  eliUnitShortage: 1,
  homelessPIT: 1,
  unshelteredPIT: 1,
  constructionCostIndex: -1,
}

/** Index of the best value in `vals` for direction `dir` (1 = highest), or -1 if not comparable. */
function bestIndex(vals, dir) {
  if (!dir) return -1
  const nums = vals.map((v) => (isNum(v) ? Number(v) : null))
  if (nums.filter((v) => v != null).length < 2) return -1
  let best = -1
  nums.forEach((v, i) => { if (v != null && (best < 0 || (v - nums[best]) * dir > 0)) best = i })
  // No highlight on a tie for best.
  return nums.filter((v) => v === nums[best]).length > 1 ? -1 : best
}

export function StateCompare({ pinned, states, result, onRemove, onClear, onSelect }) {
  if (!pinned?.length) return null
  const cols = pinned.map((f) => states[f]).filter(Boolean)
  const b = (f) => result?.byState?.[f]
  const planRows = [
    { label: 'Need score', dir: 1, get: (s) => b(s.fips)?.needScore ?? result?.needScores?.[s.fips] ?? null, render: (v) => (v == null ? 'no data' : <span className="inline-flex items-center gap-2">{Math.round(v * 100)}/100 <NeedBars score={v} /></span>) },
    { label: 'Rank in plan', dir: -1, get: (s) => (b(s.fips)?.dollars > 0 ? b(s.fips).rank : null), render: (v) => (v == null ? 'not funded' : `#${v}`) },
    { label: 'Dollars allocated', get: (s) => b(s.fips)?.dollars ?? null, render: fmtMoney },
    { label: 'Units funded', get: (s) => b(s.fips)?.units ?? null, render: fmtNum },
    { label: 'People housed', get: (s) => b(s.fips)?.peopleHoused ?? null, render: fmtNum },
    { label: 'Cost per unit (plan)', dir: -1, get: (s) => (b(s.fips)?.units > 0 ? b(s.fips).dollars / b(s.fips).units : null), render: fmtUSD },
    { label: 'Share of state shortage closed', get: (s) => b(s.fips)?.shortageClosedPct ?? null, render: (v) => (isNum(v) ? `${Number(v).toFixed(v < 1 ? 2 : 1)}%` : 'no data') },
  ]
  const dataRows = STATE_FIELDS.map((f) => ({ label: f.label, dir: NEED_DIR[f.key], get: (s) => s[f.key] ?? null, render: f.fmt }))

  const section = (title, rows) => (
    <Fragment key={title}>
      <tr>
        <th scope="colgroup" colSpan={cols.length + 1} className="bg-zinc-950/40 px-4 py-1.5 text-left text-[11px] font-semibold uppercase tracking-wide text-zinc-400">{title}</th>
      </tr>
      {rows.map((r) => {
        const vals = cols.map(r.get)
        const best = bestIndex(vals, r.dir)
        return (
          <tr key={r.label}>
            <th scope="row" className="px-4 py-1.5 text-left font-normal text-zinc-400">{r.label}</th>
            {vals.map((v, i) => (
              <td key={cols[i].fips} className={`tabular px-4 py-1.5 text-right ${i === best ? 'font-semibold text-indigo-200' : v == null ? 'text-zinc-400' : 'text-zinc-200'}`}>
                {r.render(v)}
                {i === best && <span className="sr-only"> (highest need)</span>}
              </td>
            ))}
          </tr>
        )
      })}
    </Fragment>
  )

  return (
    <Card data-section="compare">
      <CardHeader
        title={`Compare states (${cols.length}/3)`}
        subtitle="Highlighted: the higher-need or lower-cost value in each row. Pin states from the state detail panel."
        action={<Button variant="ghost" className="px-2 py-1 text-xs" onClick={onClear}>Clear all</Button>}
      />
      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="State comparison table (scrolls)">
        <table className="w-full min-w-[480px] text-xs">
          <thead>
            <tr className="border-b border-zinc-800">
              <th scope="col" className="px-4 py-2 text-left font-medium text-zinc-400"><span className="sr-only">Metric</span></th>
              {cols.map((s) => (
                <th key={s.fips} scope="col" className="px-4 py-2 text-right">
                  <span className="inline-flex items-center gap-1.5">
                    <button type="button" onClick={() => onSelect?.(s.fips)} className="rounded text-sm font-semibold text-zinc-100 hover:text-indigo-200">{s.name}</button>
                    <button type="button" onClick={() => onRemove(s.fips)} aria-label={`Remove ${s.name} from comparison`} className="rounded px-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100">✕</button>
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-800/60">
            {section('In this plan', planRows)}
            {section('State data (cited in the detail panel)', dataRows)}
          </tbody>
        </table>
      </div>
      {cols.length < 2 && <p className="border-t border-zinc-800 px-4 py-2.5 text-xs text-zinc-400">Pin one or two more states to compare them side by side.</p>}
    </Card>
  )
}

export default StateCompare
