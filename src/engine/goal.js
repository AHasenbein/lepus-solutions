// Inverse of allocateBudget: the smallest budget whose optimized plan reaches a target.
// Pure functions, no React. Uses the same engine, data and settings as the live plan, so the answer
// is a model output (with the same assumptions), never a new estimate.

import { allocateBudget } from './allocate.js'

export const GOAL_METRICS = {
  peopleHoused: { label: 'people housed', fmt: (n) => Math.round(n).toLocaleString('en-US') },
  totalUnits: { label: 'units funded', fmt: (n) => Math.round(n).toLocaleString('en-US') },
  shortageClosedPct: { label: '% of the ELI shortage closed', fmt: (n) => `${n.toFixed(2)}%` },
}

const fin = (v) => typeof v === 'number' && Number.isFinite(v)

/**
 * Finds the smallest budget whose plan reaches `target` on `metric`, by bisection on log(budget).
 * Plan outcomes rise with budget (more money never funds fewer units once chunking is accounted
 * for), so bisection converges; the answer is re-checked at full resolution before returning.
 * @param {object} params allocateBudget params (budget ignored)
 * @param {object} goal
 * @param {'peopleHoused'|'totalUnits'|'shortageClosedPct'} goal.metric
 * @param {number} goal.target
 * @param {number} [goal.min=1e6]   smallest budget searched
 * @param {number} [goal.max=1e13]  largest budget searched
 * @param {number} [goal.tolerance=0.005] relative budget precision
 * @returns {{ reachable: boolean, budget: number|null, result: object|null, achieved: number|null, maxAchievable: number, maxBudget: number, iterations: number }}
 */
export function budgetForGoal(params, { metric, target, min = 1e6, max = 1e13, tolerance = 0.005 } = {}) {
  if (!GOAL_METRICS[metric]) throw new Error(`Unknown goal metric: ${metric}`)
  if (!fin(target) || target <= 0) throw new Error('Goal target must be a positive number')
  const value = (r) => (fin(r?.[metric]) ? r[metric] : 0)
  const run = (budget, chunks) => allocateBudget({ ...params, budget, ...(chunks && { chunks }) })

  // A coarser chunk count makes the search fast; the final answer is verified at full resolution.
  const fast = Math.min(params.chunks ?? 1000, 300)
  const top = run(max, fast)
  const maxAchievable = value(top)
  if (maxAchievable < target) {
    return { reachable: false, budget: null, result: null, achieved: null, maxAchievable, maxBudget: top.totalSpent, iterations: 1 }
  }
  let lo = Math.log(min)
  let hi = Math.log(max)
  let iterations = 1
  while (hi - lo > Math.log1p(tolerance) && iterations < 80) {
    const mid = (lo + hi) / 2
    if (value(run(Math.exp(mid), fast)) >= target) hi = mid
    else lo = mid
    iterations++
  }
  // Round up to a readable figure (3 significant digits), then step up until the full-resolution
  // plan actually reaches the target.
  const roundUp = (b) => { const mag = 10 ** (Math.floor(Math.log10(b)) - 2); return Math.ceil(b / mag) * mag }
  let budget = roundUp(Math.exp(hi))
  let result = run(budget)
  for (let k = 0; k < 20 && value(result) < target && budget < max; k++) {
    budget = roundUp(budget * (1 + tolerance * 2))
    result = run(budget)
    iterations++
  }
  if (value(result) < target) {
    return { reachable: false, budget: null, result: null, achieved: null, maxAchievable, maxBudget: top.totalSpent, iterations }
  }
  return { reachable: true, budget, result, achieved: value(result), maxAchievable, maxBudget: top.totalSpent, iterations }
}
