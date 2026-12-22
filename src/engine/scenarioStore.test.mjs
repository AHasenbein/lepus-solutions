import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { LENSES, allocateBudget } from './allocate.js'
import { SCENARIO_LIMITS } from './scenario.js'
import { diffResults, makeSaved, parseSaved, renameSaved, sameScenario, scenarioFromHash, scenarioParams, serializeSaved } from './scenarioStore.js'

const load = (f) => JSON.parse(fs.readFileSync(new URL(`../data/${f}`, import.meta.url), 'utf8'))
const STATES = load('states.json').states
const IVS = load('interventions.json').interventions
const known = { lensKeys: Object.keys(LENSES), interventionIds: IVS.map((i) => i.id), fips: Object.keys(STATES) }
const defaults = {
  budget: 1.25e9, lens: 'balanced', weights: null, excluded: [], enabled: known.interventionIds,
  spread: SCENARIO_LIMITS.spread.default, newBuild: SCENARIO_LIMITS.newBuild.default, stateCap: SCENARIO_LIMITS.stateCap.default,
}
const ctx = { states: STATES, interventions: IVS, lenses: LENSES, newBuildId: 'new-construction' }

test('scenarioStore: a saved scenario survives serialize and parse', () => {
  const scenario = { ...defaults, budget: 5e8, lens: 'community', excluded: ['06'], spread: 0, newBuild: 20, stateCap: 40 }
  const rec = makeSaved({ name: '  Advocate   plan ', scenario, known, now: 1000, id: 'a' })
  assert.equal(rec.name, 'Advocate plan')
  const [back] = parseSaved(serializeSaved([rec]))
  assert.deepEqual(back, rec)
  assert.deepEqual(scenarioFromHash(back.hash, known, defaults), scenario)
  assert.ok(sameScenario(scenario, scenarioFromHash(back.hash, known, defaults), known))
})

test('scenarioStore: corrupt storage never throws and bad values fall back to defaults', () => {
  assert.deepEqual(parseSaved('not json'), [])
  assert.deepEqual(parseSaved(null), [])
  assert.deepEqual(parseSaved('{"scenarios": 5}'), [])
  const list = parseSaved(JSON.stringify({ scenarios: [null, 7, { hash: 'nope' }, { id: 'x', name: '', hash: '#b=-5&l=evil&x=06,ZZ&s=9999&c=1' }, { id: 'x', name: 'dup id', hash: '#b=1000' }] }))
  assert.equal(list.length, 2)
  assert.equal(list[0].name, 'Untitled scenario')
  assert.notEqual(list[0].id, list[1].id)
  const s = scenarioFromHash(list[0].hash, known, defaults)
  assert.equal(s.budget, defaults.budget)
  assert.equal(s.lens, defaults.lens)
  assert.deepEqual(s.excluded, ['06'])
  assert.equal(s.spread, defaults.spread)
  assert.equal(s.stateCap, defaults.stateCap)
})

test('scenarioStore: rename keeps the old name when the new one is blank', () => {
  const rec = makeSaved({ name: 'A', scenario: defaults, known, id: 'a' })
  assert.equal(renameSaved([rec], 'a', 'B')[0].name, 'B')
  assert.equal(renameSaved([rec], 'a', '   ')[0].name, 'A')
})

test('scenarioStore: scenarioParams matches the app params and runs', () => {
  const p = scenarioParams({ ...defaults, stateCap: 50, newBuild: 30 }, ctx)
  assert.equal(p.maxSharePerState, 0.5)
  assert.deepEqual(p.minSharePerIntervention, { 'new-construction': 0.3 })
  assert.deepEqual(p.weights, LENSES.balanced.weights)
  const r = allocateBudget(p)
  assert.ok(r.totalUnits > 0)
})

test('scenarioStore: diffResults reports deltas, gained and lost states, and movers', () => {
  const a = allocateBudget(scenarioParams(defaults, ctx))
  const top = Object.entries(a.byState).sort((x, y) => y[1].dollars - x[1].dollars)[0][0]
  const b = allocateBudget(scenarioParams({ ...defaults, excluded: [top] }, ctx))
  const d = diffResults(a, b)
  assert.ok(d.lost.includes(top))
  assert.equal(d.movers[0].fips, top)
  assert.ok(d.movers[0].delta < 0)
  assert.equal(d.totals.totalUnits.delta, b.totalUnits - a.totalUnits)
  assert.equal(d.statesFunded.delta, d.statesFunded.b - d.statesFunded.a)
  const same = diffResults(a, a)
  assert.equal(same.movers.length, 0)
  assert.equal(same.gained.length + same.lost.length, 0)
  assert.equal(diffResults(null, a).totals.totalUnits.delta, null)
})
