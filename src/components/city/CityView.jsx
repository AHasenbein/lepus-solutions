// City-scale planner: a local government picks its jurisdiction, sees its census tracts, sets a budget,
// and the shared engine allocates dollars across tracts and building types. Self-contained, no required props.
// Panels live in sibling files (CityPicker, TractMap, TractDetail, TractTable, ApprovalQueue, ComparePanel);
// this file owns state, the engine run and layout.
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import * as engine from '../../engine/allocate.js'
import interventionsData from '../../data/interventions.json'
import TractMap from './TractMap.jsx'
import TractDetail from './TractDetail.jsx'
import TractTable from './TractTable.jsx'
import ApprovalQueue from './ApprovalQueue.jsx'
import ComparePanel from './ComparePanel.jsx'
import CityPicker from './CityPicker.jsx'
import { applyVacancyCap, populationBaselineUnits, toCSV, tractsToAreas } from './adapter.js'
import { rewindCollection } from './geo.js'
import { baselineUnrounded, findTracts, fitFeatures } from './helpers.js'
import { AICityPanel } from '../../ai/CityAI.jsx'
import {
  AFFH_REPEAL_URL, AFFH_RULE_URL, LIHTC_DB_URL, blendInputs, cleanExplanation, hasLihtc, highOpportunitySet, lihtcLabel, lihtcUnits, median, opportunityScores,
  readCityHash, scenarioMetrics, stripCityHash, topDiffs, writeCityHash,
} from './scenario.js'
import {
  BASE, BuildNote, Btn, CitySkeleton, EmptyState, ISSUE_URL, IV_COLORS, Kpi, ND, Panel, Pill, PoweredByLepus, QCT_URL, SourceLink, Toggle,
  asPct, downloadText, fmtInt, fmtMoney, fmtPct, isNum, useJson,
} from './primitives.jsx'
import './city.css'

// The council brief is opened on demand, so it loads as its own chunk.
const CouncilBrief = lazy(() => import('./CouncilBrief.jsx'))

const MIN_B = 1e6
const MAX_B = 2e9
const STEPS = 1000
const DEFAULTS = { budget: 100e6, lens: 'balanced', cap: 0.08, opp: 0, qctOnly: false, vacancyCap: true, disabledIv: [], avoidLihtc: false }
const BUDGET_CHIPS = [10e6, 50e6, 100e6, 250e6, 1e9]

const budgetFromSlider = (v) => MIN_B * Math.pow(MAX_B / MIN_B, v / STEPS)
const sliderFromBudget = (b) => Math.round((STEPS * Math.log(b / MIN_B)) / Math.log(MAX_B / MIN_B))

const METRICS = {
  dollars: { label: 'Dollars allocated', fmt: fmtMoney },
  need: { label: 'Need score', fmt: (v) => (isNum(v) ? Number(v).toFixed(2) : ND) },
  severe: { label: 'Severe rent burden', fmt: (v) => fmtPct(v) },
  poverty: { label: 'Poverty rate', fmt: (v) => fmtPct(v) },
  rent: { label: 'Median gross rent', fmt: fmtMoney },
  opportunity: { label: 'Opportunity (low poverty)', fmt: (v) => (isNum(v) ? Number(v).toFixed(2) : ND) },
  lihtc: { label: 'Existing LIHTC units (reported)', fmt: fmtInt, requires: 'lihtc' },
}

/** Collapsible "why" text so long policy notes do not crowd the controls column. */
const More = ({ summary = 'Why this matters', children }) => (
  <details className="group mt-2 text-xs leading-relaxed text-zinc-400">
    <summary className="cursor-pointer list-none font-medium text-zinc-400 hover:text-zinc-200">
      <span aria-hidden="true" className="mr-1 inline-block transition-transform group-open:rotate-90">▸</span>{summary}
    </summary>
    <div className="mt-1.5">{children}</div>
  </details>
)

// The city hash at the last unmount (this page session). Wins over the page-load link on remount.
let lastCityHash = null

export default function CityView({ interventions: ivProp, initialCityId = '48453', initialHash }) {
  const interventions = useMemo(() => {
    const src = ivProp ?? interventionsData
    return Array.isArray(src) ? src : src?.interventions ?? []
  }, [ivProp])
  const ivPlaceholder = !ivProp && interventionsData?.meta?.placeholder

  // ----- data -----
  const index = useJson(`${BASE}cities/index.json`)
  const cityList = useMemo(() => (Array.isArray(index.data) ? index.data : index.data?.cities ?? []), [index.data])
  // Prefer the hash the page opened with (App may already have rewritten location.hash), but only
  // when it carries city keys; otherwise read the live hash.
  const [h0] = useState(() => {
    const start = lastCityHash ?? initialHash
    const first = start != null ? readCityHash(start) : null
    return first?.cityId || first?.budget != null ? first : readCityHash()
  })
  const [pickedId, setPickedId] = useState(h0.cityId ?? initialCityId)
  const cityMeta = cityList.find((c) => c.id === pickedId) ?? cityList.find((c) => c.id === initialCityId) ?? cityList[0] ?? null
  const cityId = cityMeta?.id ?? null
  const cityFile = cityMeta ? `${BASE}cities/${(cityMeta.file ?? `${cityMeta.id}.json`).replace(/^\/?cities\//, '')}`.replace(/(?<!:)\/\/+/g, '/') : null
  const city = useJson(cityFile)

  // ----- planner state (scoped per city so switching jurisdiction resets the queue) -----
  const [budget, setBudget] = useState(h0.budget ?? DEFAULTS.budget)
  const [lens, setLens] = useState(h0.lens && engine.LENSES?.[h0.lens] ? h0.lens : DEFAULTS.lens)
  const [cap, setCap] = useState(h0.cap ?? DEFAULTS.cap)
  const [qctOnly, setQctOnly] = useState(h0.qctOnly ?? DEFAULTS.qctOnly)
  const [vacancyCap, setVacancyCap] = useState(h0.vacancyCap ?? DEFAULTS.vacancyCap)
  const [disabledIv, setDisabledIv] = useState(h0.disabledIv ?? DEFAULTS.disabledIv)
  // Fair-housing balance, 0 = pure need score, 1 = pure opportunity (low poverty). A policy choice.
  const [opp, setOpp] = useState(h0.opp ?? DEFAULTS.opp)
  const [avoidLihtc, setAvoidLihtc] = useState(h0.avoidLihtc ?? DEFAULTS.avoidLihtc)
  const [metric, setMetric] = useState('dollars')
  const [clickMode, setClickMode] = useState('inspect')
  const [showBrief, setShowBrief] = useState(false)
  const [pinned, setPinned] = useState(null)
  const [finder, setFinder] = useState('')
  const [review, setReview] = useState({ cityId: h0.cityId ?? initialCityId, rejected: h0.excluded ?? [], approved: [], selected: null })
  const rv = review.cityId === cityId ? review : { cityId, rejected: [], approved: [], selected: null }
  const patchReview = (fn) => setReview((r) => fn(r.cityId === cityId ? r : { cityId, rejected: [], approved: [], selected: null }))
  const rejectedSet = useMemo(() => new Set(rv.rejected), [rv.rejected])
  const detailRef = useRef(null)

  const data = city.data
  const areas = useMemo(() => tractsToAreas(data?.tracts ?? {}), [data])
  const geometry = useMemo(() => rewindCollection(data?.geometry), [data])
  const fitGeometry = useMemo(() => fitFeatures(geometry, areas), [geometry, areas])
  const qctAvailable = useMemo(() => Object.values(areas).some((a) => a.isQCT === true), [areas])
  const qctMap = useMemo(() => Object.fromEntries(Object.values(areas).filter((a) => a.isQCT).map((a) => [a.fips, true])), [areas])
  const names = useMemo(() => Object.fromEntries(Object.values(areas).map((a) => [a.fips, a.abbr])), [areas])
  const enabledIv = useMemo(() => interventions.filter((i) => !disabledIv.includes(i.id)), [interventions, disabledIv])
  const weights = (engine.LENSES?.[lens] ?? Object.values(engine.LENSES ?? {})[0])?.weights
  const lensLabel = engine.LENSES?.[lens]?.label ?? lens
  const lihtc = useMemo(() => hasLihtc(data?.tracts), [data])
  const avoid = lihtc && avoidLihtc && opp > 0
  const oppScores = useMemo(() => opportunityScores(areas, { avoidLihtc: avoid, tracts: data?.tracts ?? {} }), [areas, avoid, data])
  const highOpp = useMemo(() => highOpportunitySet(areas), [areas])
  const pct = useMemo(() => {
    const list = Object.values(areas)
    return { poverty: asPct(list.map((a) => a.povertyRate)), severe: asPct(list.map((a) => a.severelyRentBurdenedPct)), burden: asPct(list.map((a) => a.rentBurdenedPct)) }
  }, [areas])
  const medians = useMemo(() => {
    const list = Object.values(areas)
    const keys = ['renterHouseholds', 'medianHouseholdIncome', 'medianGrossRent', 'severelyRentBurdenedPct', 'severelyBurdenedRenterHouseholds', 'povertyRate']
    return Object.fromEntries(keys.map((k) => [k, median(list.map((a) => a[k]))]))
  }, [areas])

  const plan = useMemo(() => {
    const ids = Object.keys(areas)
    if (!ids.length || !enabledIv.length) return null
    const qctExcluded = qctOnly && qctAvailable ? ids.filter((g) => !areas[g].isQCT) : []
    const excludedFips = [...new Set([...rv.rejected.filter((g) => areas[g]), ...qctExcluded])]
    const blend = (w) => blendInputs(areas, w, opp, oppScores)
    const args = { budget, ...blend(weights), interventions: enabledIv, enabledInterventions: enabledIv.map((i) => i.id), excludedFips, maxSharePerState: cap, areaNoun: 'tract', shortageLabel: 'severely burdened renter households (the tract unit cap)' }
    try {
      const raw = engine.allocateBudget(args)
      const result = vacancyCap ? applyVacancyCap(raw, areas) : raw
      let baselineUnits = null
      let gain = null
      if (typeof engine.naiveBaseline === 'function') {
        try {
          const nb = engine.naiveBaseline(args)
          baselineUnits = isNum(nb) ? nb : nb?.totalUnits ?? null
          // A population split spreads dollars so thin at tract scale that most (tract, type) cells buy
          // under one whole unit and round to zero, which overstates the optimizer's gain. Count the
          // baseline's units unrounded instead (dollars / national cost per unit: tracts have no cost
          // index, so the engine prices them at national cost). Conservative: it favors the baseline.
          const unrounded = baselineUnrounded(nb, enabledIv)
          if (!vacancyCap && isNum(result.exactUnits) && isNum(nb?.exactUnits)) {
            // Like for like: both sides unrounded (the vacancy cap, when on, only applies to the plan).
            baselineUnits = nb.exactUnits
            gain = nb.exactUnits > 0 ? (100 * (result.exactUnits - nb.exactUnits)) / nb.exactUnits : null
          } else if (unrounded != null) {
            baselineUnits = unrounded
            gain = unrounded > 0 ? (100 * (result.totalUnits - unrounded)) / unrounded : null
          } else if (typeof engine.efficiencyGain === 'function') {
            const g = engine.efficiencyGain(result, nb)
            gain = isNum(g) ? g : g?.pct ?? g?.gainPct ?? null
          }
        } catch {
          baselineUnits = null
        }
      }
      if (baselineUnits == null) baselineUnits = populationBaselineUnits(result.totalSpent, areas, enabledIv, excludedFips)
      if (gain == null && baselineUnits) gain = (100 * (result.totalUnits - baselineUnits)) / baselineUnits
      const lensCompare = Object.entries(engine.LENSES ?? {}).map(([key, l]) => {
        if (key === lens) return { key, label: l.label, units: result.totalUnits, people: result.peopleHoused }
        const r = engine.allocateBudget({ ...args, ...blend(l.weights) })
        const rr = vacancyCap ? applyVacancyCap(r, areas) : r
        return { key, label: l.label, units: rr.totalUnits, people: rr.peopleHoused }
      })
      return { result, baselineUnits, gain, excludedFips, qctExcluded: qctExcluded.length, lensCompare, error: null }
    } catch (e) {
      return { result: null, error: e.message || String(e) }
    }
  }, [areas, enabledIv, budget, weights, cap, qctOnly, qctAvailable, vacancyCap, rv.rejected, lens, opp, oppScores])

  const result = plan?.result
  const unitsByTract = useMemo(() => Object.fromEntries(Object.entries(result?.byState ?? {}).map(([g, s]) => [g, s.units])), [result])

  const mapValues = useMemo(() => {
    const list = Object.values(areas)
    if (metric === 'dollars') return Object.fromEntries(list.map((a) => [a.fips, result?.byState?.[a.fips]?.dollars ?? 0]))
    if (metric === 'need') return Object.fromEntries(list.map((a) => [a.fips, result?.needScores?.[a.fips] ?? null]))
    if (metric === 'rent') return Object.fromEntries(list.map((a) => [a.fips, a.medianGrossRent]))
    if (metric === 'opportunity') return oppScores
    if (metric === 'lihtc') return Object.fromEntries(list.map((a) => [a.fips, lihtcUnits(data?.tracts?.[a.fips])]))
    const field = metric === 'severe' ? 'severelyRentBurdenedPct' : 'povertyRate'
    const norm = metric === 'severe' ? pct.severe : pct.poverty
    return Object.fromEntries(list.map((a) => [a.fips, norm(a[field])]))
  }, [areas, metric, result, oppScores, data, pct])

  const ranked = useMemo(
    () =>
      Object.entries(result?.byState ?? {})
        .filter(([, s]) => s.dollars > 0)
        .sort((a, b) => b[1].dollars - a[1].dollars)
        .map(([g, s]) => ({ geoid: g, abbr: names[g], ...s })),
    [result, names],
  )
  const byTractType = useMemo(() => {
    const m = {}
    for (const a of result?.allocations ?? []) {
      if (!a.units && !a.dollars) continue
      ;(m[a.fips] ??= {})[a.interventionId] = (m[a.fips]?.[a.interventionId] ?? 0) + a.units
    }
    return m
  }, [result])
  const mix = useMemo(
    () =>
      interventions
        .map((iv, i) => ({ id: iv.id, name: iv.short ?? iv.name, units: result?.byIntervention?.[iv.id]?.units ?? 0, dollars: result?.byIntervention?.[iv.id]?.dollars ?? 0, color: IV_COLORS[i % IV_COLORS.length] }))
        .filter((d) => d.units > 0 || d.dollars > 0),
    [interventions, result],
  )

  const juris = data?.jurisdiction ?? {}
  const sources = data?.sources ?? {}
  const severeTotal = juris.severelyBurdenedRenterHouseholds ?? Object.values(areas).reduce((s, a) => s + (a.severelyBurdenedRenterHouseholds ?? 0), 0)
  const reachedPct = result && severeTotal ? (100 * result.totalUnits) / severeTotal : null

  // Tract finder: matches by tract number ("6.05", "605") or GEOID; outlined on the map.
  const finderMatches = useMemo(() => findTracts(areas, finder), [finder, areas])
  const highlight = useMemo(() => new Set(finderMatches), [finderMatches])

  const reveal = () => requestAnimationFrame(() => detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }))
  const select = (g, { scroll = false } = {}) => {
    patchReview((r) => ({ ...r, selected: g }))
    if (scroll) reveal()
  }
  const selectTract = (g) => {
    if (clickMode === 'exclude') {
      patchReview((r) => ({ ...r, rejected: r.rejected.includes(g) ? r.rejected.filter((x) => x !== g) : [...r.rejected, g] }))
    } else patchReview((r) => ({ ...r, selected: r.selected === g ? null : g }))
  }
  const reject = (g) => patchReview((r) => ({ ...r, rejected: [...new Set([...r.rejected, g])], approved: r.approved.filter((x) => x !== g) }))
  const approve = (g) => patchReview((r) => ({ ...r, approved: [...new Set([...r.approved, g])] }))
  const restore = (g) => patchReview((r) => ({ ...r, rejected: r.rejected.filter((x) => x !== g) }))

  const resetLevers = () => {
    setBudget(DEFAULTS.budget); setLens(DEFAULTS.lens); setCap(DEFAULTS.cap); setOpp(DEFAULTS.opp)
    setQctOnly(DEFAULTS.qctOnly); setVacancyCap(DEFAULTS.vacancyCap); setDisabledIv(DEFAULTS.disabledIv); setAvoidLihtc(DEFAULTS.avoidLihtc)
  }
  const leversChanged = budget !== DEFAULTS.budget || lens !== DEFAULTS.lens || cap !== DEFAULTS.cap || opp !== DEFAULTS.opp || qctOnly !== DEFAULTS.qctOnly || vacancyCap !== DEFAULTS.vacancyCap || disabledIv.length > 0 || avoidLihtc

  const downloadCSV = () => {
    if (!result) return
    downloadText(`lepus-plan-${cityId}-${Math.round(budget / 1e6)}M.csv`, toCSV(result, areas, interventions))
  }

  const sliderVal = sliderFromBudget(budget)
  const queue = ranked.filter((r) => !rejectedSet.has(r.geoid)).slice(0, 8)
  const sel = rv.selected ? areas[rv.selected] : null
  const pitSource = juris.homelessPITSource ? sources[juris.homelessPITSource] ?? juris.homelessPITSource : null

  // ----- shareable hash: merge c-keys into App's hash after App's own write (child effects run first) -----
  const hashState = useMemo(
    () => ({ cityId, budget, lens, cap, opp, qctOnly, vacancyCap, disabledIv, excluded: rv.rejected, avoidLihtc: lihtc && avoidLihtc }),
    [cityId, budget, lens, cap, opp, qctOnly, vacancyCap, disabledIv, rv.rejected, lihtc, avoidLihtc],
  )
  const ready = !!(cityId && data)
  useEffect(() => {
    if (!ready) return undefined
    const t = setTimeout(() => window.history.replaceState(null, '', writeCityHash(hashState, window.location.hash)), 0)
    return () => clearTimeout(t)
  }, [hashState, ready])
  useEffect(() => () => {
    // Remember this session's city settings so returning to the tab restores them, not the page-load link.
    lastCityHash = window.location.hash
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}${stripCityHash(window.location.hash)}`)
  }, [])
  const shareLink = typeof window !== 'undefined' ? `${window.location.origin}${window.location.pathname}${writeCityHash(hashState, window.location.hash)}` : ''

  // ----- scenario metrics, compare, explanation -----
  const metrics = useMemo(() => scenarioMetrics(result, areas, highOpp), [result, areas, highOpp])
  const explanation = useMemo(() => cleanExplanation(result?.explanation ?? [], { t: opp, lensLabel }), [result, opp, lensLabel])
  const scenarioLabel = `${fmtMoney(budget)} · ${lensLabel} · ${Math.round(100 - opp * 100)}/${Math.round(opp * 100)} need/opp${qctOnly ? ' · QCT only' : ''}${rv.rejected.length ? ` · ${rv.rejected.length} excluded` : ''}`
  const pinA = () => metrics && setPinned({ cityId, label: scenarioLabel, ...metrics })
  const pin = pinned?.cityId === cityId ? pinned : null
  const diffs = useMemo(() => (pin && metrics ? topDiffs(pin.dollars, metrics.dollars, 8) : []), [pin, metrics])
  const closeBrief = useCallback(() => setShowBrief(false), [])
  const metricLabel = metric === 'need' && opp > 0 ? 'Priority score (need + opportunity)' : METRICS[metric].label
  const describeTract = useCallback((g) => {
    const b = result?.byState?.[g]
    const lines = []
    if (b?.dollars > 0) lines.push(`Rank #${b.rank} · ${fmtMoney(b.dollars)}`)
    if (metric !== 'poverty' && isNum(areas[g]?.povertyRate)) lines.push(`Poverty rate: ${fmtPct(pct.poverty(areas[g].povertyRate), 0)}`)
    return lines
  }, [result, metric, areas, pct])

  // Compact snapshot of the plan for the AI panel (only sourced data and engine output).
  const aiContext = useMemo(() => {
    if (!result) return null
    const juris = data?.jurisdiction ?? {}
    const tract = (g) => {
      const a = areas[g] ?? {}
      return { tract: a.abbr, isQCT: a.isQCT ?? null, povertyRate: a.povertyRate ?? null, severelyRentBurdenedPct: a.severelyRentBurdenedPct ?? null, medianGrossRent: a.medianGrossRent ?? null }
    }
    return {
      jurisdiction: { name: juris.name ?? cityMeta?.name, state: juris.state ?? cityMeta?.state, population: juris.population ?? null, renterHouseholds: juris.renterHouseholds ?? null, homelessPIT: juris.homelessPIT ?? null },
      params: { budget, lens: lensLabel, perTractCap: cap, opportunityWeight: opp, qctOnly: qctOnly && qctAvailable, vacancyCap, excludedTracts: rv.rejected.length },
      totals: { spent: result.totalSpent, units: result.totalUnits, peopleHoused: result.peopleHoused, tractsFunded: metrics?.funded, qctPct: metrics?.qctPct, highOppPct: metrics?.highOppPct, severelyBurdenedReachedPct: reachedPct, gainVsPopulationSplitPct: plan?.gain ?? null },
      mix: mix.map((m) => ({ type: m.name, units: m.units, dollars: m.dollars })),
      topTracts: ranked.slice(0, 10).map((r) => ({ ...tract(r.geoid), dollars: r.dollars, units: r.units, needScore: r.needScore, byType: byTractType[r.geoid] })),
      selectedTract: sel ? { ...tract(sel.fips), dollars: result.byState?.[sel.fips]?.dollars ?? 0, units: result.byState?.[sel.fips]?.units ?? 0 } : null,
      explanation,
    }
  }, [result, areas, data, cityMeta, budget, lensLabel, cap, opp, qctOnly, qctAvailable, vacancyCap, rv.rejected.length, metrics, reachedPct, plan, mix, ranked, byTractType, sel, explanation])

  const onFinderKey = (e) => {
    if (e.key === 'Enter' && finderMatches.length) { e.preventDefault(); select(finderMatches[0], { scroll: true }) }
    if (e.key === 'Escape') setFinder('')
  }
  const onFinderChange = (v) => {
    setFinder(v)
    const exact = Object.values(areas).find((a) => a.abbr === v.trim())
    if (exact) select(exact.fips)
  }

  // ---------- render ----------
  return (
    <div className="lepus-city min-h-screen bg-zinc-950 text-zinc-100">
      <div className="mx-auto max-w-7xl space-y-5 px-4 py-6 sm:px-6">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <div className="text-[11px] font-semibold uppercase tracking-widest text-indigo-300">City planner · census tracts</div>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-zinc-50">{juris.name ?? cityMeta?.name ?? 'Choose a jurisdiction'}</h1>
            <p className="mt-0.5 text-xs text-zinc-400">
              {cityList.length ? `${cityList.length} jurisdictions available · ` : ''}
              {cityMeta?.state ? `${cityMeta.state} · ` : ''}
              {isNum(cityMeta?.tractCount) ? `${fmtInt(cityMeta.tractCount)} census tracts` : ''}
            </p>
            <PoweredByLepus />
          </div>
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <CityPicker cities={cityList} value={cityId} onChange={setPickedId} loading={index.loading} />
            <a className="rounded-lg px-3 py-2 text-xs text-zinc-400 ring-1 ring-inset ring-zinc-800 hover:text-zinc-100" href={ISSUE_URL} target="_blank" rel="noreferrer">
              Request your city
            </a>
            <Btn variant="primary" className="py-2" disabled={!result} onClick={() => setShowBrief(true)}>Print council brief</Btn>
          </div>
        </header>

        {ivPlaceholder && (
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-2 text-xs text-amber-200">
            Intervention costs are placeholders until the sourced cost file lands. Tract data below is ACS / HUD.
          </div>
        )}

        {index.loading && <CitySkeleton label="Loading jurisdictions…" />}
        {index.error && (
          <EmptyState title="No city data published yet" action={<Btn onClick={index.retry}>Try again</Btn>}>
            <p>Could not load <code className="mono text-xs">cities/index.json</code> ({index.error}).</p>
            <p className="mt-2"><BuildNote /></p>
          </EmptyState>
        )}
        {!index.loading && !index.error && !cityList.length && <EmptyState title="No jurisdictions in the index"><BuildNote /></EmptyState>}
        {cityMeta && city.loading && <CitySkeleton label={`Loading ${cityMeta.name} tracts…`} />}
        {cityMeta && city.error && (
          <EmptyState title={`Could not load ${cityMeta.name}`} action={<Btn onClick={city.retry}>Try again</Btn>}>
            <p>{city.error}</p>
            <p className="mt-2"><BuildNote /></p>
          </EmptyState>
        )}

        {data && (
          <>
            {/* Jurisdiction header */}
            <section aria-label="Jurisdiction at a glance" className="grid grid-cols-2 gap-4 rounded-xl border border-zinc-800 bg-zinc-900/60 p-5 md:grid-cols-5">
              <Kpi label="Population" value={fmtInt(juris.population ?? cityMeta?.population)} />
              <Kpi label="Renter households" value={fmtInt(juris.renterHouseholds)} />
              <Kpi label="Severely burdened renters" value={fmtInt(severeTotal || null)} hint="paying 50%+ of income on rent" valueClass="text-rose-300" />
              <Kpi
                label="Homeless (PIT count)"
                value={fmtInt(juris.homelessPIT)}
                hint={pitSource ? <SourceLink source={pitSource} /> : 'CoC count not available'}
                valueClass="text-amber-300"
              />
              <Kpi label="Census tracts" value={fmtInt(Object.keys(areas).length)} hint={`${fmtInt(Object.keys(qctMap).length)} HUD QCTs`} />
            </section>

            <div className="grid gap-5 lg:grid-cols-[320px_minmax(0,1fr)]">
              {/* Controls: stick beside the results on wide screens so levers stay in reach while you read. */}
              <aside aria-label="Plan levers" className="min-w-0 space-y-5 lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:self-start lg:overflow-y-auto lg:pr-1">
                <Panel
                  title="Budget"
                  subtitle="Local scale, log slider"
                  action={leversChanged ? <Btn variant="ghost" className="px-2 py-1" onClick={resetLevers} title="Reset every lever to its default">Reset levers</Btn> : null}
                >
                  <div className="tabular text-3xl font-semibold tracking-tight text-zinc-50">{fmtMoney(budget)}</div>
                  <input
                    type="range"
                    className="lepus-range mt-3"
                    min={0}
                    max={STEPS}
                    value={sliderVal}
                    style={{ '--fill': `${(100 * sliderVal) / STEPS}%` }}
                    onChange={(e) => setBudget(Math.round(budgetFromSlider(Number(e.target.value)) / 1e5) * 1e5)}
                    aria-label="Budget"
                    aria-valuetext={fmtMoney(budget)}
                  />
                  <div className="tabular mt-1 flex justify-between text-[11px] text-zinc-400"><span>$1M</span><span>$2B</span></div>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {BUDGET_CHIPS.map((b) => (
                      <button key={b} type="button" aria-pressed={budget === b} onClick={() => setBudget(b)} className={`tabular rounded-md px-2 py-1 text-[11px] ring-1 ring-inset ${budget === b ? 'bg-indigo-500/15 text-indigo-200 ring-indigo-500/40' : 'text-zinc-400 ring-zinc-800 hover:text-zinc-100'}`}>
                        {fmtMoney(b)}
                      </button>
                    ))}
                  </div>
                </Panel>

                <Panel title="Priorities" subtitle="Stakeholder lens">
                  <div className="grid gap-1.5" role="group" aria-label="Stakeholder lens">
                    {Object.entries(engine.LENSES ?? {}).map(([k, l]) => (
                      <button
                        key={k}
                        type="button"
                        aria-pressed={lens === k}
                        onClick={() => setLens(k)}
                        className={`rounded-lg px-3 py-2 text-left text-sm ring-1 ring-inset transition-colors ${lens === k ? 'bg-indigo-500/15 text-indigo-100 ring-indigo-500/40' : 'text-zinc-300 ring-zinc-800 hover:bg-zinc-800/60'}`}
                      >
                        <span className="block">{l.label}</span>
                        {l.description && <span className="block text-[11px] text-zinc-400">{l.description}</span>}
                      </button>
                    ))}
                  </div>
                  <div className="mt-4">
                    <div className="flex justify-between text-xs text-zinc-400">
                      <label htmlFor="city-cap">Max share of budget per tract</label>
                      <span className="tabular text-zinc-100">{Math.round(cap * 100)}%</span>
                    </div>
                    <input id="city-cap" type="range" className="lepus-range mt-1" min={2} max={50} value={Math.round(cap * 100)} style={{ '--fill': `${((cap * 100 - 2) / 48) * 100}%` }} onChange={(e) => setCap(Number(e.target.value) / 100)} aria-valuetext={`${Math.round(cap * 100)}%`} />
                  </div>
                </Panel>

                <Panel title="Fair-housing balance" subtitle="Need ↔ Opportunity" action={<Pill tone="warn">Policy choice</Pill>}>
                  <div className="flex justify-between text-xs">
                    <span className={opp < 1 ? 'text-zinc-100' : 'text-zinc-400'}>Need <span className="tabular">{Math.round(100 - opp * 100)}%</span></span>
                    <span className={opp > 0 ? 'text-zinc-100' : 'text-zinc-400'}>Opportunity <span className="tabular">{Math.round(opp * 100)}%</span></span>
                  </div>
                  <input type="range" className="lepus-range mt-1" min={0} max={100} step={5} value={Math.round(opp * 100)} style={{ '--fill': `${Math.round(opp * 100)}%` }} onChange={(e) => setOpp(Number(e.target.value) / 100)} aria-label="Need versus opportunity balance" aria-valuetext={`${Math.round(100 - opp * 100)}% need, ${Math.round(opp * 100)}% opportunity`} />
                  <More>
                    Need is the engine&rsquo;s tract need score. Opportunity scores low-poverty tracts higher (ACS poverty rate, inverted), reflecting the fair-housing concern about
                    concentrating subsidized housing in high-poverty areas set out in HUD&rsquo;s{' '}
                    <a className="text-indigo-300 hover:underline" href={AFFH_RULE_URL} target="_blank" rel="noreferrer">2015 AFFH rule</a> (terminated by HUD in{' '}
                    <a className="text-indigo-300 hover:underline" href={AFFH_REPEAL_URL} target="_blank" rel="noreferrer">2025</a>). The weight is an assumption you choose, not data.
                  </More>
                  {lihtc && (
                    <div className="mt-3">
                      <Toggle
                        checked={avoidLihtc}
                        disabled={!(opp > 0)}
                        onChange={setAvoidLihtc}
                        label="Avoid concentrating: down-weight tracts with existing LIHTC units"
                        hint={!(opp > 0) ? 'Raise Opportunity above 0% to use this.' : null}
                      />
                      <More summary="How the down-weight works">
                        Scales the opportunity component by 1 − (normalized existing LIHTC units per renter household). Where a project has no unit count, reported units are used (a lower bound). Model assumption; applies when Opportunity &gt; 0.{' '}
                        <a className="text-indigo-300 hover:underline" href={LIHTC_DB_URL} target="_blank" rel="noreferrer">HUD LIHTC database</a>
                      </More>
                    </div>
                  )}
                </Panel>

                <Panel title="Local policy levers">
                  <div className="space-y-4">
                    <Toggle
                      checked={qctOnly && qctAvailable}
                      disabled={!qctAvailable}
                      onChange={setQctOnly}
                      label="Prioritize HUD Qualified Census Tracts"
                      hint={
                        qctAvailable ? (
                          <>
                            Restricts spending to QCTs, where LIHTC projects get a 130% eligible-basis boost (IRC §42(d)(5)(B)).{' '}
                            <a className="text-indigo-300 hover:underline" href={QCT_URL} target="_blank" rel="noreferrer">HUD QCT list</a>
                          </>
                        ) : (
                          'No QCT designations in this file, so the lever is off.'
                        )
                      }
                    />
                    <Toggle
                      checked={vacancyCap}
                      onChange={setVacancyCap}
                      label="Cap acquisition-rehab by vacant units"
                      hint={
                        vacancyCap && result?.vacancyCappedTracts
                          ? `Capped in ${result.vacancyCappedTracts} tracts; ${fmtMoney(result.vacancyCapReleased)} left unspent.`
                          : 'Rehab units in a tract cannot exceed its ACS vacant housing units.'
                      }
                    />
                    <fieldset>
                      <legend className="mb-2 text-xs font-medium text-zinc-400">Building types</legend>
                      <div className="grid gap-1.5">
                        {interventions.map((iv, i) => {
                          const on = !disabledIv.includes(iv.id)
                          const last = on && enabledIv.length === 1
                          return (
                            <label key={iv.id} className={`flex items-center justify-between gap-2 text-sm text-zinc-300 ${last ? '' : 'cursor-pointer'}`} title={last ? 'At least one building type must stay on' : undefined}>
                              <span className="flex min-w-0 items-center gap-2">
                                <input type="checkbox" className="h-4 w-4 shrink-0 accent-indigo-500" checked={on} disabled={last} onChange={(e) => setDisabledIv((d) => (e.target.checked ? d.filter((x) => x !== iv.id) : [...d, iv.id]))} />
                                <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: IV_COLORS[i % IV_COLORS.length] }} />
                                <span className="truncate">{iv.short ?? iv.name}</span>
                              </span>
                              <span className="tabular shrink-0 text-xs text-zinc-400">{fmtMoney(iv.costPerUnit)}/unit</span>
                            </label>
                          )
                        })}
                      </div>
                    </fieldset>
                  </div>
                </Panel>
              </aside>

              {/* Results */}
              <div className="min-w-0 space-y-5">
                <section aria-label="Plan results" className="grid grid-cols-2 gap-4 rounded-xl border border-zinc-800 bg-zinc-900/60 p-5 md:grid-cols-5">
                  <Kpi label="Units funded" value={fmtInt(result?.totalUnits)} valueClass="text-emerald-300" hint={result ? `${fmtInt(ranked.length)} tracts funded` : undefined} />
                  <Kpi label="People housed" value={fmtInt(result?.peopleHoused)} hint="units × renter household size" />
                  <Kpi label="Severely burdened reached" value={fmtPct(reachedPct)} hint="units / severely burdened renter HHs" />
                  <Kpi label="Avg cost per unit" value={fmtMoney(result?.avgCostPerUnit)} hint={result ? `${fmtMoney(result.totalSpent)} spent` : undefined} />
                  <Kpi
                    label="vs. population split"
                    value={isNum(plan?.gain) ? `${plan.gain >= 0 ? '+' : ''}${plan.gain.toFixed(1)}%` : ND}
                    hint={plan?.baselineUnits != null ? `population split: ${fmtInt(plan.baselineUnits)} units` : undefined}
                    valueClass={plan?.gain > 0 ? 'text-emerald-300' : 'text-zinc-50'}
                  />
                </section>
                {plan?.error && <div role="alert" className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-2 text-xs text-rose-200">Optimizer error: {plan.error}</div>}
                {!enabledIv.length && <div role="alert" className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-2 text-xs text-amber-200">Turn on at least one building type to run the plan.</div>}

                <Panel
                  title="Census tracts"
                  subtitle={plan?.qctExcluded ? `${plan.qctExcluded} non-QCT tracts excluded by policy` : 'Choropleth by metric; circles are units funded'}
                  action={
                    <div className="flex flex-wrap justify-end gap-1.5">
                      <label className="sr-only" htmlFor="city-metric">Map metric</label>
                      <select id="city-metric" className="rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1 text-xs text-zinc-200" value={metric} onChange={(e) => setMetric(e.target.value)}>
                        {Object.entries(METRICS).filter(([, m]) => m.requires !== 'lihtc' || lihtc).map(([k, m]) => <option key={k} value={k}>{m.label}</option>)}
                      </select>
                      <div role="group" aria-label="Map click action" className="flex overflow-hidden rounded-md ring-1 ring-inset ring-zinc-700">
                        {['inspect', 'exclude'].map((m) => (
                          <button key={m} type="button" aria-pressed={clickMode === m} onClick={() => setClickMode(m)} className={`px-2 py-1 text-xs capitalize ${clickMode === m ? (m === 'exclude' ? 'bg-rose-500/15 text-rose-200' : 'bg-indigo-500/15 text-indigo-200') : 'text-zinc-400 hover:text-zinc-100'}`}>
                            {m}
                          </button>
                        ))}
                      </div>
                    </div>
                  }
                >
                  <div className="mb-3 flex flex-wrap items-center gap-2">
                    <label className="relative min-w-0 flex-1 sm:max-w-64">
                      <span className="sr-only">Find a tract by number</span>
                      <input
                        type="search"
                        list="city-tract-list"
                        value={finder}
                        onChange={(e) => onFinderChange(e.target.value)}
                        onKeyDown={onFinderKey}
                        placeholder="Find a tract (e.g. 6.05)"
                        className="w-full rounded-md border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-400 focus:border-indigo-400 focus:outline-none"
                      />
                      <datalist id="city-tract-list">
                        {Object.values(areas).map((a) => <option key={a.fips} value={a.abbr} />)}
                      </datalist>
                    </label>
                    <span className="text-[11px] text-zinc-400" aria-live="polite">
                      {finder.trim() ? (finderMatches.length ? `${finderMatches.length} match${finderMatches.length === 1 ? '' : 'es'} outlined · Enter opens the first` : 'No tract matches') : clickMode === 'exclude' ? 'Exclude mode: clicking a tract removes it from the plan' : ''}
                    </span>
                  </div>
                  <TractMap
                    geometry={geometry}
                    fitTo={fitGeometry}
                    values={mapValues}
                    units={unitsByTract}
                    qct={qctMap}
                    excluded={rejectedSet}
                    selected={rv.selected}
                    onSelect={selectTract}
                    formatValue={METRICS[metric].fmt}
                    label={metricLabel}
                    names={names}
                    highlight={highlight}
                    describe={describeTract}
                  />
                </Panel>

                <div ref={detailRef} className="scroll-mt-24">
                  <TractDetail
                    sel={sel}
                    result={result}
                    byTractType={byTractType}
                    interventions={interventions}
                    rejected={sel ? rejectedSet.has(sel.fips) : false}
                    oppScore={sel ? oppScores[sel.fips] : null}
                    opp={opp}
                    lihtcText={lihtc && sel ? lihtcLabel(data?.tracts?.[sel.fips]) : undefined}
                    medians={medians}
                    pct={pct}
                    top={ranked[0]}
                    onPick={(g) => select(g)}
                    onReject={reject}
                    onRestore={restore}
                    onClear={() => select(null)}
                  />
                </div>

                <ApprovalQueue
                  queue={queue}
                  approved={rv.approved}
                  rejected={rv.rejected}
                  names={names}
                  qctMap={qctMap}
                  selected={rv.selected}
                  onSelect={(g) => select(g, { scroll: true })}
                  onApprove={approve}
                  onReject={reject}
                  onRestore={restore}
                  onApproveAll={() => patchReview((r) => ({ ...r, approved: [...new Set([...r.approved, ...queue.map((q) => q.geoid)])] }))}
                  onRestoreAll={() => patchReview((r) => ({ ...r, rejected: [] }))}
                />
              </div>
            </div>

            <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
              <TractTable
                areas={areas}
                result={result}
                byTractType={byTractType}
                interventions={interventions}
                qctMap={qctMap}
                rejectedSet={rejectedSet}
                selected={rv.selected}
                onSelect={(g) => select(g, { scroll: true })}
                onExport={downloadCSV}
                sevPct={pct.severe}
                povPct={pct.poverty}
              />

              <div className="min-w-0 space-y-5">
                <Panel title="Intervention mix" subtitle="Units funded by building type">
                  {!mix.length ? (
                    <p className="text-sm text-zinc-400">Nothing funded.</p>
                  ) : (
                    <>
                      <div className="h-44">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={mix} layout="vertical" margin={{ left: 8, right: 16, top: 4, bottom: 4 }}>
                            <CartesianGrid horizontal={false} stroke="var(--chart-grid)" />
                            <XAxis type="number" tick={{ fill: 'var(--chart-tick)', fontSize: 11 }} axisLine={false} tickLine={false} />
                            <YAxis type="category" dataKey="name" width={80} tick={{ fill: 'var(--chart-tick)', fontSize: 11 }} axisLine={false} tickLine={false} />
                            <Tooltip
                              cursor={{ fill: 'rgba(129,140,248,0.08)' }}
                              contentStyle={{ background: 'var(--chart-tip-bg)', border: '1px solid var(--chart-tip-border)', borderRadius: 8, fontSize: 12, color: 'var(--chart-tip-text)' }}
                              labelStyle={{ color: 'var(--chart-tip-text)' }}
                              formatter={(v, _n, p) => [`${fmtInt(v)} units · ${fmtMoney(p?.payload?.dollars)}`, 'Funded']}
                            />
                            <Bar dataKey="units" radius={[0, 4, 4, 0]} isAnimationActive={false}>
                              {mix.map((d) => <Cell key={d.id} fill={d.color} />)}
                            </Bar>
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                      <ul className="mt-2 space-y-1 text-xs">
                        {mix.map((d) => (
                          <li key={d.id} className="tabular flex justify-between gap-2 text-zinc-300">
                            <span className="flex items-center gap-2"><span className="h-2 w-2 rounded-full" style={{ background: d.color }} />{d.name}</span>
                            <span className="text-zinc-400">{fmtInt(d.units)} units · {fmtMoney(d.dollars)}{result?.totalSpent ? ` (${Math.round((100 * d.dollars) / result.totalSpent)}%)` : ''}</span>
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </Panel>
                {plan?.lensCompare?.length > 1 && (
                  <Panel title="Lens comparison" subtitle="Same budget and levers, different priorities. Click to switch.">
                    <ul className="space-y-1">
                      {plan.lensCompare.map((l) => (
                        <li key={l.key}>
                          <button type="button" aria-pressed={l.key === lens} onClick={() => setLens(l.key)} className={`flex w-full flex-wrap justify-between gap-x-3 rounded-md px-2 py-1.5 text-left text-sm ${l.key === lens ? 'bg-indigo-500/10 text-indigo-200' : 'text-zinc-300 hover:bg-zinc-800/60'}`}>
                            <span>{l.label}</span>
                            <span className="tabular text-xs text-zinc-400">{fmtInt(l.units)} units · {fmtInt(l.people)} people</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </Panel>
                )}
              </div>
            </div>

            <ComparePanel pin={pin} cur={metrics} curLabel={scenarioLabel} diffs={diffs} names={names} onPin={pinA} onClear={() => setPinned(null)} onSelect={(g) => select(g, { scroll: true })} />

            {explanation.length > 0 && (
              <Panel title="Why this plan">
                <ul className="list-disc space-y-1 pl-5 text-sm text-zinc-400">
                  {explanation.map((e, i) => <li key={i}>{e}</li>)}
                </ul>
              </Panel>
            )}

            {aiContext && <AICityPanel context={aiContext} />}

            {/* Sources and outlets */}
            <Panel title="Sources and method">
              <div className="space-y-3 break-words text-xs leading-relaxed text-zinc-400">
                <ul className="space-y-1">
                  {Object.entries(sources).map(([id, s]) => (
                    <li key={id}><span className="mono text-zinc-400">{id}</span>: <SourceLink source={s} /></li>
                  ))}
                  <li><span className="mono text-zinc-400">hud-qct</span>: <a className="text-indigo-300 hover:underline" href={QCT_URL} target="_blank" rel="noreferrer">HUD Qualified Census Tracts</a></li>
                </ul>
                <p>
                  The engine's unit cap per tract uses ACS severely cost-burdened renter households (50%+ of income on rent) as a proxy for the
                  NLIHC extremely-low-income unit shortage, which is not published below the state level. Tract-level PIT homelessness and
                  construction cost indices do not exist, so those weights are renormalized away. Unknown values show as “no data”.
                </p>
                <p><BuildNote /></p>
              </div>
            </Panel>

            {/* Sticky live readout (phones): the result stays visible while you drag sliders. */}
            {result && (
              <div aria-hidden="true" className="pointer-events-none sticky bottom-3 z-10 lg:hidden">
                <div className="tabular flex items-center justify-between gap-3 rounded-full border border-zinc-700 bg-zinc-900/95 px-4 py-2 text-sm shadow-lg shadow-black/50 backdrop-blur">
                  <span className="text-zinc-400">{fmtMoney(budget)}</span>
                  <span className="font-semibold text-emerald-300">{fmtInt(result.totalUnits)} units</span>
                  <span className="text-zinc-300">{fmtInt(ranked.length)} tracts</span>
                </div>
              </div>
            )}
          </>
        )}

        {showBrief && data && result && (
          <Suspense fallback={null}>
            <CouncilBrief
              juris={{ ...juris, name: juris.name ?? cityMeta?.name, state: juris.state ?? cityMeta?.state }}
              meta={data.meta}
              sources={sources}
              ivSources={interventionsData?.sources}
              interventions={interventions}
              geometry={geometry}
              areas={areas}
              result={result}
              metrics={metrics}
              top={ranked.slice(0, 10)}
              byTractType={byTractType}
              params={{ budget, lensLabel, cap, opp, qctOnly: qctOnly && qctAvailable, vacancyCap, avoidLihtc: avoid, enabled: enabledIv.map((i) => i.id), excludedCount: rv.rejected.length }}
              headline={{ reachedPct, gain: plan?.gain }}
              explanation={explanation}
              link={shareLink}
              lihtc={lihtc}
              povPct={pct.poverty}
              onClose={closeBrief}
            />
          </Suspense>
        )}

        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800 pt-4">
          <PoweredByLepus />
          <a className="text-xs text-zinc-400 hover:text-zinc-300" href={ISSUE_URL} target="_blank" rel="noreferrer">Request your city →</a>
        </footer>
      </div>
    </div>
  )
}
