// Scenario A/B compare: pin the live plan as A, change levers, and see B − A plus the tracts that move most.
import { Btn, ND, Panel, Pill, fmtInt, fmtMoney, fmtPct, isNum } from './primitives.jsx'

const ROWS = [
  ['Units funded', (m) => fmtInt(m?.units), (m) => m?.units, fmtInt],
  ['People housed', (m) => fmtInt(m?.people), (m) => m?.people, fmtInt],
  ['Tracts funded', (m) => fmtInt(m?.funded), (m) => m?.funded, fmtInt],
  ['Dollars allocated', (m) => fmtMoney(m?.spent), (m) => m?.spent, fmtMoney],
  ['% of dollars to QCTs', (m) => fmtPct(m?.qctPct, 0), (m) => m?.qctPct, (d) => `${d.toFixed(0)} pts`],
  ['% of dollars to high-opportunity tracts', (m) => fmtPct(m?.highOppPct, 0), (m) => m?.highOppPct, (d) => `${d.toFixed(0)} pts`],
]

export default function ComparePanel({ pin, cur, curLabel, diffs, names, onPin, onClear, onSelect }) {
  return (
    <Panel
      id="city-compare"
      title="Scenario compare"
      subtitle={pin ? 'A is pinned; B is the live plan. Change any lever to compare.' : 'Pin the current plan as A, then change levers to compare B against it.'}
      action={
        <div className="flex gap-1.5">
          {pin && <Btn onClick={onClear}>Clear A</Btn>}
          <Btn variant="primary" disabled={!cur} onClick={onPin}>{pin ? 'Re-pin A' : 'Pin scenario A'}</Btn>
        </div>
      }
    >
      {!pin ? (
        <p className="text-sm text-zinc-400">No scenario pinned.</p>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
          <div className="min-w-0">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-zinc-400">
                  <tr>
                    <th className="py-1.5 pr-2 font-medium"><span className="sr-only">Metric</span></th>
                    <th className="py-1.5 pr-2 text-right font-medium"><Pill tone="neutral">A</Pill></th>
                    <th className="py-1.5 pr-2 text-right font-medium"><Pill tone="brand">B</Pill></th>
                    <th className="py-1.5 text-right font-medium">B − A</th>
                  </tr>
                </thead>
                <tbody className="tabular divide-y divide-zinc-800/70">
                  {ROWS.map(([k, fmt, raw, fmtD]) => {
                    const d = isNum(raw(cur)) && isNum(raw(pin)) ? raw(cur) - raw(pin) : null
                    return (
                      <tr key={k}>
                        <td className="py-1.5 pr-2 text-zinc-400">{k}</td>
                        <td className="py-1.5 pr-2 text-right text-zinc-300">{fmt(pin)}</td>
                        <td className="py-1.5 pr-2 text-right text-zinc-100">{fmt(cur)}</td>
                        <td className={`py-1.5 text-right ${d > 0.5 ? 'text-emerald-300' : d < -0.5 ? 'text-rose-300' : 'text-zinc-400'}`}>
                          {d == null ? ND : `${d > 0 ? '+' : d < 0 ? '−' : ''}${fmtD(Math.abs(d))}`}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <div className="mt-3 space-y-0.5 text-[11px] text-zinc-400">
              <div><span className="text-zinc-300">A:</span> {pin.label}</div>
              <div><span className="text-indigo-300">B:</span> {curLabel}</div>
              <div>High-opportunity = tract poverty rate below the jurisdiction's median tract (a definition used here, not a HUD designation).</div>
            </div>
          </div>
          <div className="min-w-0">
            <div className="mb-1.5 text-xs font-medium text-zinc-400">Tracts that differ most</div>
            {!diffs.length ? (
              <p className="text-sm text-zinc-400">A and B fund the same tracts with the same dollars.</p>
            ) : (
              <ul className="tabular divide-y divide-zinc-800/70 text-sm">
                {diffs.map((r) => (
                  <li key={r.geoid}>
                    <button type="button" onClick={() => onSelect?.(r.geoid)} className="grid w-full grid-cols-[1fr_auto_4.5rem] gap-3 rounded py-1.5 text-left hover:bg-zinc-800/40">
                      <span className="truncate text-zinc-200">Tract {names[r.geoid] ?? r.geoid}</span>
                      <span className="text-zinc-400">{fmtMoney(r.a)} → {fmtMoney(r.b)}</span>
                      <span className={`text-right ${r.delta > 0 ? 'text-emerald-300' : 'text-rose-300'}`}>{r.delta > 0 ? '+' : '−'}{fmtMoney(Math.abs(r.delta))}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </Panel>
  )
}
