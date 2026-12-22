// Ranked tract table: sortable columns, text filter, funded/all toggle, CSV export.
import { useMemo, useState } from 'react'
import { Btn, IV_COLORS, ND, Panel, fmtInt, fmtMoney, fmtPct, isNum } from './primitives.jsx'
import { sortRows } from './helpers.js'

const COLS = [
  { key: 'rank', label: '#', num: true, first: 1 },
  { key: 'abbr', label: 'Tract', num: false, first: 1 },
  { key: 'need', label: 'Need', num: true, first: -1 },
  { key: 'dollars', label: 'Dollars', num: true, first: -1 },
  { key: 'units', label: 'Units', num: true, first: -1 },
  { key: 'severe', label: 'Severe burden', num: true, first: -1, hideSm: true },
  { key: 'poverty', label: 'Poverty', num: true, first: -1, hideSm: true },
]
const PAGE = 50

export default function TractTable({ areas, result, byTractType, interventions, qctMap, rejectedSet, selected, onSelect, onExport, sevPct, povPct }) {
  const [sort, setSort] = useState({ key: 'rank', dir: 1 })
  const [scope, setScope] = useState('funded')
  const [q, setQ] = useState('')
  const [limit, setLimit] = useState(PAGE)

  const rows = useMemo(() => Object.values(areas).map((a) => {
    const b = result?.byState?.[a.fips]
    const funded = b?.dollars > 0
    return {
      fips: a.fips,
      abbr: a.abbr,
      rank: funded ? b.rank : null,
      need: result?.needScores?.[a.fips] ?? null,
      dollars: funded ? b.dollars : null,
      units: funded ? b.units : null,
      severe: sevPct(a.severelyRentBurdenedPct),
      poverty: povPct(a.povertyRate),
      funded,
    }
  }), [areas, result, sevPct, povPct])

  const visible = useMemo(() => {
    const term = q.trim().toLowerCase()
    const list = rows.filter((r) => (scope === 'all' || r.funded) && (!term || r.abbr.toLowerCase().includes(term) || r.fips.includes(term)))
    return sortRows(list, sort.key, sort.dir)
  }, [rows, scope, q, sort])
  const fundedCount = rows.filter((r) => r.funded).length

  const click = (c) => setSort((s) => (s.key === c.key ? { key: c.key, dir: -s.dir } : { key: c.key, dir: c.first }))

  return (
    <Panel
      title="Ranked tracts"
      subtitle={`${fmtInt(fundedCount)} of ${fmtInt(rows.length)} tracts funded · click a header to sort`}
      bodyClass="p-0"
      action={<Btn variant="primary" onClick={onExport} disabled={!result}>Export plan CSV</Btn>}
    >
      <div className="flex flex-wrap items-center gap-2 border-b border-zinc-800 px-5 py-3">
        <label className="relative min-w-0 flex-1 sm:max-w-56">
          <span className="sr-only">Filter tracts</span>
          <input
            type="search"
            value={q}
            onChange={(e) => { setQ(e.target.value); setLimit(PAGE) }}
            placeholder="Filter by tract number"
            className="w-full rounded-md border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-400 focus:border-indigo-400 focus:outline-none"
          />
        </label>
        <div role="group" aria-label="Which tracts" className="flex overflow-hidden rounded-md ring-1 ring-inset ring-zinc-700">
          {[['funded', 'Funded'], ['all', 'All tracts']].map(([k, l]) => (
            <button key={k} type="button" aria-pressed={scope === k} onClick={() => { setScope(k); setLimit(PAGE) }} className={`px-2.5 py-1 text-xs ${scope === k ? 'bg-indigo-500/15 text-indigo-200' : 'text-zinc-400 hover:text-zinc-100'}`}>
              {l}
            </button>
          ))}
        </div>
        <span className="tabular text-[11px] text-zinc-400" aria-live="polite">{fmtInt(visible.length)} shown</span>
      </div>
      <div className="max-h-[28rem] overflow-auto" tabIndex={0} role="region" aria-label="Ranked tracts table (scrolls)">
        <table className="w-full text-sm">
          <thead className="sticky top-0 z-10 bg-zinc-900 text-xs text-zinc-400">
            <tr>
              {COLS.map((c) => (
                <th key={c.key} scope="col" aria-sort={sort.key === c.key ? (sort.dir > 0 ? 'ascending' : 'descending') : 'none'} className={`px-3 py-2 font-medium first:pl-5 ${c.num ? 'text-right' : 'text-left'} ${c.hideSm ? 'hidden md:table-cell' : ''}`}>
                  <button type="button" onClick={() => click(c)} className="rounded hover:text-zinc-100">
                    {c.label}<span aria-hidden="true">{sort.key === c.key ? (sort.dir > 0 ? ' ↑' : ' ↓') : ''}</span>
                  </button>
                </th>
              ))}
              <th scope="col" className="px-3 py-2 pr-5 text-left font-medium">Mix</th>
            </tr>
          </thead>
          <tbody className="tabular divide-y divide-zinc-800/70">
            {visible.slice(0, limit).map((r) => {
              const ex = rejectedSet.has(r.fips)
              return (
                <tr key={r.fips} className={`cursor-pointer hover:bg-zinc-800/40 ${selected === r.fips ? 'bg-indigo-500/10' : ''} ${ex ? 'opacity-50' : ''}`} onClick={() => onSelect(r.fips)}>
                  <td className="py-1.5 pl-5 pr-3 text-right text-zinc-400">{r.rank ?? '–'}</td>
                  <td className="whitespace-nowrap px-3 py-1.5 text-zinc-100">
                    <button type="button" className="rounded hover:text-indigo-200" onClick={(e) => { e.stopPropagation(); onSelect(r.fips) }} aria-label={`Tract ${r.abbr}${qctMap[r.fips] ? ', HUD QCT' : ''}${ex ? ', excluded' : ''}`}>
                      {r.abbr}
                    </button>
                    {qctMap[r.fips] && <span className="ml-1.5 text-[10px] text-amber-300">QCT</span>}
                    {ex && <span className="ml-1.5 text-[10px] text-rose-300">excluded</span>}
                  </td>
                  <td className="px-3 py-1.5 text-right text-zinc-300">{isNum(r.need) ? r.need.toFixed(2) : ND}</td>
                  <td className="px-3 py-1.5 text-right text-zinc-100">{r.funded ? fmtMoney(r.dollars) : '–'}</td>
                  <td className="px-3 py-1.5 text-right text-emerald-300">{r.funded ? fmtInt(r.units) : '–'}</td>
                  <td className="hidden px-3 py-1.5 text-right text-zinc-300 md:table-cell">{fmtPct(r.severe, 0)}</td>
                  <td className="hidden px-3 py-1.5 text-right text-zinc-300 md:table-cell">{fmtPct(r.poverty, 0)}</td>
                  <td className="py-1.5 pl-3 pr-5">
                    {r.funded ? (
                      <div className="flex h-1.5 w-16 overflow-hidden rounded-full bg-zinc-800" title={interventions.filter((iv) => byTractType[r.fips]?.[iv.id]).map((iv) => `${iv.short ?? iv.name}: ${fmtInt(byTractType[r.fips][iv.id])}`).join(', ')}>
                        {interventions.map((iv, i) => {
                          const u = byTractType[r.fips]?.[iv.id] ?? 0
                          return u ? <span key={iv.id} style={{ width: `${(100 * u) / (r.units || 1)}%`, background: IV_COLORS[i % IV_COLORS.length] }} /> : null
                        })}
                      </div>
                    ) : <span className="text-zinc-600">–</span>}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {!visible.length && <p className="px-5 py-6 text-center text-sm text-zinc-400">{scope === 'funded' && !q ? 'No funded tracts yet.' : 'No tracts match.'}</p>}
        {visible.length > limit && (
          <div className="border-t border-zinc-800 px-5 py-2 text-center">
            <Btn variant="ghost" onClick={() => setLimit((l) => l + PAGE * 4)}>Show more ({fmtInt(visible.length - limit)} remaining)</Btn>
          </div>
        )}
      </div>
    </Panel>
  )
}
