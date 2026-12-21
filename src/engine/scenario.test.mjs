import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { ENGINE_DEFAULTS, LENSES, allocateBudget } from './allocate.js'
import { SCENARIO_LIMITS, planToCsv, planToJson, readScenarioHash, writeScenarioHash } from './scenario.js'

const load = (f) => JSON.parse(fs.readFileSync(new URL(`../data/${f}`, import.meta.url), 'utf8'))
const statesData = load('states.json')
const ivData = load('interventions.json')
const STATES = statesData.states
const IVS = ivData.interventions
const SOURCES = { ...statesData.sources, ...ivData.sources }
const known = { lensKeys: Object.keys(LENSES), interventionIds: IVS.map((i) => i.id), fips: Object.keys(STATES) }
const defaults = { budget: 1.25e9, lens: 'balanced', weights: null, excluded: [], enabled: known.interventionIds, spread: 200, newBuild: 0, stateCap: 25 }
const plan = (over = {}) => allocateBudget({ budget: 1e9, states: STATES, interventions: IVS, weights: LENSES.balanced.weights, ...over })

test('scenario: every setting survives a round trip through the hash', () => {
  const s = {
    budget: 730000000, lens: 'community', weights: { shortage: 0.35, homelessness: 0, rentBurden: 1, costEfficiency: 0.05 },
    excluded: ['06', '48'], enabled: known.interventionIds.slice(1), spread: 0, newBuild: 30, stateCap: 10,
  }
  assert.deepEqual(readScenarioHash(writeScenarioHash(s, known), known), s)
})

test('scenario: defaults stay out of the link, and links made before the state cap still work', () => {
  assert.equal(writeScenarioHash(defaults, known), '#b=1250000000&l=balanced')
  const old = readScenarioHash('#b=1000000000&l=budget&s=100&n=20', known)
  assert.equal(old.stateCap, null)
  assert.deepEqual([old.budget, old.lens, old.spread, old.newBuild], [1e9, 'budget', 100, 20])
})

test('scenario: invalid values are ignored, and city keys do not collide', () => {
  const r = readScenarioHash('#b=-5&l=nope&w=1,2&x=99,06&e=fake&s=9999&n=abc&c=400', known)
  assert.deepEqual(r, { budget: null, lens: null, weights: null, excluded: ['06'], enabled: [], spread: null, newBuild: null, stateCap: null })
  for (const c of ['', '0', '4', '101', 'NaN']) assert.equal(readScenarioHash(`#c=${c}`, known).stateCap, null)
  assert.equal(readScenarioHash('#view=city&cc=8', known).stateCap, null)
})

test('scenario: default state cap matches the engine, and a lower cap binds', () => {
  assert.equal(SCENARIO_LIMITS.stateCap.default / 100, ENGINE_DEFAULTS.maxSharePerState)
  const r = plan({ maxSharePerState: 0.05 })
  for (const b of Object.values(r.byState)) assert.ok(b.dollars <= 1e9 * 0.05 + 1)
})

test('explanations name the area instead of printing the template placeholder', () => {
  const capped = plan({ maxSharePerState: 0.05 }).explanation.join('\n')
  assert.match(capped, /hit the state share cap/)
  const none = plan({ excludedFips: known.fips, areaNoun: 'tract' }).explanation.join('\n')
  assert.match(none, /no eligible tract and intervention/)
  assert.ok(!`${capped}${none}`.includes('${'))
})

test('export: CSV and JSON carry source citations', () => {
  const result = plan()
  const ctx = { result, states: STATES, interventions: IVS, sources: SOURCES, fieldSources: statesData.fieldSources }
  const lines = planToCsv(ctx).split('\n')
  assert.equal(lines.length, result.allocations.length + 1)
  assert.match(lines[0], /cost_sources,state_data_sources$/)
  for (const l of lines.slice(1)) {
    assert.ok(l.includes(SOURCES[statesData.fieldSources.eliUnitShortage].url))
    assert.ok(IVS.some((i) => i.sourceIds.every((id) => l.includes(SOURCES[id].url))))
  }
  const json = JSON.parse(planToJson({ ...ctx, params: { maxSharePerState: 0.25 }, scenarioUrl: 'https://example.test/#b=1' }))
  assert.equal(json.scenarioUrl, 'https://example.test/#b=1')
  assert.equal(json.params.maxSharePerState, 0.25)
  for (const id of [...Object.values(json.fieldSources), ...Object.values(json.interventionSources).flat()]) assert.ok(json.sources[id]?.url, id)
})
