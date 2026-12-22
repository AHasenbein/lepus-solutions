import { useState } from 'react'
import { Button, Card, CardHeader } from '../ui.jsx'
import { budgetForGoal, GOAL_METRICS } from '../../engine/goal.js'
import { fmtMoney, fmtNum } from './format.js'

/**
 * "What would it take?": the smallest budget whose optimized plan reaches a target, under the
 * current lens, caps, floor and enabled approaches. `params` are the live allocateBudget params.
 */
export function GoalSolver({ params, budget, onApplyBudget }) {
  const [metric, setMetric] = useState('peopleHoused')
  const [raw, setRaw] = useState('50000')
  const [out, setOut] = useState(null)
  const [busy, setBusy] = useState(false)
  const target = Number(String(raw).replace(/[,\s%]/g, ''))
  const valid = Number.isFinite(target) && target > 0 && (metric !== 'shortageClosedPct' || target <= 100)

  const solve = () => {
    if (!valid) return
    setBusy(true)
    // Let the busy state paint before the (≈50 ms) search runs.
    setTimeout(() => {
      try {
        setOut({ ...budgetForGoal(params, { metric, target }), metric, target })
      } catch (err) {
        setOut({ error: err.message })
      }
      setBusy(false)
    }, 0)
  }

  const m = GOAL_METRICS[metric]
  return (
    <Card>
      <CardHeader title="What would it take?" subtitle="Find the smallest budget that reaches a goal, under the current lens, caps and approaches." />
      <form className="space-y-3 p-5" onSubmit={(e) => { e.preventDefault(); solve() }}>
        <div className="flex flex-wrap items-end gap-2">
          <label className="min-w-0 basis-full">
            <span className="text-xs font-medium text-zinc-400">Goal</span>
            <select
              value={metric}
              onChange={(e) => { setMetric(e.target.value); setOut(null); if (e.target.value === 'shortageClosedPct') setRaw('1') }}
              className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 outline-none focus:border-indigo-500"
            >
              {Object.entries(GOAL_METRICS).map(([k, g]) => <option key={k} value={k}>{g.label}</option>)}
            </select>
          </label>
          <label className="min-w-0 flex-1">
            <span className="text-xs font-medium text-zinc-400">Target</span>
            <input
              inputMode="decimal"
              value={raw}
              onChange={(e) => { setRaw(e.target.value); setOut(null) }}
              aria-invalid={!valid}
              className={`tabular mt-1 w-full rounded-lg border bg-zinc-950 px-3 py-2 text-sm text-zinc-100 outline-none focus:border-indigo-500 ${valid ? 'border-zinc-800' : 'border-rose-500/60'}`}
            />
          </label>
          <Button type="submit" disabled={!valid || busy}>{busy ? 'Solving…' : 'Find budget'}</Button>
        </div>
        <div aria-live="polite">
          {out?.error && <p className="text-xs text-rose-300">{out.error}</p>}
          {out && !out.error && out.reachable && (
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-sm text-zinc-200">
                  About <b className="tabular text-lg text-emerald-300">{fmtMoney(out.budget)}</b> reaches {m.fmt(out.target)} {GOAL_METRICS[out.metric].label}
                </p>
                <Button variant="success" className="px-2.5 py-1 text-xs" onClick={() => onApplyBudget(out.budget)} disabled={out.budget === budget}>
                  {out.budget === budget ? 'Applied' : 'Use this budget'}
                </Button>
              </div>
              <p className="tabular mt-1 text-xs text-zinc-400">
                {fmtNum(out.result.totalUnits)} units · {fmtNum(out.result.peopleHoused)} people · {budget > 0 ? `${(out.budget / budget).toFixed(out.budget / budget < 10 ? 1 : 0)}× the current budget` : ''}
              </p>
            </div>
          )}
          {out && !out.error && !out.reachable && (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
              No budget reaches that under these settings. The most this plan can do is {m.fmt(out.maxAchievable)} {GOAL_METRICS[out.metric].label} (spending {fmtMoney(out.maxBudget)}), because each state&rsquo;s ELI shortage, the share caps and rejected states all bind. Raise the per-state cap or restore states to go further.
            </div>
          )}
          {!out && <p className="text-[11px] text-zinc-400">A model output with the same assumptions as the plan above, not a forecast. Costs are cited per-unit figures.</p>}
        </div>
      </form>
    </Card>
  )
}
