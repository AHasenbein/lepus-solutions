/**
 * Nationwide scenario: URL hash encoding and plan export. Pure functions, no React.
 * City scenarios have their own c-prefixed keys in components/city/scenario.js.
 */

const WEIGHT_KEYS = ['shortage', 'homelessness', 'rentBurden', 'costEfficiency']

/** Slider defaults and ranges. Policy / model settings, not data. Percentages are whole numbers. */
export const SCENARIO_LIMITS = {
  spread: { default: 200, min: 0, max: 500 },
  newBuild: { default: 0, min: 0, max: 60 },
  stateCap: { default: 25, min: 5, max: 100 }, // default matches ENGINE_DEFAULTS.maxSharePerState
}

/**
 * Reads a scenario from a location hash. Missing or invalid values come back null.
 * @param {string} hash "#b=...&l=..."
 * @param {{ lensKeys: string[], interventionIds: string[], fips: string[] }} known valid ids
 */
export function readScenarioHash(hash, { lensKeys, interventionIds, fips }) {
  const p = new URLSearchParams(String(hash ?? '').replace(/^#/, ''))
  const list = (k) => (p.get(k) ? p.get(k).split(',').filter(Boolean) : null)
  const ranged = (k, { min, max }) => {
    const v = p.get(k) ? Number(p.get(k)) : NaN
    return v >= min && v <= max ? v : null
  }
  const b = Number(p.get('b'))
  const w = list('w')?.map(Number)
  return {
    budget: Number.isFinite(b) && b > 0 ? b : null,
    lens: lensKeys.includes(p.get('l')) ? p.get('l') : null,
    weights: w?.length === WEIGHT_KEYS.length && w.every((v) => Number.isFinite(v) && v >= 0) ? Object.fromEntries(WEIGHT_KEYS.map((k, i) => [k, w[i]])) : null,
    excluded: list('x')?.filter((f) => fips.includes(f)) ?? null,
    enabled: list('e')?.filter((id) => interventionIds.includes(id)) ?? null,
    spread: ranged('s', SCENARIO_LIMITS.spread),
    newBuild: ranged('n', SCENARIO_LIMITS.newBuild),
    stateCap: ranged('c', SCENARIO_LIMITS.stateCap),
  }
}

/** Encodes a scenario as "#...". Settings at their default are left out to keep links short. */
export function writeScenarioHash({ budget, lens, weights, excluded, enabled, spread, newBuild, stateCap }, { interventionIds }) {
  const p = new URLSearchParams()
  p.set('b', String(Math.round(budget)))
  p.set('l', lens)
  if (weights) p.set('w', WEIGHT_KEYS.map((k) => weights[k] ?? 0).join(','))
  if (excluded.length) p.set('x', excluded.join(','))
  if (enabled.length !== interventionIds.length) p.set('e', enabled.join(','))
  if (spread !== SCENARIO_LIMITS.spread.default) p.set('s', String(spread))
  if (newBuild !== SCENARIO_LIMITS.newBuild.default) p.set('n', String(newBuild))
  if (stateCap !== SCENARIO_LIMITS.stateCap.default) p.set('c', String(stateCap))
  return `#${p.toString()}`
}

/** states.json fields that drive the allocation, so their sources are cited in the export. */
const ALLOCATION_FIELDS = ['eliUnitShortage', 'affordableUnitsPer100Eli', 'homelessPIT', 'unshelteredPIT', 'severelyRentBurdenedPct', 'constructionCostIndex', 'avgRenterHouseholdSize']

const csvCell = (v) => {
  const s = v == null ? '' : String(v)
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/** One row per funded state and intervention, each carrying the citations behind it. */
export function planToCsv({ result, states, interventions, sources, fieldSources }) {
  const cite = (ids) => [...new Set(ids)].filter((id) => sources[id]).map((id) => `${sources[id].title} (${sources[id].publisher}, ${sources[id].year}) ${sources[id].url}`).join('; ')
  const iv = Object.fromEntries(interventions.map((i) => [i.id, i]))
  const needSources = cite(ALLOCATION_FIELDS.map((f) => fieldSources[f]))
  const rows = [['rank', 'fips', 'state', 'intervention', 'dollars', 'units', 'people_housed', 'need_score', 'cost_sources', 'state_data_sources']]
  for (const a of result?.allocations ?? []) {
    if (!(a.dollars > 0)) continue
    const i = iv[a.interventionId]
    rows.push([result.byState?.[a.fips]?.rank, a.fips, states[a.fips]?.name, i?.name ?? a.interventionId, Math.round(a.dollars), a.units, Math.round(a.peopleHoused ?? 0), a.needScore?.toFixed?.(4), cite(i?.sourceIds ?? []), needSources])
  }
  return rows.map((r) => r.map(csvCell).join(',')).join('\n')
}

/** Full plan with its settings, link and sources, so the file can be checked on its own. */
export function planToJson({ result, params, scenarioUrl, interventions, sources, fieldSources }) {
  const { allocations, byState, byIntervention, ...summary } = result ?? {}
  const interventionSources = Object.fromEntries(interventions.map((i) => [i.id, i.sourceIds ?? []]))
  return JSON.stringify({ generatedBy: 'Lepus Solutions (powered by Lepus Analytics)', scenarioUrl, params, summary, byState, byIntervention, allocations, sources, fieldSources, interventionSources }, null, 2)
}
