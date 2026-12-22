// Selected-tract panel: every ACS field next to the jurisdiction's median tract, the allocation by
// building type, and exclude/restore. With nothing selected it offers a tract finder and the top tract.
import { Btn, IV_COLORS, ND, Panel, Pill, fmtInt, fmtMoney, fmtPct, isNum } from './primitives.jsx'
import { vsMedian } from './helpers.js'

export default function TractDetail({ sel, result, byTractType, interventions, rejected, oppScore, opp, lihtcText, medians, pct, top, onPick, onReject, onRestore, onClear }) {
  if (!sel) {
    return (
      <Panel title="Tract detail" subtitle="Click a tract on the map, find one by number, or pick from the tables">
        <div className="space-y-3 text-sm text-zinc-400">
          <p>Each tract shows its ACS housing and income figures next to the median tract in this jurisdiction, plus what the plan funds there.</p>
          {top && (
            <Btn variant="secondary" onClick={() => onPick(top.geoid)}>
              Open the top-funded tract ({top.abbr}) →
            </Btn>
          )}
        </div>
      </Panel>
    )
  }
  const b = result?.byState?.[sel.fips]
  const rows = [
    ['Population', fmtInt(sel.population)],
    ['Renter households', fmtInt(sel.renterHouseholds), vsMedian(sel.renterHouseholds, medians.renterHouseholds)],
    ['Avg renter HH size', isNum(sel.avgRenterHouseholdSize) ? Number(sel.avgRenterHouseholdSize).toFixed(2) : ND],
    ['Median HH income', fmtMoney(sel.medianHouseholdIncome), vsMedian(sel.medianHouseholdIncome, medians.medianHouseholdIncome)],
    ['Median gross rent', isNum(sel.medianGrossRent) ? `$${fmtInt(sel.medianGrossRent)}` : ND, vsMedian(sel.medianGrossRent, medians.medianGrossRent)],
    ['Rent burdened (30%+)', fmtPct(pct.burden(sel.rentBurdenedPct))],
    ['Severely burdened (50%+)', fmtPct(pct.severe(sel.severelyRentBurdenedPct)), vsMedian(sel.severelyRentBurdenedPct, medians.severelyRentBurdenedPct)],
    ['Severely burdened HHs', fmtInt(sel.severelyBurdenedRenterHouseholds), vsMedian(sel.severelyBurdenedRenterHouseholds, medians.severelyBurdenedRenterHouseholds)],
    ['Poverty rate', fmtPct(pct.poverty(sel.povertyRate)), vsMedian(sel.povertyRate, medians.povertyRate)],
    ['Vacant units', fmtInt(sel.vacantUnits)],
    ['Vacant for rent', fmtInt(sel.vacantForRent)],
    [opp > 0 ? 'Priority score' : 'Need score', isNum(result?.needScores?.[sel.fips]) ? result.needScores[sel.fips].toFixed(3) : ND],
    ['Opportunity (0–1)', isNum(oppScore) ? oppScore.toFixed(2) : ND],
    ...(lihtcText !== undefined ? [['Existing LIHTC units', lihtcText ?? ND]] : []),
  ]
  const isEx = rejected
  const allocs = interventions.map((iv, i) => ({ iv, color: IV_COLORS[i % IV_COLORS.length], units: byTractType[sel.fips]?.[iv.id] ?? 0 })).filter((x) => x.units > 0)
  return (
    <Panel
      title={`Tract ${sel.abbr}`}
      subtitle={<span className="tabular">{sel.fips}{b?.rank ? ` · rank #${b.rank}` : ''}</span>}
      action={
        <div className="flex items-center gap-1.5">
          {sel.isQCT && <Pill tone="warn">HUD QCT</Pill>}
          <Btn variant="ghost" className="px-2" onClick={onClear} aria-label={`Close tract ${sel.abbr} detail`}>✕</Btn>
        </div>
      }
    >
      <div className="space-y-4">
        <p className="text-xs text-zinc-400">{sel.name}</p>
        <div className="rounded-lg bg-zinc-950/50 p-3 ring-1 ring-inset ring-zinc-800">
          <div className="mb-1.5 flex items-baseline justify-between text-xs">
            <span className="font-medium text-zinc-400">Allocation by building type</span>
            {b?.dollars > 0 && !isEx && <span className="tabular font-semibold text-zinc-100">{fmtMoney(b.dollars)} · {fmtInt(b.units)} units</span>}
          </div>
          {isEx ? (
            <p className="text-sm text-rose-300">Excluded by planner.</p>
          ) : !allocs.length ? (
            <p className="text-sm text-zinc-400">No dollars allocated to this tract.</p>
          ) : (
            <>
              <div className="mb-2 flex h-2 overflow-hidden rounded-full bg-zinc-800" aria-hidden="true">
                {allocs.map((a) => <span key={a.iv.id} style={{ width: `${(100 * a.units) / (b.units || 1)}%`, background: a.color }} />)}
              </div>
              <ul className="space-y-1 text-sm">
                {allocs.map((a) => (
                  <li key={a.iv.id} className="flex justify-between gap-3">
                    <span className="flex min-w-0 items-center gap-2 text-zinc-300"><span className="h-2 w-2 shrink-0 rounded-full" style={{ background: a.color }} /><span className="truncate">{a.iv.name}</span></span>
                    <span className="tabular shrink-0 text-emerald-300">{fmtInt(a.units)} units</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-2.5 text-sm sm:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3">
          {rows.map(([k, v, ctx]) => (
            <div key={k} className="min-w-0">
              <dt className="text-xs text-zinc-400">{k}</dt>
              <dd className="tabular text-zinc-100">{v}</dd>
              {ctx && <dd className="text-[10px] text-zinc-400">{ctx}</dd>}
            </div>
          ))}
        </dl>
        <p className="text-[11px] text-zinc-400">“× median” compares with the median tract in this jurisdiction (same ACS fields).</p>
        <div className="flex gap-2">
          {isEx ? <Btn onClick={() => onRestore(sel.fips)}>Restore tract</Btn> : <Btn variant="bad" onClick={() => onReject(sel.fips)}>Exclude tract</Btn>}
        </div>
      </div>
    </Panel>
  )
}
