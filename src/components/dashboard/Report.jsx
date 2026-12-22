// Printable plan report for the nationwide view. Rendered in a portal over the app; the print CSS
// below hides everything else under @media print, so only this paper-style page prints.
// Every figure is an engine output or a value from src/data, cited by number.
import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { fmtMoney, fmtNum, fmtPct, fmtUSD, isNum, WEIGHT_LABELS } from './format.js'

/** states.json fields behind the need score, the shortage cap and people housed. */
const DRIVER_FIELDS = ['eliUnitShortage', 'affordableUnitsPer100Eli', 'homelessPIT', 'unshelteredPIT', 'severelyRentBurdenedPct', 'constructionCostIndex', 'avgRenterHouseholdSize', 'population']

// Paper colors are fixed (gray-*, never the theme-remapped zinc-*) so the report prints the same in either theme.
const PRINT_CSS = `
body.lepus-report-open { overflow: hidden; }
@media print {
  @page { size: letter; margin: 0.5in; }
  html:has(> body.lepus-report-open), body.lepus-report-open { overflow: visible !important; background: #fff !important; color-scheme: light; }
  body.lepus-report-open > :not(.lepus-report) { display: none !important; }
  .lepus-report { position: static !important; inset: auto !important; overflow: visible !important; background: #fff !important; }
  .lepus-report-bar { display: none !important; }
  .lepus-report-page { margin: 0 !important; max-width: none !important; padding: 0 !important; box-shadow: none !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .lepus-report table { break-inside: auto; }
  .lepus-report thead { display: table-header-group; }
  .lepus-report tr, .lepus-report li { break-inside: avoid; }
  .lepus-report h2 { break-after: avoid; }
  .lepus-report section { break-inside: auto; }
  .lepus-report a { color: inherit; text-decoration: none; }
}
`

const CAVEATS = [
  'Decision support, not a decision maker. Local knowledge, community input, fair housing obligations and legal constraints must shape any real allocation.',
  'State-level granularity. State averages hide large differences between cities, counties and neighborhoods.',
  'Data vintages differ across ACS, NLIHC and HUD Point-in-Time figures. Point-in-Time counts are a single-night snapshot and are widely understood to undercount homelessness.',
  'Per-unit costs are published national figures, adjusted by state only where a sourced cost index exists.',
  'Missing values stay missing: no number in this report is estimated. States with missing metrics are scored on the components that are available.',
  'Diminishing returns, the per-state cap and the new-construction floor are model and policy settings, not data.',
]

function Section({ title, children }) {
  return (
    <section className="mt-7">
      <h2 className="border-b border-gray-300 pb-1 text-xs font-semibold uppercase tracking-wider text-gray-600">{title}</h2>
      <div className="mt-3">{children}</div>
    </section>
  )
}

const Ref = ({ n }) => (n ? <sup className="ml-0.5 text-[9px] font-medium text-indigo-700">[{n}]</sup> : null)

/**
 * @param {object} props
 * @param {boolean} props.open
 * @param {() => void} props.onClose
 * @param {object|null} props.result allocateBudget result
 * @param {object|null} props.gain { extraUnits, extraPeopleHoused, pct } vs. the population split
 * @param {object} props.settings { budget, lensLabel, weights, excluded, enabled, spread, stateCap, newBuild }
 */
export default function Report({ open, onClose, result, gain, settings, states, interventions, sources, fieldSources, presets = [], scenarioUrl }) {
  const closeRef = useRef(null)
  const dialogRef = useRef(null)
  const onCloseRef = useRef(onClose)
  useEffect(() => { onCloseRef.current = onClose })

  // Runs once per opening (the parent recreates onClose every render, so it is read through a ref).
  useEffect(() => {
    if (!open) return undefined
    const prev = document.activeElement
    document.body.classList.add('lepus-report-open')
    closeRef.current?.focus()
    const onKey = (e) => {
      if (e.key === 'Escape') onCloseRef.current()
      if (e.key !== 'Tab' || !dialogRef.current) return
      // Focus trap: cycle through the report's own links and buttons.
      const items = [...dialogRef.current.querySelectorAll('a[href], button:not([disabled])')]
      if (!items.length) return
      const first = items[0]
      const last = items[items.length - 1]
      const inside = dialogRef.current.contains(document.activeElement)
      if (e.shiftKey && (document.activeElement === first || !inside)) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && (document.activeElement === last || !inside)) { e.preventDefault(); first.focus() }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.classList.remove('lepus-report-open')
      window.removeEventListener('keydown', onKey)
      prev?.focus?.()
    }
  }, [open])

  if (!open) return null

  const { budget, lensLabel, weights = {}, excluded = [], enabled = [], spread, stateCap, newBuild } = settings
  const ivById = Object.fromEntries(interventions.map((i) => [i.id, i]))

  // Numbered citations, in the order they are first referenced. A budget preset carries its own source.
  const preset = presets.find((p) => p.amount === budget)
  const presetId = preset?.source?.url ? `preset:${preset.label}` : null
  const cited = presetId ? { ...sources, [presetId]: preset.source } : sources
  const order = []
  const refOf = (id) => {
    if (!id || !cited[id]) return null
    if (!order.includes(id)) order.push(id)
    return order.indexOf(id) + 1
  }
  const presetRef = refOf(presetId)
  const fieldRefs = Object.fromEntries(DRIVER_FIELDS.map((f) => [f, refOf(fieldSources?.[f])]))
  const ivRefs = Object.fromEntries(interventions.map((i) => [i.id, (i.sourceIds ?? []).map(refOf).filter(Boolean)]))

  const wsum = Object.keys(WEIGHT_LABELS).reduce((a, k) => a + Math.max(weights[k] ?? 0, 0), 0) || 1
  const funded = Object.entries(result?.byState ?? {})
    .filter(([, b]) => b.dollars > 0)
    .sort((a, b) => a[1].rank - b[1].rank)
  const mix = Object.entries(result?.byIntervention ?? {})
    .filter(([, b]) => b.dollars > 0)
    .sort((a, b) => b[1].dollars - a[1].dollars)
  const spent = result?.totalSpent ?? 0
  const missingCount = Object.keys(result?.missingData ?? {}).length
  const date = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })

  const totals = [
    ['Budget', fmtMoney(budget), presetRef],
    ['Spent', fmtMoney(result?.totalSpent)],
    ['Units funded', fmtNum(result?.totalUnits)],
    ['People housed', fmtNum(result?.peopleHoused), fieldRefs.avgRenterHouseholdSize],
    ['ELI shortage closed', isNum(result?.shortageClosedPct) ? fmtPct(result.shortageClosedPct, result.shortageClosedPct < 1 ? 2 : 1) : 'no data', fieldRefs.eliUnitShortage],
    ['Avg cost per unit', fmtMoney(result?.avgCostPerUnit)],
  ]

  return createPortal(
    <div ref={dialogRef} className="lepus-report fixed inset-0 z-[200] overflow-auto bg-gray-700/80 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="report-title">
      <style>{PRINT_CSS}</style>
      <div className="lepus-report-bar sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 border-b border-gray-300 bg-white/95 px-4 py-3 backdrop-blur sm:px-6">
        <span className="text-sm font-medium text-gray-700">Report preview. Print it, or choose &ldquo;Save as PDF&rdquo; in the print dialog.</span>
        <div className="flex gap-2">
          <button type="button" onClick={() => window.print()} className="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-500">Print / save PDF</button>
          <button ref={closeRef} type="button" onClick={onClose} className="rounded-lg px-3 py-1.5 text-sm font-medium text-gray-700 ring-1 ring-inset ring-gray-300 hover:bg-gray-100">Close</button>
        </div>
      </div>

      <article className="lepus-report-page mx-auto my-6 max-w-[8.5in] bg-white px-6 py-8 text-[13px] leading-relaxed text-gray-900 shadow-2xl sm:px-10">
        <header className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-gray-900 pb-4">
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider text-indigo-700">Lepus Solutions Â· Plan report</div>
            <h1 id="report-title" className="mt-1 text-2xl font-semibold tracking-tight">Affordable housing allocation: {fmtMoney(budget)} nationwide</h1>
            <p className="mt-1 text-gray-600">Viewed as <b>{lensLabel}</b>. Generated {date}.</p>
          </div>
          <p className="text-right text-[11px] text-gray-600">Powered by <span className="font-semibold text-indigo-700">Lepus Analytics</span></p>
        </header>

        <Section title="Headline results">
          <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3">
            {totals.map(([label, value, ref]) => (
              <div key={label}>
                <dt className="text-[11px] text-gray-600">{label}</dt>
                <dd className="tabular text-lg font-semibold">{value}<Ref n={ref} /></dd>
              </div>
            ))}
          </dl>
          {gain && (
            <p className="mt-4 rounded-md bg-gray-100 px-3 py-2">
              Compared with splitting the same budget by state population, this plan funds{' '}
              <b>{gain.extraUnits >= 0 ? `${fmtNum(gain.extraUnits)} more` : `${fmtNum(-gain.extraUnits)} fewer`} units</b>
              {isNum(gain.extraPeopleHoused) && <> and houses <b>{gain.extraPeopleHoused >= 0 ? `${fmtNum(gain.extraPeopleHoused)} more` : `${fmtNum(-gain.extraPeopleHoused)} fewer`} people</b></>}
              {isNum(gain.pct) && <> ({gain.pct >= 0 ? '+' : ''}{fmtPct(gain.pct)})</>}.
            </p>
          )}
        </Section>

        <Section title="Scenario settings">
          <table className="w-full text-left">
            <tbody className="divide-y divide-gray-200">
              <tr><th scope="row" className="w-32 py-1.5 pr-4 align-top sm:w-56 font-medium text-gray-600">Budget</th><td className="tabular py-1.5">{fmtUSD(budget)}{preset && <> ({preset.label})<Ref n={presetRef} /></>}</td></tr>
              <tr>
                <th scope="row" className="py-1.5 pr-4 align-top font-medium text-gray-600">Stakeholder lens</th>
                <td className="py-1.5">
                  {lensLabel}:{' '}
                  {Object.entries(WEIGHT_LABELS).map(([k, label], i) => (
                    <span key={k}>{i > 0 && ', '}{label} {Math.round((Math.max(weights[k] ?? 0, 0) / wsum) * 100)}%</span>
                  ))}
                </td>
              </tr>
              <tr><th scope="row" className="py-1.5 pr-4 align-top font-medium text-gray-600">Building approaches</th><td className="py-1.5">{enabled.map((id) => ivById[id]?.name ?? id).join('; ') || 'none'}</td></tr>
              <tr><th scope="row" className="py-1.5 pr-4 align-top font-medium text-gray-600">Maximum share per state</th><td className="tabular py-1.5">{stateCap}% (policy setting)</td></tr>
              <tr><th scope="row" className="py-1.5 pr-4 align-top font-medium text-gray-600">New-construction floor</th><td className="tabular py-1.5">{enabled.includes('new-construction') ? `${newBuild}% (policy setting)` : 'n/a (new construction off)'}</td></tr>
              <tr><th scope="row" className="py-1.5 pr-4 align-top font-medium text-gray-600">Diminishing returns</th><td className="tabular py-1.5">{spread} (model assumption)</td></tr>
              <tr><th scope="row" className="py-1.5 pr-4 align-top font-medium text-gray-600">Rejected states</th><td className="py-1.5">{excluded.length ? excluded.map((f) => states[f]?.name ?? f).join(', ') : 'none'}</td></tr>
            </tbody>
          </table>
        </Section>

        <Section title={`Allocation by state (${funded.length} funded)`}>
          {funded.length ? (
            <table className="tabular w-full text-right text-[12px]">
              <thead className="border-b border-gray-400 text-[11px] text-gray-600">
                <tr>
                  <th scope="col" className="py-1 pr-2 font-medium">Rank</th>
                  <th scope="col" className="py-1 pr-2 text-left font-medium">State</th>
                  <th scope="col" className="py-1 pr-2 font-medium">Need score{[...new Set(['eliUnitShortage', 'homelessPIT', 'severelyRentBurdenedPct', 'constructionCostIndex'].map((f) => fieldRefs[f]).filter(Boolean))].map((n) => <Ref key={n} n={n} />)}</th>
                  <th scope="col" className="py-1 pr-2 font-medium">Dollars</th>
                  <th scope="col" className="py-1 pr-2 font-medium">Share</th>
                  <th scope="col" className="py-1 pr-2 font-medium">Units</th>
                  <th scope="col" className="py-1 font-medium">People housed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {funded.map(([f, b]) => (
                  <tr key={f}>
                    <td className="py-1 pr-2 text-gray-600">{b.rank}</td>
                    <td className="py-1 pr-2 text-left">{states[f]?.name ?? f}</td>
                    <td className="py-1 pr-2">{isNum(b.needScore) ? Math.round(b.needScore * 100) : 'no data'}</td>
                    <td className="py-1 pr-2">{fmtMoney(b.dollars)}</td>
                    <td className="py-1 pr-2">{spent ? fmtPct((b.dollars / spent) * 100) : 'n/a'}</td>
                    <td className="py-1 pr-2">{fmtNum(b.units)}</td>
                    <td className="py-1">{fmtNum(b.peopleHoused)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <p className="text-gray-600">Nothing was allocated in this scenario.</p>}
          <p className="mt-2 text-[11px] text-gray-600">Need score is 0 to 100, blended from the lens weights above across states. People housed = units &times; average renter household size.</p>
        </Section>

        <Section title="Mix by building approach">
          {mix.length ? (
            <table className="tabular w-full text-right text-[12px]">
              <thead className="border-b border-gray-400 text-[11px] text-gray-600">
                <tr>
                  <th scope="col" className="py-1 pr-2 text-left font-medium">Approach</th>
                  <th scope="col" className="py-1 pr-2 font-medium">National cost / unit</th>
                  <th scope="col" className="py-1 pr-2 font-medium">Dollars</th>
                  <th scope="col" className="py-1 pr-2 font-medium">Share</th>
                  <th scope="col" className="py-1 font-medium">Units</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {mix.map(([id, b]) => (
                  <tr key={id}>
                    <td className="py-1 pr-2 text-left">{ivById[id]?.name ?? id}{ivRefs[id]?.map((n) => <Ref key={n} n={n} />)}</td>
                    <td className="py-1 pr-2">{fmtUSD(ivById[id]?.costPerUnit)}</td>
                    <td className="py-1 pr-2">{fmtMoney(b.dollars)}</td>
                    <td className="py-1 pr-2">{spent ? fmtPct((b.dollars / spent) * 100) : 'n/a'}</td>
                    <td className="py-1">{fmtNum(b.units)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <p className="text-gray-600">No approach was funded.</p>}
        </Section>

        {result?.explanation?.length > 0 && (
          <Section title="Why the optimizer chose this">
            <ul className="list-disc space-y-1 pl-5">
              {result.explanation.map((e, i) => <li key={i}>{e}</li>)}
            </ul>
          </Section>
        )}

        <Section title="Data caveats">
          <ul className="list-disc space-y-1 pl-5">
            {CAVEATS.map((c) => <li key={c}>{c}</li>)}
            {missingCount > 0 && <li>{missingCount} state{missingCount === 1 ? ' has' : 's have'} at least one missing metric in this scenario&rsquo;s data.</li>}
          </ul>
        </Section>

        <Section title="Sources">
          <ol className="space-y-1.5 text-[12px]">
            {order.map((id, i) => {
              const s = cited[id]
              return (
                <li key={id} className="flex gap-2">
                  <span className="tabular w-6 flex-none text-gray-600">[{i + 1}]</span>
                  <span>
                    {s.title}{s.publisher ? `. ${s.publisher}` : ''}{s.year ? `, ${s.year}` : ''}{s.accessed ? ` (accessed ${s.accessed})` : ''}.{' '}
                    <a href={s.url} className="break-all text-indigo-700 underline">{s.url}</a>
                  </span>
                </li>
              )
            })}
          </ol>
        </Section>

        {scenarioUrl && (
          <Section title="Scenario link">
            <p className="text-[12px]">Open this exact scenario, with every setting restored: <a href={scenarioUrl} className="break-all text-indigo-700 underline">{scenarioUrl}</a></p>
          </Section>
        )}

        <footer className="mt-8 flex items-center justify-between border-t border-gray-300 pt-3 text-[11px] text-gray-600">
          <span>Lepus Solutions: open-source decision support for affordable housing budgets.</span>
          <span>Powered by <span className="font-semibold text-indigo-700">Lepus Analytics</span></span>
        </footer>
      </article>
    </div>,
    document.body,
  )
}
