/**
 * Saved nationwide scenarios and scenario-vs-scenario diffs. Pure functions, no React.
 *
 * A saved scenario stores the URL hash that writeScenarioHash produces, so loading one goes
 * through readScenarioHash: the same validation a pasted link gets. Corrupt or stale storage
 * (unknown lens, removed state, out-of-range slider) falls back to defaults instead of breaking.
 */
import { readScenarioHash, writeScenarioHash } from './scenario.js'

export const STORAGE_KEY = 'lepus.scenarios.v1'
const MAX_SAVED = 50
const MAX_NAME = 80

/**
 * Turns a hash into a complete scenario, filling anything missing or invalid from `defaults`.
 * @param {string} hash
 * @param {{ lensKeys: string[], interventionIds: string[], fips: string[] }} known
 * @param {object} defaults full scenario { budget, lens, weights, excluded, enabled, spread, newBuild, stateCap }
 */
export function scenarioFromHash(hash, known, defaults) {
  const r = readScenarioHash(hash, known)
  return {
    budget: r.budget ?? defaults.budget,
    lens: r.lens ?? defaults.lens,
    weights: r.weights ?? null,
    excluded: r.excluded ?? [],
    enabled: r.enabled?.length ? r.enabled : defaults.enabled,
    spread: r.spread ?? defaults.spread,
    newBuild: r.newBuild ?? defaults.newBuild,
    stateCap: r.stateCap ?? defaults.stateCap,
  }
}

const cleanName = (name, fallback) => {
  const s = typeof name === 'string' ? name.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME) : ''
  return s || fallback
}

/**
 * Builds a saved-scenario record.
 * @param {{ name: string, scenario: object, known: object, now?: number, id?: string }} p
 */
export function makeSaved({ name, scenario, known, now = Date.now(), id }) {
  return {
    id: id ?? `s${now.toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`,
    name: cleanName(name, 'Untitled scenario'),
    createdAt: now,
    hash: writeScenarioHash(scenario, known),
  }
}

/** Serializes saved records for localStorage. */
export function serializeSaved(list) {
  return JSON.stringify({ v: 1, scenarios: (list ?? []).slice(0, MAX_SAVED).map(({ id, name, createdAt, hash }) => ({ id, name, createdAt, hash })) })
}

/**
 * Parses localStorage text into saved records. Never throws; bad entries are dropped.
 * @param {string|null} text
 * @returns {Array<{ id: string, name: string, createdAt: number, hash: string }>}
 */
export function parseSaved(text) {
  let data
  try {
    data = JSON.parse(text ?? 'null')
  } catch {
    return []
  }
  const arr = Array.isArray(data?.scenarios) ? data.scenarios : Array.isArray(data) ? data : []
  const seen = new Set()
  const out = []
  for (const s of arr) {
    if (!s || typeof s !== 'object') continue
    if (typeof s.hash !== 'string' || !s.hash.startsWith('#') || s.hash.length > 4000) continue
    const id = typeof s.id === 'string' && s.id && !seen.has(s.id) ? s.id : `s${out.length}x${seen.size}`
    seen.add(id)
    out.push({ id, name: cleanName(s.name, 'Untitled scenario'), createdAt: Number.isFinite(s.createdAt) ? s.createdAt : 0, hash: s.hash })
    if (out.length >= MAX_SAVED) break
  }
  return out
}

/** Renames one record (returns a new list). */
export function renameSaved(list, id, name) {
  return list.map((s) => (s.id === id ? { ...s, name: cleanName(name, s.name) } : s))
}

/**
 * allocateBudget params for a scenario, mirroring how App builds them.
 * @param {object} scenario full scenario
 * @param {{ states: object, interventions: Array, lenses: object, newBuildId: string }} ctx
 */
export function scenarioParams(scenario, { states, interventions, lenses, newBuildId }) {
  const weights = scenario.weights ?? lenses[scenario.lens]?.weights ?? Object.values(lenses)[0].weights
  return {
    budget: scenario.budget,
    states,
    interventions,
    weights,
    enabledInterventions: scenario.enabled,
    excludedFips: scenario.excluded,
    alpha: scenario.spread,
    maxSharePerState: scenario.stateCap / 100,
    minSharePerIntervention: { [newBuildId]: scenario.newBuild / 100 },
  }
}

const TOTAL_KEYS = ['totalSpent', 'totalUnits', 'peopleHoused', 'shortageClosedPct', 'avgCostPerUnit']
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const funded = (r) => Object.entries(r?.byState ?? {}).filter(([, b]) => b.dollars > 0)

/**
 * Compares two allocateBudget results (B relative to A).
 * @returns {{ totals: Record<string, { a: number|null, b: number|null, delta: number|null }>,
 *   statesFunded: { a: number, b: number, delta: number }, gained: string[], lost: string[],
 *   movers: Array<{ fips: string, a: number, b: number, delta: number }> }}
 */
export function diffResults(a, b, { limit = 8 } = {}) {
  const totals = {}
  for (const k of TOTAL_KEYS) {
    const x = num(a?.[k])
    const y = num(b?.[k])
    totals[k] = { a: x, b: y, delta: x != null && y != null ? y - x : null }
  }
  const fa = new Map(funded(a).map(([f, v]) => [f, v.dollars]))
  const fb = new Map(funded(b).map(([f, v]) => [f, v.dollars]))
  const gained = [...fb.keys()].filter((f) => !fa.has(f)).sort((x, y) => fb.get(y) - fb.get(x))
  const lost = [...fa.keys()].filter((f) => !fb.has(f)).sort((x, y) => fa.get(y) - fa.get(x))
  const all = new Set([...fa.keys(), ...fb.keys()])
  const movers = [...all]
    .map((fips) => ({ fips, a: fa.get(fips) ?? 0, b: fb.get(fips) ?? 0 }))
    .map((m) => ({ ...m, delta: m.b - m.a }))
    .filter((m) => Math.abs(m.delta) >= 1)
    .sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta) || x.fips.localeCompare(y.fips))
    .slice(0, limit)
  return { totals, statesFunded: { a: fa.size, b: fb.size, delta: fb.size - fa.size }, gained, lost, movers }
}

/** True when two scenarios encode to the same link. */
export const sameScenario = (a, b, known) => writeScenarioHash(a, known) === writeScenarioHash(b, known)
