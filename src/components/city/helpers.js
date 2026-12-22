// Pure helpers behind the city view's picker, tract table, tract detail and map zoom. No React,
// so they run under `node --test` (see src/engine/city.test.mjs).

const fin = (v) => v != null && v !== '' && Number.isFinite(Number(v))
const norm = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')

/** Filters and orders cities by a query: name-prefix matches first, then other matches, each A–Z. */
export function filterCities(list, query) {
  const q = norm(query).trim()
  if (!q) return list
  const terms = q.split(/[\s,]+/).filter(Boolean)
  const scored = []
  for (const c of list) {
    const hay = norm(`${c.name} ${c.state ?? ''} ${c.id}`)
    if (!terms.every((t) => hay.includes(t))) continue
    scored.push([norm(c.name).startsWith(terms[0]) ? 0 : 1, c])
  }
  return scored.sort((a, b) => a[0] - b[0] || a[1].name.localeCompare(b[1].name)).map(([, c]) => c)
}

/** Sorts rows by key/dir with nulls last regardless of direction. Tract names ("6.05") sort numerically. */
export function sortRows(rows, key, dir) {
  return [...rows].sort((a, b) => {
    const x = a[key]
    const y = b[key]
    if (x == null && y == null) return 0
    if (x == null) return 1
    if (y == null) return -1
    if (key === 'abbr') return (parseFloat(x) - parseFloat(y) || String(x).localeCompare(String(y))) * dir
    return (x - y) * dir
  })
}

/** Tract finder: GEOIDs whose tract number starts with the query ("6.05" or "605") or whose GEOID ends with it. */
export function findTracts(areas, query) {
  const q = String(query ?? '').trim().toLowerCase()
  if (!q) return []
  const qn = q.replace(/\./g, '')
  return Object.values(areas)
    .filter((a) => String(a.abbr).toLowerCase().startsWith(q) || String(a.abbr).replace(/\./g, '').startsWith(qn) || String(a.fips).endsWith(qn))
    .map((a) => a.fips)
}

/** "1.8× median" / "about the median"; null when either side is missing or the median is zero. */
export function vsMedian(v, med) {
  if (!fin(v) || !fin(med) || Number(med) === 0) return null
  const r = Number(v) / Number(med)
  if (Math.abs(r - 1) < 0.05) return 'about the median'
  return `${r >= 10 ? Math.round(r) : r.toFixed(1)}× median`
}

/**
 * Units a baseline result buys before whole-unit rounding: sum of dollars / cost per unit.
 * Only valid where the engine prices at national cost (no cost index), as at tract scale.
 * Returns null when any funded allocation has no finite cost.
 */
export function baselineUnrounded(result, interventions) {
  if (!result?.allocations) return null
  const cost = Object.fromEntries((interventions ?? []).map((i) => [i.id, i.costPerUnit]))
  let units = 0
  for (const a of result.allocations) {
    if (!(a.dollars > 0)) continue
    const c = cost[a.interventionId]
    if (!fin(c) || Number(c) <= 0) return null
    units += a.dollars / Number(c)
  }
  return units
}

/** Features to fit the map to: drops zero-population tracts (offshore islands, water) when others remain. */
export function fitFeatures(geometry, areas = {}) {
  const fs = geometry?.features ?? []
  const keep = fs.filter((f) => {
    const a = areas[String(f.properties?.GEOID ?? f.id ?? '')]
    return !a || !(fin(a.population) && Number(a.population) === 0)
  })
  return keep.length && keep.length < fs.length ? { ...geometry, features: keep } : geometry
}

// ---------- map zoom (viewBox units) ----------
export const MAP_W = 800
export const MAP_H = 560
export const K_MIN = 1
export const K_MAX = 12
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi)

/** Keeps the zoomed map covering the viewport (no panning off into empty space). */
export function clampView({ k, x, y }) {
  const kk = clamp(k, K_MIN, K_MAX)
  return { k: kk, x: clamp(x, MAP_W - MAP_W * kk, 0), y: clamp(y, MAP_H - MAP_H * kk, 0) }
}

/** View zoomed by `factor` around the map point (cx, cy), keeping that point fixed on screen. */
export function zoomAt(v, factor, cx = MAP_W / 2, cy = MAP_H / 2) {
  const k = clamp(v.k * factor, K_MIN, K_MAX)
  const f = k / v.k
  return clampView({ k, x: cx - (cx - v.x) * f, y: cy - (cy - v.y) * f })
}

/** View that centers the [[x0,y0],[x1,y1]] box with padding, zoom capped at `maxK`. */
export function fitBounds([[x0, y0], [x1, y1]], maxK = 6) {
  const bw = Math.max(x1 - x0, 1)
  const bh = Math.max(y1 - y0, 1)
  const k = clamp(Math.min(MAP_W / (bw * 2.2), MAP_H / (bh * 2.2), maxK), K_MIN, K_MAX)
  return clampView({ k, x: MAP_W / 2 - k * (x0 + bw / 2), y: MAP_H / 2 - k * (y0 + bh / 2) })
}
