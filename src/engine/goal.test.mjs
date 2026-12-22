import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { LENSES, allocateBudget } from './allocate.js'
import { budgetForGoal } from './goal.js'

const load = (f) => JSON.parse(fs.readFileSync(new URL(`../data/${f}`, import.meta.url), 'utf8'))
const STATES = load('states.json').states
const IVS = load('interventions.json').interventions
const params = { states: STATES, interventions: IVS, weights: LENSES.balanced.weights, alpha: 200, maxSharePerState: 0.25 }

test('goal: the returned budget reaches the target and a clearly smaller one does not', () => {
  const g = budgetForGoal(params, { metric: 'peopleHoused', target: 10000 })
  assert.equal(g.reachable, true)
  assert.ok(g.achieved >= 10000)
  const less = allocateBudget({ ...params, budget: g.budget * 0.95 })
  assert.ok(less.peopleHoused < 10000)
})

test('goal: works for units and shortage share', () => {
  const u = budgetForGoal(params, { metric: 'totalUnits', target: 5000 })
  assert.ok(u.reachable && u.result.totalUnits >= 5000)
  const s = budgetForGoal(params, { metric: 'shortageClosedPct', target: 1 })
  assert.ok(s.reachable && s.result.shortageClosedPct >= 1)
})

test('goal: an impossible target reports unreachable with the most the model can do', () => {
  const g = budgetForGoal({ ...params, excludedFips: Object.keys(STATES).slice(1) }, { metric: 'totalUnits', target: 1e9 })
  assert.equal(g.reachable, false)
  assert.equal(g.budget, null)
  assert.ok(g.maxAchievable > 0 && g.maxAchievable < 1e9)
})

test('goal: rejects bad input', () => {
  assert.throws(() => budgetForGoal(params, { metric: 'nope', target: 1 }))
  assert.throws(() => budgetForGoal(params, { metric: 'totalUnits', target: -5 }))
})
