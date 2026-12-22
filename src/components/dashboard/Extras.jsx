import { Card, CardHeader } from '../ui.jsx'
import { fmtMoney, fmtNum } from './format.js'
import { planToCsv, planToJson } from '../../engine/scenario.js'

/** Top-5 states under each stakeholder lens, side by side. `byLens` = { key: { label, result } }. */
export function LensCompare({ byLens, states, activeKey }) {
  const entries = Object.entries(byLens)
  if (!entries.length) return null
  const tops = entries.map(([k, { label, result }]) => ({
    key: k,
    label,
    units: result?.totalUnits,
    top: Object.entries(result?.byState ?? {})
      .filter(([, b]) => b.dollars > 0)
      .sort((a, b) => b[1].dollars - a[1].dollars)
      .slice(0, 5),
  }))
  const counts = {}
  tops.forEach((t) => t.top.forEach(([f]) => { counts[f] = (counts[f] ?? 0) + 1 }))
  return (
    <Card>
      <CardHeader title="How stakeholders disagree" subtitle="Top 5 states under each lens at the current budget. States every lens agrees on are highlighted." />
      <div className="grid gap-4 p-5 md:grid-cols-3">
        {tops.map((t) => (
          <div key={t.key} className={`rounded-lg p-4 ring-1 ring-inset ${t.key === activeKey ? 'bg-indigo-500/10 ring-indigo-500/40' : 'bg-zinc-950/40 ring-zinc-800'}`}>
            <div className="flex items-baseline justify-between">
              <div className="text-sm font-semibold text-zinc-100">{t.label}</div>
              <div className="tabular text-xs text-zinc-400">{fmtNum(t.units)} units</div>
            </div>
            <ol className="mt-3 space-y-1.5">
              {t.top.map(([f, b], i) => (
                <li key={f} className="tabular flex justify-between text-xs">
                  <span className={counts[f] === tops.length ? 'font-medium text-emerald-300' : 'text-zinc-300'}>{i + 1}. {states[f]?.name ?? f}</span>
                  <span className="text-zinc-400">{fmtMoney(b.dollars)}</span>
                </li>
              ))}
            </ol>
          </div>
        ))}
      </div>
    </Card>
  )
}

function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** Downloads the plan as CSV and JSON. `plan` is the input of planToCsv and planToJson. */
export function exportPlan(plan) {
  download('lepus-solutions-plan.csv', planToCsv(plan), 'text/csv')
  download('lepus-solutions-plan.json', planToJson(plan), 'application/json')
}
