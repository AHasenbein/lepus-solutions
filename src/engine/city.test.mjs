// Tests for the city view's pure modules (src/components/city/*.js). Lives here so `node --test src/engine/` runs it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { applyVacancyCap, populationBaselineUnits, summarize, toCSV, tractShortName, tractsToAreas } from '../components/city/adapter.js'
import {
  CITY_KEYS, blendInputs, cleanExplanation, hasLihtc, highOpportunitySet, lihtcLabel, lihtcUnits, median, opportunityScores,
  readCityHash, scenarioMetrics, stripCityHash, topDiffs, writeCityHash,
} from '../components/city/scenario.js'
import { baselineUnrounded, clampView, filterCities, findTracts, fitBounds, fitFeatures, MAP_H, MAP_W, sortRows, vsMedian, zoomAt } from '../components/city/helpers.js'
import { allocateBudget } from './allocate.js'

const TRACTS = {
  48453000101: { geoid: '48453000101', name: 'Census Tract 1.01; Travis County; Texas', population: 4000, renterHouseholds: 1000, avgRenterHouseholdSize: 2, severelyRentBurdenedPct: 30, severelyBurdenedRenterHouseholds: 300, povertyRate: 25, vacantUnits: 5, isQCT: true },
  48453000200: { geoid: '48453000200', name: 'Census Tract 2; Travis County; Texas', population: 2000, renterHouseholds: 500, avgRenterHouseholdSize: 2, severelyRentBurdenedPct: 10, severelyBurdenedRenterHouseholds: 50, povertyRate: 5, vacantUnits: 100, isQCT: false },
  48453000300: { geoid: '48453000300', name: 'Census Tract 3; Travis County; Texas', population: 1000, renterHouseholds: 200, avgRenterHouseholdSize: 2, severelyRentBurdenedPct: null, severelyBurdenedRenterHouseholds: null, povertyRate: 15, vacantUnits: null, isQCT: null },
}
const IVS = [
  { id: 'acquisition-rehab', name: 'Acq-rehab', costPerUnit: 100000 },
  { id: 'new-construction', name: 'New build', costPerUnit: 200000 },
]

test('tractShortName parses the ACS name, else formats the tract code', () => {
  assert.equal(tractShortName({ name: 'Census Tract 1.01; Travis County; Texas' }), '1.01')
  assert.equal(tractShortName({ geoid: '48453002304' }), '23.04')
  assert.equal(tractShortName({}), '?')
})

test('tractsToAreas maps the proxy shortage and nulls fields with no tract source', () => {
  const a = tractsToAreas(TRACTS)
  const t = a['48453000101']
  assert.equal(t.abbr, '1.01')
  assert.equal(t.eliUnitShortage, 300)
  for (const f of ['homelessPIT', 'unshelteredPIT', 'constructionCostIndex', 'eliRenterHouseholds', 'affordableUnitsPer100Eli']) assert.equal(t[f], null)
  assert.equal(a['48453000300'].eliUnitShortage, null, 'missing source stays null, never estimated')
})

test('summarize rebuilds totals, ranks by dollars and recomputes the cap share', () => {
  const areas = tractsToAreas(TRACTS)
  const allocs = [
    { fips: '48453000200', interventionId: 'x', dollars: 50, units: 1, peopleHoused: 2 },
    { fips: '48453000101', interventionId: 'x', dollars: 100, units: 2, peopleHoused: 4 },
  ]
  const r = summarize({ needScores: {} }, allocs, areas)
  assert.equal(r.totalSpent, 150)
  assert.equal(r.totalUnits, 3)
  assert.equal(r.byState['48453000101'].rank, 1)
  assert.equal(r.byState['48453000200'].rank, 2)
  assert.ok(Math.abs(r.shortageClosedPct - (100 * 3) / 350) < 1e-9)
})

test('applyVacancyCap clamps rehab units to vacant units and reports released dollars', () => {
  const areas = tractsToAreas(TRACTS)
  const base = { needScores: {}, allocations: [
    { fips: '48453000101', interventionId: 'acquisition-rehab', dollars: 1000000, units: 10, peopleHoused: 20 },
    { fips: '48453000101', interventionId: 'new-construction', dollars: 400000, units: 2, peopleHoused: 4 },
    { fips: '48453000300', interventionId: 'acquisition-rehab', dollars: 300000, units: 3, peopleHoused: 6 },
  ] }
  const r = applyVacancyCap(base, areas)
  const rehab = r.allocations.find((a) => a.fips === '48453000101' && a.interventionId === 'acquisition-rehab')
  assert.equal(rehab.units, 5)
  assert.equal(rehab.dollars, 500000)
  assert.equal(rehab.peopleHoused, 10)
  assert.equal(r.vacancyCapReleased, 500000)
  assert.equal(r.vacancyCappedTracts, 1, 'null vacancy (no data) is not capped')
  assert.equal(r.totalUnits, 5 + 2 + 3)
})

test('populationBaselineUnits splits by population and skips excluded tracts', () => {
  const areas = tractsToAreas(TRACTS)
  assert.equal(populationBaselineUnits(700000, areas, IVS), 4 + 2 + 1)
  assert.equal(populationBaselineUnits(700000, areas, IVS, ['48453000101']), 4 + 2)
  assert.equal(populationBaselineUnits(1, areas, []), null)
})

test('toCSV writes one quoted row per funded tract with per-type units', () => {
  const areas = tractsToAreas(TRACTS)
  const result = { needScores: { '48453000101': 0.5 }, allocations: [
    { fips: '48453000101', interventionId: 'acquisition-rehab', dollars: 100000, units: 1, peopleHoused: 2 },
    { fips: '48453000200', interventionId: 'new-construction', dollars: 0, units: 0 },
  ] }
  const lines = toCSV(result, areas, IVS).split('\n')
  assert.equal(lines.length, 2)
  assert.match(lines[0], /"GEOID","tract".*"units_acquisition-rehab","units_new-construction"/)
  assert.match(lines[1], /^"48453000101","1.01","Census Tract 1.01; Travis County; Texas","Y","0.5000","100000","1","2","1","0"$/)
})

test('the engine runs at tract scale through the adapter', () => {
  const areas = tractsToAreas(TRACTS)
  const r = allocateBudget({ budget: 5e6, states: areas, interventions: IVS, weights: { shortage: 0.5, rentBurden: 0.5, homelessness: 0, costEfficiency: 0 }, maxSharePerState: 1 })
  assert.ok(r.totalUnits > 0)
  assert.ok(!r.byState['48453000300']?.dollars, 'a tract with a null unit cap gets nothing')
})

test('LIHTC helpers prefer the full count and label the lower bound', () => {
  assert.equal(lihtcUnits({ existingLihtcUnits: 40, existingLihtcUnitsReported: 30 }), 40)
  assert.equal(lihtcUnits({ existingLihtcUnits: null, existingLihtcUnitsReported: 30 }), 30)
  assert.equal(lihtcUnits({}), null)
  assert.equal(lihtcLabel({ existingLihtcUnitsReported: 30, existingLihtcProjectsUnitsUnreported: 1 }), '30 units reported (1 project with no unit count)')
  assert.equal(lihtcLabel({}), null)
  assert.equal(hasLihtc({ a: {}, b: { existingLihtcUnits: 0 } }), true)
  assert.equal(hasLihtc({ a: {} }), false)
})

test('opportunityScores inverts poverty and the LIHTC penalty zeroes the most saturated tract', () => {
  const areas = tractsToAreas(TRACTS)
  const o = opportunityScores(areas)
  assert.equal(o['48453000200'], 1)
  assert.equal(o['48453000101'], 0)
  assert.equal(o['48453000300'], 0.5)
  const tracts = { '48453000200': { existingLihtcUnits: 100 }, '48453000101': { existingLihtcUnits: 0 }, '48453000300': { existingLihtcUnits: 0 } }
  const p = opportunityScores(areas, { avoidLihtc: true, tracts })
  assert.equal(p['48453000200'], 0)
  assert.equal(p['48453000300'], 0.5)
})

test('blendInputs is the identity at t=0 and carries opportunity in the homelessness slot', () => {
  const areas = tractsToAreas(TRACTS)
  const w = { shortage: 0.3, rentBurden: 0.1, homelessness: 0.4, costEfficiency: 0.2 }
  assert.deepEqual(blendInputs(areas, w, 0, {}), { states: areas, weights: w })
  const { states, weights } = blendInputs(areas, w, 0.5, { '48453000101': 0.25 })
  assert.ok(Math.abs(weights.shortage - 0.375) < 1e-12)
  assert.ok(Math.abs(weights.rentBurden - 0.125) < 1e-12)
  assert.equal(weights.homelessness, 0.5)
  assert.equal(weights.costEfficiency, 0)
  assert.ok(Math.abs(Math.log1p(states['48453000101'].homelessPIT) - 0.25) < 1e-12)
  assert.equal(states['48453000200'].homelessPIT, null)
})

test('cleanExplanation rewrites engine wording for tracts and the blend', () => {
  const lines = ['Planner lens: x', 'A gets $1 (need score 0.5, driven mostly by homelessness).', '3 tracts have missing metrics; see missingData.', 'ELI unit shortage']
  assert.deepEqual(cleanExplanation(lines), ['Planner lens: x', 'A gets $1 (need score 0.5, driven mostly by homelessness).', 'severe-burden unit shortage (ACS proxy)'])
  const out = cleanExplanation(lines, { t: 0.3, lensLabel: 'Planner' })
  assert.match(out[0], /70% need \/ 30% opportunity/)
  assert.match(out[1], /priority score 0.5, driven mostly by the opportunity/)
})

test('median, highOpportunitySet and scenarioMetrics', () => {
  assert.equal(median([3, 1, null, 2]), 2)
  assert.equal(median([4, 1, 2, 3]), 2.5)
  assert.equal(median([null]), null)
  const areas = tractsToAreas(TRACTS)
  const hi = highOpportunitySet(areas)
  assert.deepEqual([...hi], ['48453000200'])
  const result = { totalUnits: 3, peopleHoused: 6, totalSpent: 300, byState: { '48453000101': { dollars: 200 }, '48453000200': { dollars: 100 }, '48453000300': { dollars: 0 } } }
  const m = scenarioMetrics(result, areas, hi)
  assert.equal(m.funded, 2)
  assert.ok(Math.abs(m.qctPct - 200 / 3) < 1e-9)
  assert.ok(Math.abs(m.highOppPct - 100 / 3) < 1e-9)
  assert.equal(scenarioMetrics(null, areas, hi), null)
})

test('topDiffs orders by absolute change and drops ties', () => {
  const d = topDiffs({ a: 10, b: 5, c: 1 }, { a: 2, b: 5, d: 20 }, 8)
  assert.deepEqual(d.map((r) => r.geoid), ['d', 'a', 'c'])
  assert.equal(d[1].delta, -8)
})

test('city hash round-trips and keeps the nationwide keys', () => {
  const s = { cityId: '48453', budget: 25e6, lens: 'community', cap: 0.12, opp: 0.35, qctOnly: true, vacancyCap: false, disabledIv: ['a', 'b'], excluded: ['48453000101'], avoidLihtc: true }
  const h = writeCityHash(s, '#b=1000&l=budget')
  assert.match(h, /^#b=1000&l=budget&view=city/)
  const r = readCityHash(h)
  assert.deepEqual(
    { cityId: r.cityId, budget: r.budget, lens: r.lens, cap: r.cap, opp: r.opp, qctOnly: r.qctOnly, vacancyCap: r.vacancyCap, disabledIv: r.disabledIv, excluded: r.excluded, avoidLihtc: r.avoidLihtc },
    s,
  )
  assert.equal(stripCityHash(h), '#b=1000&l=budget')
  for (const k of CITY_KEYS) assert.ok(!new URLSearchParams(stripCityHash(h).slice(1)).has(k))
})

test('readCityHash rejects invalid values instead of guessing', () => {
  const r = readCityHash('#view=city&cid=abc&cb=-5&cc=90&co=150&cq=yes&cx=123,48453000101')
  assert.equal(r.isCity, true)
  assert.equal(r.cityId, null)
  assert.equal(r.budget, null)
  assert.equal(r.cap, null)
  assert.equal(r.opp, null)
  assert.equal(r.qctOnly, null)
  assert.deepEqual(r.excluded, ['48453000101'])
})

test('filterCities matches every term, name-prefix first', () => {
  const list = [{ id: '1', name: 'San Francisco', state: 'CA' }, { id: '2', name: 'Austin (Travis County)', state: 'TX' }, { id: '3', name: 'Santa Clara County', state: 'CA' }]
  assert.deepEqual(filterCities(list, '').map((c) => c.id), ['1', '2', '3'])
  assert.deepEqual(filterCities(list, 'san').map((c) => c.id), ['1', '3'])
  assert.deepEqual(filterCities(list, 'county ca').map((c) => c.id), ['3'])
  assert.deepEqual(filterCities(list, 'travis').map((c) => c.id), ['2'])
  assert.deepEqual(filterCities(list, 'zzz'), [])
})

test('sortRows keeps nulls last both ways and sorts tract numbers numerically', () => {
  const rows = [{ abbr: '10', v: null }, { abbr: '2.01', v: 3 }, { abbr: '9', v: 1 }]
  assert.deepEqual(sortRows(rows, 'abbr', 1).map((r) => r.abbr), ['2.01', '9', '10'])
  assert.deepEqual(sortRows(rows, 'v', 1).map((r) => r.v), [1, 3, null])
  assert.deepEqual(sortRows(rows, 'v', -1).map((r) => r.v), [3, 1, null])
})

test('findTracts matches tract number with or without the dot, or a GEOID suffix', () => {
  const areas = tractsToAreas(TRACTS)
  assert.deepEqual(findTracts(areas, '1.01'), ['48453000101'])
  assert.deepEqual(findTracts(areas, '101'), ['48453000101'])
  assert.deepEqual(findTracts(areas, '000200'), ['48453000200'])
  assert.deepEqual(findTracts(areas, '  '), [])
})

test('baselineUnrounded counts units before whole-unit rounding, null on unknown cost', () => {
  const r = { allocations: [{ interventionId: 'acquisition-rehab', dollars: 50000 }, { interventionId: 'new-construction', dollars: 100000 }, { interventionId: 'x', dollars: 0 }] }
  assert.equal(baselineUnrounded(r, IVS), 0.5 + 0.5)
  assert.equal(baselineUnrounded({ allocations: [{ interventionId: 'x', dollars: 5 }] }, IVS), null)
  assert.equal(baselineUnrounded(null, IVS), null)
})

test('fitFeatures drops zero-population tracts only when populated ones remain', () => {
  const areas = { a: { population: 10 }, b: { population: 0 }, c: { population: null } }
  const g = { type: 'FeatureCollection', features: ['a', 'b', 'c'].map((id) => ({ properties: { GEOID: id } })) }
  assert.deepEqual(fitFeatures(g, areas).features.map((f) => f.properties.GEOID), ['a', 'c'])
  const onlyEmpty = { type: 'FeatureCollection', features: [{ properties: { GEOID: 'b' } }] }
  assert.equal(fitFeatures(onlyEmpty, areas), onlyEmpty)
})

test('vsMedian', () => {
  assert.equal(vsMedian(20, 10), '2.0× median')
  assert.equal(vsMedian(10.2, 10), 'about the median')
  assert.equal(vsMedian(150, 10), '15× median')
  assert.equal(vsMedian(null, 10), null)
  assert.equal(vsMedian(5, 0), null)
})

test('map zoom stays inside the map and zooms around a fixed point', () => {
  assert.deepEqual(clampView({ k: 0.5, x: 10, y: 10 }), { k: 1, x: 0, y: 0 })
  const v = zoomAt({ k: 1, x: 0, y: 0 }, 2, 100, 100)
  assert.equal(v.k, 2)
  assert.equal(v.x, -100)
  assert.equal(v.y, -100)
  const far = clampView({ k: 2, x: -5000, y: 50 })
  assert.equal(far.x, MAP_W - MAP_W * 2)
  assert.equal(far.y, 0)
  const f = fitBounds([[390, 270], [410, 290]])
  assert.equal(f.k, 6)
  assert.ok(Math.abs(f.x + 6 * 400 - MAP_W / 2) < 1e-9)
  assert.ok(Math.abs(f.y + 6 * 280 - MAP_H / 2) < 1e-9)
})
