import { lazy, Suspense, useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react'
import statesData from './data/states.json'
import interventionsData from './data/interventions.json'
import budgetPresets from './data/budgetPresets.json'
import * as engine from './engine/allocate.js'
import { SCENARIO_LIMITS, readScenarioHash, writeScenarioHash } from './engine/scenario.js'
import { Button, Logo, PoweredBy, PlaceholderBanner, Skeleton, ThemeToggle } from './components/ui.jsx'
import { BudgetControl, Hero, LensPicker, RangeField } from './components/dashboard/Controls.jsx'
import { GoalSolver } from './components/dashboard/GoalSolver.jsx'
import { Approvals, RankTable } from './components/dashboard/Tables.jsx'
import { MapPanel, StateDetail } from './components/dashboard/MapPanel.jsx'
import { Robustness } from './components/dashboard/Robustness.jsx'
import { StateCompare } from './components/dashboard/StateCompare.jsx'
import { HowToBuild } from './components/dashboard/HowToBuild.jsx'
import { LensCompare, exportPlan } from './components/dashboard/Extras.jsx'
import { fmtMoney, fmtNum } from './components/dashboard/format.js'
import { useTourSeen } from './components/dashboard/tourSeen.js'
import { useResultDelta } from './components/dashboard/useDelta.js'
import { SectionNav } from './components/dashboard/SectionNav.jsx'
import { SectionHeading } from './components/dashboard/SectionHeading.jsx'
import { Scenarios } from './components/dashboard/Scenarios.jsx'
import { useHistory } from './components/dashboard/useHistory.js'
import { HowItWorks, ImpactStrip } from './components/dashboard/Impact.jsx'
import CommandPalette, { PaletteButton } from './components/CommandPalette.jsx'
import { HeaderActions } from './components/HeaderActions.jsx'

// Code-split: panels that are off the first screen, opened on demand, or only useful with AI
// load as separate chunks so the first paint ships less JavaScript.
const CityView = lazy(() => import('./components/city/CityView.jsx'))
// The city view loads after App's first hash write, which drops the city (c*) keys; keep the
// page's original hash so a shared city link still restores its scenario.
const INITIAL_HASH = typeof window !== 'undefined' ? window.location.hash : ''
const SourcesModal = lazy(() => import('./components/dashboard/SourcesModal.jsx'))
const Tour = lazy(() => import('./components/dashboard/Tour.jsx').then((m) => ({ default: m.Tour })))
const Report = lazy(() => import('./components/dashboard/Report.jsx'))
const Assistant = lazy(() => import('./ai/Assistant.jsx'))
const planAI = (name) => lazy(() => import('./ai/PlanAI.jsx').then((m) => ({ default: m[name] })))
const AIGoalToPlan = planAI('AIGoalToPlan')
const AIPlanBrief = planAI('AIPlanBrief')
const AIStateInsight = planAI('AIStateInsight')
const AILensInsight = planAI('AILensInsight')

const REPO = 'https://github.com/AHasenbein/lepus-solutions'
const SECTIONS = [
  { id: 'plan', label: 'Budget & lens' },
  { id: 'map', label: 'Map' },
  { id: 'build', label: 'How to build' },
  { id: 'compare', label: 'Stress-test' },
  { id: 'ai', label: 'AI analyst' },
  { id: 'rankings', label: 'Rankings' },
  { id: 'method', label: 'How it works' },
]
const { LENSES, allocateBudget } = engine
// Optional engine exports, looked up by string so the stub engine still builds.
const opt = (name) => (typeof engine[name] === 'function' ? engine[name] : null)

const STATES = statesData.states
const INTERVENTIONS = interventionsData.interventions
const SOURCES = { ...(statesData.sources ?? {}), ...(interventionsData.sources ?? {}) }
const FIELD_SOURCES = statesData.fieldSources ?? {}
const ALL_IV = INTERVENTIONS.map((i) => i.id)
const LENS_KEYS = Object.keys(LENSES)
const KNOWN_IDS = { lensKeys: LENS_KEYS, interventionIds: ALL_IV, fips: Object.keys(STATES) }
const NEW_BUILD_ID = 'new-construction'
const DEFAULT_BUDGET = budgetPresets.find((p) => p.amount === 1250000000)?.amount ?? 1e9
const DEFAULT_SCENARIO = {
  budget: DEFAULT_BUDGET, lens: LENS_KEYS[0], weights: null, excluded: [], enabled: ALL_IV,
  spread: SCENARIO_LIMITS.spread.default, newBuild: SCENARIO_LIMITS.newBuild.default, stateCap: SCENARIO_LIMITS.stateCap.default,
}

function safeAllocate(params) {
  try {
    return allocateBudget(params)
  } catch (err) {
    console.warn('allocateBudget failed', err)
    return null
  }
}

function computeGain(result, params) {
  const naive = opt('naiveBaseline')
  if (!naive || !result) return null
  try {
    const base = naive(params)
    const eg = opt('efficiencyGain')
    if (eg) return eg(result, base)
    if (!base?.totalUnits) return null
    const extraUnits = result.totalUnits - base.totalUnits
    return { extraUnits, extraPeopleHoused: result.peopleHoused - base.peopleHoused, pct: (extraUnits / base.totalUnits) * 100 }
  } catch {
    return null
  }
}

export default function App() {
  const [initial] = useState(() => readScenarioHash(window.location.hash, KNOWN_IDS))
  const [budget, setBudget] = useState(initial.budget ?? DEFAULT_BUDGET)
  const [lensKey, setLensKey] = useState(initial.lens ?? LENS_KEYS[0])
  const [customWeights, setCustomWeights] = useState(initial.weights)
  const [excluded, setExcluded] = useState(initial.excluded ?? [])
  const [enabled, setEnabled] = useState(initial.enabled?.length ? initial.enabled : ALL_IV)
  const [approved, setApproved] = useState([])
  const [selected, setSelected] = useState(null)
  const [pinned, setPinned] = useState([]) // up to 3 states in the side-by-side comparison
  const togglePin = (f) => setPinned((p) => (p.includes(f) ? p.filter((x) => x !== f) : p.length < 3 ? [...p, f] : p))
  const [metric, setMetric] = useState('dollars')
  const [showSources, setShowSources] = useState(false)
  const [copied, setCopied] = useState(false)
  const [view, setView] = useState(() => (new URLSearchParams(window.location.hash.slice(1)).get('view') === 'city' ? 'city' : 'states')) // 'states' | 'city'
  // Diminishing-returns exponent. A tunable model assumption (not data): higher means each
  // state's next unit is worth less sooner, standing in for local absorption capacity.
  const [spread, setSpread] = useState(initial.spread ?? SCENARIO_LIMITS.spread.default)
  const dSpread = useDeferredValue(spread)
  // Policy floor (percent of budget) for new construction, which adds supply; cheaper rehab/conversion otherwise win every dollar.
  const [newBuild, setNewBuild] = useState(initial.newBuild ?? SCENARIO_LIMITS.newBuild.default)
  const dNewBuild = useDeferredValue(newBuild)
  // Policy cap (percent of budget) on what any one state can receive.
  const [stateCap, setStateCap] = useState(initial.stateCap ?? SCENARIO_LIMITS.stateCap.default)
  const dStateCap = useDeferredValue(stateCap)

  const weights = customWeights ?? LENSES[lensKey].weights
  const dBudget = useDeferredValue(budget)
  const dWeights = useDeferredValue(weights)

  // Every scenario setting as one snapshot, for undo/redo and saved scenarios.
  const scenario = useMemo(() => ({ budget, lens: lensKey, weights: customWeights, excluded, enabled, spread, newBuild, stateCap }), [budget, lensKey, customWeights, excluded, enabled, spread, newBuild, stateCap])
  const applyScenario = useCallback((s) => {
    setBudget(s.budget); setLensKey(s.lens); setCustomWeights(s.weights ?? null); setExcluded(s.excluded)
    setEnabled(s.enabled); setSpread(s.spread); setNewBuild(s.newBuild); setStateCap(s.stateCap)
  }, [])
  const history = useHistory(scenario, applyScenario, { enabled: view === 'states' })

  const params = useMemo(
    () => ({ budget: dBudget, states: STATES, interventions: INTERVENTIONS, weights: dWeights, enabledInterventions: enabled, excludedFips: excluded, alpha: dSpread, maxSharePerState: dStateCap / 100, minSharePerIntervention: { [NEW_BUILD_ID]: dNewBuild / 100 } }),
    [dBudget, dWeights, enabled, excluded, dSpread, dNewBuild, dStateCap],
  )
  const result = useMemo(() => safeAllocate(params), [params])
  const gain = useMemo(() => computeGain(result, params), [result, params])
  const delta = useResultDelta(result)
  const [tourOpen, setTourOpen] = useState(false)
  const [tourSeen, markTourSeen] = useTourSeen()
  const byLens = useMemo(
    () => Object.fromEntries(LENS_KEYS.map((k) => [k, { label: LENSES[k].label, result: safeAllocate({ ...params, weights: LENSES[k].weights }) }])),
    [params],
  )

  // Keep the URL hash in sync so any scenario can be shared.
  useEffect(() => {
    window.history.replaceState(null, '', writeScenarioHash({ budget, lens: lensKey, weights: customWeights, excluded, enabled, spread, newBuild, stateCap }, KNOWN_IDS))
  }, [budget, lensKey, customWeights, excluded, enabled, spread, newBuild, stateCap])

  // Pasting a scenario link into an open tab only changes the hash, which does not load the page
  // again. Reload so the link is restored in full. Our own replaceState calls never fire this event.
  useEffect(() => {
    const reload = () => window.location.reload()
    window.addEventListener('hashchange', reload)
    return () => window.removeEventListener('hashchange', reload)
  }, [])

  const approvalRows = Object.entries(result?.byState ?? {})
    .filter(([, b]) => b.dollars > 0)
    .sort((a, b) => a[1].rank - b[1].rank) // engine rank already breaks dollar ties by need
    .slice(0, 8)
    .map(([fips, b]) => ({ fips, ...b }))

  const reject = (f) => {
    setExcluded((x) => (x.includes(f) ? x : [...x, f]))
    setApproved((a) => a.filter((y) => y !== f))
  }
  const restore = (f) => setExcluded((x) => x.filter((y) => y !== f))
  const toggleIv = (id) => setEnabled((e) => (e.includes(id) ? (e.length > 1 ? e.filter((x) => x !== id) : e) : [...e, id]))
  const pickLens = (k) => { setLensKey(k); setCustomWeights(null) }

  const share = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      window.prompt('Copy this scenario link', window.location.href)
    }
  }
  const doExport = () => exportPlan({
    result, states: STATES, interventions: INTERVENTIONS, sources: SOURCES, fieldSources: FIELD_SOURCES, scenarioUrl: window.location.href,
    params: {
      budget, lens: customWeights ? 'custom' : lensKey, weights, excludedFips: excluded, enabledInterventions: enabled,
      alpha: spread, maxSharePerState: stateCap / 100, minSharePerIntervention: { [NEW_BUILD_ID]: newBuild / 100 },
    },
  })
  const lensLabel = customWeights ? 'Custom weights' : LENSES[lensKey].label
  // Compact snapshot of the current plan for the AI features: only engine output and sourced data.
  const aiContext = useMemo(() => {
    const name = (f) => STATES[f]?.name ?? f
    const ivName = Object.fromEntries(INTERVENTIONS.map((i) => [i.id, i.name]))
    return {
      budget, lens: lensLabel, weights,
      totals: result && { totalSpent: result.totalSpent, totalUnits: result.totalUnits, peopleHoused: result.peopleHoused, avgCostPerUnit: result.avgCostPerUnit, shortageClosedPct: result.shortageClosedPct },
      topStates: Object.entries(result?.byState ?? {}).filter(([, b]) => b.dollars > 0).sort((a, b) => b[1].dollars - a[1].dollars).slice(0, 10)
        .map(([f, b]) => ({ name: name(f), abbr: STATES[f]?.abbr, dollars: Math.round(b.dollars), units: Math.round(b.units), peopleHoused: Math.round(b.peopleHoused), needScore: Number(b.needScore?.toFixed(3)), rank: b.rank })),
      byIntervention: Object.entries(result?.byIntervention ?? {}).map(([id, v]) => ({ name: ivName[id] ?? id, dollars: Math.round(v.dollars), units: Math.round(v.units) })),
      excludedStates: excluded.map(name),
      explanation: result?.explanation ?? [],
      selectedState: selected && STATES[selected] ? { name: name(selected), data: STATES[selected], allocation: result?.byState?.[selected] ?? null } : null,
      lensComparison: Object.values(byLens).map((l) => ({ label: l.label, totalUnits: Math.round(l.result?.totalUnits ?? 0), peopleHoused: Math.round(l.result?.peopleHoused ?? 0) })),
    }
  }, [budget, lensLabel, weights, result, excluded, selected, byLens])
  const applyGoal = ({ lensKey: k, weights: w, budget: b }) => {
    if (w) setCustomWeights(w)
    else if (k && LENSES[k]) pickLens(k)
    if (Number.isFinite(b) && b > 0) setBudget(b)
  }

  const tourCtx = {
    result, states: STATES, presets: budgetPresets, lenses: LENSES, excluded, sources: SOURCES, fieldSources: FIELD_SOURCES, interventions: INTERVENTIONS,
    act: { setBudget, pickLens, reject, select: setSelected, setView, setMetric },
  }

  // Command palette (Ctrl/Cmd+K) and printable report.
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [reportOpen, setReportOpen] = useState(false)
  const goTo = (id) => {
    if (view !== 'states') setView('states')
    setTimeout(() => {
      const el = document.getElementById(id)
      el?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, view !== 'states' ? 80 : 0)
  }
  const paletteActions = [
    ...SECTIONS.map((s) => ({ id: `go-${s.id}`, group: 'Go to', label: s.label, run: () => goTo(s.id) })),
    ...Object.values(STATES).sort((a, b) => a.name.localeCompare(b.name)).map((s) => ({
      id: `state-${s.fips}`, group: 'States', label: s.name, keywords: s.abbr,
      hint: result?.byState?.[s.fips]?.dollars > 0 ? fmtMoney(result.byState[s.fips].dollars) : excluded.includes(s.fips) ? 'rejected' : undefined,
      run: () => { setSelected(s.fips); goTo('map') },
    })),
    ...LENS_KEYS.map((k) => ({ id: `lens-${k}`, group: 'View as', label: `View as ${LENSES[k].label}`, keywords: 'lens stakeholder weights', hint: !customWeights && lensKey === k ? 'current' : undefined, run: () => { pickLens(k); if (view !== 'states') setView('states') } })),
    ...budgetPresets.map((p) => ({ id: `budget-${p.label}`, group: 'Budget presets', label: `Budget: ${p.label}`, keywords: 'preset amount', hint: fmtMoney(p.amount), run: () => { setBudget(p.amount); if (view !== 'states') setView('states') } })),
    ...INTERVENTIONS.map((iv) => {
      const on = enabled.includes(iv.id)
      return { id: `iv-${iv.id}`, group: 'Building approaches', label: `${on ? 'Turn off' : 'Turn on'}: ${iv.short || iv.name}`, keywords: `${iv.name} intervention approach toggle`, hint: on && enabled.length === 1 ? 'last one on' : undefined, run: () => toggleIv(iv.id) }
    }),
    { id: 'view-states', group: 'Actions', label: 'Switch to Nationwide (states)', keywords: 'geography view', run: () => setView('states') },
    { id: 'view-city', group: 'Actions', label: 'Switch to City / County', keywords: 'geography view tract', run: () => setView('city') },
    { id: 'report', group: 'Actions', label: 'Print / save PDF report', keywords: 'export print pdf report', run: () => { setView('states'); setReportOpen(true) } },
    { id: 'export', group: 'Actions', label: 'Export plan (CSV + JSON)', keywords: 'download csv json', run: doExport },
    { id: 'share', group: 'Actions', label: 'Copy scenario link', keywords: 'share url clipboard', run: share },
    { id: 'sources', group: 'Actions', label: 'Open sources & methodology', keywords: 'citations data', run: () => setShowSources(true) },
    { id: 'tour', group: 'Actions', label: 'Start the 60-second tour', keywords: 'help guide walkthrough', run: () => { setView('states'); setTourOpen(true) } },
  ]

  return (
    <div className="flex min-h-screen flex-col bg-zinc-950 text-zinc-200">
      <PlaceholderBanner show={statesData.meta?.placeholder || interventionsData.meta?.placeholder} />
      <header className="relative z-50 sm:sticky sm:top-0 border-b border-zinc-800 bg-zinc-950/70 backdrop-blur-md">
        <nav className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-3 sm:px-6">
          <div>
            <Logo />
            <PoweredBy className="mt-0.5 pl-8" />
          </div>
          <div data-tour="geo-toggle" role="tablist" aria-label="Geography" className="order-last inline-flex w-full rounded-lg bg-zinc-900 p-1 ring-1 ring-inset ring-zinc-800 sm:order-none sm:w-auto">
            {[['states', 'Nationwide (states)'], ['city', 'City / County']].map(([k, label]) => (
              <button key={k} type="button" role="tab" aria-selected={view === k} onClick={() => setView(k)} className={`flex-1 whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium transition-colors sm:flex-none ${view === k ? 'bg-indigo-500 text-white' : 'text-zinc-400 hover:text-zinc-100'}`}>
                {label}
              </button>
            ))}
          </div>
          <HeaderActions always={<><PaletteButton onClick={() => setPaletteOpen(true)} className="[&>kbd]:hidden sm:[&>kbd]:inline" /><ThemeToggle /></>}>
            <Button variant="ghost" onClick={() => setShowSources(true)}>Sources<span className="xl:hidden 2xl:inline">&nbsp;& methodology</span></Button>
            <Button variant="secondary" onClick={share}>{copied ? 'Link copied' : 'Share scenario'}</Button>
            <Button variant="secondary" onClick={doExport} disabled={!result}>Export plan</Button>
            {view === 'states' && <Button variant="secondary" onClick={() => setReportOpen(true)} disabled={!result} title="Printable report with sources">Print report</Button>}
            <a href={REPO} target="_blank" rel="noreferrer" className="rounded-lg bg-zinc-50 px-3.5 py-2 text-sm font-medium text-zinc-950 transition hover:bg-zinc-200"><span className="xl:hidden 2xl:inline">Contribute on </span>GitHub</a>
          </HeaderActions>
        </nav>
      </header>

      {view === 'city' ? (
        <main className="w-full flex-grow">
          <Suspense fallback={<div className="mx-auto max-w-7xl space-y-4 px-4 py-8 sm:px-6"><Skeleton lines={2} label="Loading city view" /><Skeleton className="h-[28rem]" lines={6} label="Loading city map" /></div>}>
            <CityView interventions={INTERVENTIONS} initialHash={INITIAL_HASH} />
          </Suspense>
        </main>
      ) : (
      <main className="mx-auto w-full max-w-7xl flex-grow space-y-6 px-4 py-8 sm:px-6">
        <Hero result={result} gain={gain} lensLabel={lensLabel} delta={delta} onTour={() => setTourOpen(true)} tourSeen={tourSeen} />

        <Scenarios
          scenario={scenario}
          onApply={applyScenario}
          defaults={DEFAULT_SCENARIO}
          known={KNOWN_IDS}
          history={history}
          states={STATES}
          interventions={INTERVENTIONS}
          lenses={LENSES}
          newBuildId={NEW_BUILD_ID}
          currentResult={result}
        />
        <section id="plan" aria-labelledby="plan-title" className="scroll-mt-24 space-y-4">
        <SectionHeading id="plan-title" step="1" title="Set the budget and priorities">Choose how much to spend and whose priorities to weigh. Every change re-runs the optimizer instantly.</SectionHeading>
        <div className="grid gap-6 lg:grid-cols-2">
          <BudgetControl budget={budget} onChange={setBudget} presets={budgetPresets} />
          <LensPicker lenses={LENSES} lensKey={lensKey} onLens={pickLens} weights={weights} onWeights={setCustomWeights} custom={!!customWeights} />
        </div>
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 px-5 py-4 lg:col-span-2">
            <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-sm font-semibold text-zinc-100">Policy levers</h3>
              <p className="text-xs text-zinc-400">Model assumptions and policy choices, not data.</p>
            </div>
            <div className="grid gap-x-8 gap-y-5 md:grid-cols-2">
              <RangeField
                id="spread"
                label="Diminishing returns (absorption capacity)"
                value={spread}
                min={SCENARIO_LIMITS.spread.min}
                max={SCENARIO_LIMITS.spread.max}
                step={10}
                onChange={setSpread}
                hint="Higher values spread money across more states as each state's capacity to build fills; 0 puts money purely where need per dollar is highest."
              />
              <RangeField
                id="state-cap"
                label="Maximum share for any one state"
                value={stateCap}
                min={SCENARIO_LIMITS.stateCap.min}
                max={SCENARIO_LIMITS.stateCap.max}
                step={5}
                onChange={setStateCap}
                format={(v) => `${v}%`}
                hint="Lower values spread the budget across more states; 100% removes the cap."
              />
              {enabled.includes(NEW_BUILD_ID) && (
                <RangeField
                  id="new-build-floor"
                  label="Minimum share for new construction (new supply)"
                  value={newBuild}
                  min={SCENARIO_LIMITS.newBuild.min}
                  max={SCENARIO_LIMITS.newBuild.max}
                  step={5}
                  onChange={setNewBuild}
                  format={(v) => `${v}%`}
                  hint="Rehab and conversion cost less per unit, so with no floor the optimizer funds no new construction, even though only new construction adds homes to the supply."
                />
              )}
            </div>
          </div>
          <GoalSolver params={params} budget={budget} onApplyBudget={setBudget} />
        </div>
        </section>

        <section id="map" aria-labelledby="map-title" className="scroll-mt-24 space-y-4">
        <SectionHeading id="map-title" step="2" title="See where the money goes">Click any state for its numbers, why the optimizer scored it that way, and the source behind each figure.</SectionHeading>
        <div className="grid items-start gap-6 lg:grid-cols-3">
          <div className="lg:sticky lg:top-24 lg:col-span-2">
            <MapPanel states={STATES} result={result} metric={metric} onMetric={setMetric} selected={selected} onSelect={setSelected} />
          </div>
          <StateDetail
            fips={selected}
            states={STATES}
            result={result}
            interventions={INTERVENTIONS}
            sources={SOURCES}
            fieldSources={FIELD_SOURCES}
            excluded={excluded}
            onExclude={reject}
            onRestore={restore}
            onClose={() => setSelected(null)}
            weights={weights}
            onSelect={setSelected}
            pinned={pinned}
            onTogglePin={togglePin}
          />
        </div>
        {selected && <Suspense fallback={null}><AIStateInsight context={aiContext} /></Suspense>}
        <ImpactStrip result={result} states={STATES} sources={SOURCES} fieldSources={FIELD_SOURCES} presets={budgetPresets} budget={budget} />
        </section>

        <section id="build" aria-labelledby="build-title" className="scroll-mt-24 space-y-4">
        <SectionHeading id="build-title" step="3" title="Decide how to build, then approve">Turn building approaches on or off and review the top recommendations. Rejecting a state reallocates its money live.</SectionHeading>
        <div className="grid items-start gap-6 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <HowToBuild interventions={INTERVENTIONS} enabled={enabled} onToggle={toggleIv} result={result} sources={SOURCES} />
          </div>
          <div className="lg:sticky lg:top-24">
            <Approvals
              rows={approvalRows}
              states={STATES}
              approved={approved}
              onApprove={(f) => setApproved((a) => [...a, f])}
              onReject={reject}
              rejected={excluded}
              onRestore={restore}
              onSelect={setSelected}
            />
          </div>
        </div>
        </section>

        <section id="compare" aria-labelledby="compare-title" className="scroll-mt-24 space-y-4">
        <SectionHeading id="compare-title" step="4" title="Stress-test the plan">See how stakeholders disagree, compare pinned states side by side, and check whether the plan holds up when assumptions move.</SectionHeading>
        <LensCompare byLens={byLens} states={STATES} activeKey={customWeights ? null : lensKey} />
        <Suspense fallback={null}><AILensInsight context={aiContext} /></Suspense>
        <StateCompare pinned={pinned} states={STATES} result={result} onRemove={togglePin} onClear={() => setPinned([])} onSelect={setSelected} />
        <Robustness params={params} result={result} lenses={LENSES} states={STATES} />
        </section>

        <section id="ai" aria-labelledby="ai-title" className="scroll-mt-24 space-y-4">
        <SectionHeading id="ai-title" title="Ask the AI analyst">Optional. Turn a policy goal into settings, or get a plain-language brief built only from the figures on this page. You review everything before it is applied.</SectionHeading>
        <div className="grid gap-6 lg:grid-cols-2">
          <Suspense fallback={<><Skeleton label="Loading AI goal tool" /><Skeleton label="Loading AI plan brief" /></>}>
            <AIGoalToPlan lenses={LENSES} onApply={applyGoal} />
            <AIPlanBrief context={aiContext} />
          </Suspense>
        </div>
        </section>

        <section id="rankings" aria-label="Full state ranking" className="scroll-mt-24 space-y-4 pt-4">
        <RankTable result={result} states={STATES} excluded={excluded} selected={selected} onSelect={setSelected} />
        </section>

        <div id="method" className="scroll-mt-24 pt-4">
          <HowItWorks sources={SOURCES} />
        </div>

        <SectionNav sections={SECTIONS} />

        {/* Sticky live readout (phones): result stays visible while you drag sliders. */}
        <div aria-hidden="true" className="pointer-events-none sticky bottom-3 z-10 lg:hidden">
          <div className="tabular flex items-center justify-between gap-3 rounded-full border border-zinc-700 bg-zinc-900/95 px-4 py-2 text-sm shadow-lg shadow-black/50 backdrop-blur">
            <span className="text-zinc-400">{fmtMoney(budget)}</span>
            <span className="font-semibold text-zinc-50">{fmtNum(result?.totalUnits)} units{delta?.totalUnits && <span key={delta.id} className={`delta-pop ml-1.5 text-xs ${delta.totalUnits.good ? 'text-emerald-300' : 'text-rose-300'}`}>{delta.totalUnits.text.replace(' units', '')}</span>}</span>
            <span className="text-emerald-300">{fmtNum(result?.peopleHoused)} people</span>
          </div>
        </div>
      </main>
      )}

      <footer className="mt-12 border-t border-zinc-900">
        <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-10 sm:px-6 md:flex-row md:items-center md:justify-between">
          <div>
            <Logo />
            <p className="mt-2 max-w-md text-sm text-zinc-400">Open-source decision support for where and how to build affordable housing with a fixed public budget.</p>
            <PoweredBy className="mt-2" />
          </div>
          <div className="flex gap-4 text-sm text-zinc-400">
            <button type="button" className="hover:text-zinc-200" onClick={() => setShowSources(true)}>Sources</button>
            <a href={REPO} target="_blank" rel="noreferrer" className="hover:text-zinc-200">GitHub</a>
          </div>
        </div>
      </footer>

      {/* Screen readers hear the same change the hero flashes. */}
      <div className="sr-only" aria-live="polite">{delta ? Object.values(delta).filter((d) => d?.text).map((d) => d.text).join(', ') : ''}</div>
      <Suspense fallback={null}><Assistant context={view === 'city' ? { view: 'City / County planner — open the AI panel inside the city view for tract-level detail' } : aiContext} view={view} /></Suspense>
      {tourOpen && <Suspense fallback={null}><Tour onClose={() => { setTourOpen(false); markTourSeen() }} ctx={tourCtx} /></Suspense>}
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} actions={paletteActions} />
      {reportOpen && (
        <Suspense fallback={null}>
          <Report
            open
            onClose={() => setReportOpen(false)}
            result={result}
            gain={gain}
            settings={{ budget, lensLabel, weights, excluded, enabled, spread, stateCap, newBuild }}
            states={STATES}
            interventions={INTERVENTIONS}
            sources={SOURCES}
            fieldSources={FIELD_SOURCES}
            presets={budgetPresets}
            scenarioUrl={window.location.href}
          />
        </Suspense>
      )}

      {showSources && (
        <Suspense fallback={null}>
          <SourcesModal
            open
            onClose={() => setShowSources(false)}
            sources={SOURCES}
            fieldSources={FIELD_SOURCES}
            interventions={INTERVENTIONS}
            presets={budgetPresets}
            explanation={result?.explanation}
          />
        </Suspense>
      )}
    </div>
  )
}
