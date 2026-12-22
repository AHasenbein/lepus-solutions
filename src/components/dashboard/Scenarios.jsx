import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { allocateBudget } from '../../engine/allocate.js'
import { STORAGE_KEY, diffResults, makeSaved, parseSaved, renameSaved, sameScenario, scenarioFromHash, scenarioParams, serializeSaved } from '../../engine/scenarioStore.js'
import { Badge, Button, Card } from '../ui.jsx'
import { fmtMoney, fmtNum, fmtPct } from './format.js'

const CURRENT = '__current__'
const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform ?? '')
const MOD = isMac ? '⌘' : 'Ctrl'

function readStore() {
  try { return parseSaved(localStorage.getItem(STORAGE_KEY)) } catch { return [] }
}
function writeStore(list) {
  try { localStorage.setItem(STORAGE_KEY, serializeSaved(list)); return true } catch { return false }
}

const UndoIcon = ({ flip = false }) => (
  <svg viewBox="0 0 20 20" className={`h-4 w-4 ${flip ? '-scale-x-100' : ''}`} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M7.5 5 4 8.5 7.5 12" />
    <path d="M4 8.5h8a4 4 0 0 1 0 8H9" />
  </svg>
)

/** Change cell: signed, colored by whether the move is good. `lowerIsBetter` flips the color. */
function Change({ delta, fmt, lowerIsBetter = false }) {
  if (delta == null) return <span className="text-zinc-400">n/a</span>
  if (Math.abs(delta) < 1e-9) return <span className="text-zinc-400">no change</span>
  const good = lowerIsBetter ? delta < 0 : delta > 0
  return <span className={good ? 'text-emerald-300' : 'text-rose-300'}>{delta > 0 ? '+' : '−'}{fmt(Math.abs(delta))}</span>
}

function describe(s, lenses) {
  const lens = s.weights ? 'Custom weights' : lenses[s.lens]?.label ?? s.lens
  const bits = [lens, fmtMoney(s.budget)]
  if (s.excluded.length) bits.push(`${s.excluded.length} rejected`)
  if (s.newBuild) bits.push(`${s.newBuild}% new build`)
  return bits.join(' · ')
}

/**
 * Scenario toolbar (undo/redo, save, reset) with an expandable panel of saved scenarios and a
 * side-by-side comparison. Saved scenarios live in this browser only (localStorage).
 */
export function Scenarios({ scenario, onApply, defaults, known, history, states, interventions, lenses, newBuildId, currentResult }) {
  const [saved, setSaved] = useState(readStore)
  const [open, setOpen] = useState(false)
  const [naming, setNaming] = useState(false)
  const [name, setName] = useState('')
  const [editing, setEditing] = useState(null) // { id, name }
  const [copied, setCopied] = useState(null)
  const [storeOk, setStoreOk] = useState(true)
  const [cmpA, setCmpA] = useState(null)
  const [cmpB, setCmpB] = useState(CURRENT)
  const nameRef = useRef(null)
  const panelId = useId()
  const ctx = useMemo(() => ({ states, interventions, lenses, newBuildId }), [states, interventions, lenses, newBuildId])

  // Every change is written straight to storage; a failed write shows a notice.
  const update = (fn) => {
    const next = fn(saved)
    setSaved(next)
    setStoreOk(writeStore(next))
  }
  useEffect(() => { if (naming) nameRef.current?.focus() }, [naming])

  const loaded = useMemo(() => Object.fromEntries(saved.map((s) => [s.id, scenarioFromHash(s.hash, known, defaults)])), [saved, known, defaults])
  const isDefault = sameScenario(scenario, defaults, known)

  const startSave = () => {
    setName(describe(scenario, lenses))
    setNaming(true)
    setOpen(true)
  }
  const commitSave = (e) => {
    e?.preventDefault()
    const rec = makeSaved({ name, scenario, known })
    update((l) => [rec, ...l])
    setNaming(false)
    if (cmpA == null) setCmpA(rec.id)
  }
  const remove = (id) => {
    update((l) => l.filter((s) => s.id !== id))
    if (cmpA === id) setCmpA(null)
    if (cmpB === id) setCmpB(CURRENT)
  }
  const copyLink = async (s) => {
    const url = `${window.location.href.split('#')[0]}${s.hash}`
    try {
      await navigator.clipboard.writeText(url)
      setCopied(s.id)
      setTimeout(() => setCopied((c) => (c === s.id ? null : c)), 2000)
    } catch {
      window.prompt('Copy this scenario link', url)
    }
  }

  // Comparison: re-run the engine for each side. "Current" reuses the live result.
  const aId = cmpA && (cmpA === CURRENT || loaded[cmpA]) ? cmpA : saved[0]?.id ?? null
  const bId = cmpB === CURRENT || loaded[cmpB] ? cmpB : CURRENT
  const sideScenario = (id) => (id === CURRENT ? scenario : loaded[id])
  const aScenario = aId ? sideScenario(aId) : null
  const bScenario = sideScenario(bId)
  const aKey = aScenario ? JSON.stringify(aScenario) : null
  const bKey = JSON.stringify(bScenario)
  const aRes = useMemo(() => {
    if (!aKey) return null
    if (aId === CURRENT) return currentResult
    try { return allocateBudget(scenarioParams(JSON.parse(aKey), ctx)) } catch { return null }
  }, [aKey, aId, currentResult, ctx])
  const bRes = useMemo(() => {
    if (bId === CURRENT) return currentResult
    try { return allocateBudget(scenarioParams(JSON.parse(bKey), ctx)) } catch { return null }
  }, [bKey, bId, currentResult, ctx])
  const diff = useMemo(() => (open && aRes && bRes ? diffResults(aRes, bRes) : null), [open, aRes, bRes])
  const label = (id) => (id === CURRENT ? 'Current settings' : saved.find((s) => s.id === id)?.name ?? '')
  const stateName = (f) => states[f]?.name ?? f

  const iconBtn = 'inline-flex h-8 w-8 items-center justify-center rounded-lg text-zinc-300 ring-1 ring-inset ring-zinc-700 bg-zinc-800 transition-colors hover:bg-zinc-700 hover:text-white disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-zinc-800'
  const select = 'w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-sm text-zinc-100 outline-none focus:border-indigo-500'
  const rows = diff && [
    { label: 'Units funded', k: 'totalUnits', fmt: fmtNum },
    { label: 'People housed', k: 'peopleHoused', fmt: fmtNum },
    { label: 'ELI shortage closed', k: 'shortageClosedPct', fmt: (n) => fmtPct(n, 2), dfmt: (n) => (n < 0.005 ? '<0.01 pts' : `${n.toFixed(2)} pts`) },
    { label: 'Avg cost per unit', k: 'avgCostPerUnit', fmt: fmtMoney, lower: true },
    { label: 'Dollars spent', k: 'totalSpent', fmt: fmtMoney },
  ]

  return (
    <Card data-tour="scenarios">
      <div className="flex flex-wrap items-center gap-2 px-4 py-3">
        <div className="mr-auto min-w-0">
          <h2 className="text-sm font-semibold text-zinc-100">Scenario</h2>
          <p className="truncate text-xs text-zinc-400">{describe(scenario, lenses)}</p>
        </div>
        <div className="flex items-center gap-1.5">
          <button type="button" className={iconBtn} onClick={history.undo} disabled={!history.canUndo} aria-label={`Undo (${MOD}+Z)`} title={`Undo (${MOD}+Z)`}><UndoIcon /></button>
          <button type="button" className={iconBtn} onClick={history.redo} disabled={!history.canRedo} aria-label={`Redo (${MOD}+Shift+Z)`} title={`Redo (${MOD}+Shift+Z)`}><UndoIcon flip /></button>
        </div>
        <Button variant="secondary" className="px-3 py-1.5 text-xs" onClick={startSave}>Save scenario</Button>
        <Button variant="ghost" className="px-3 py-1.5 text-xs" onClick={() => onApply(defaults)} disabled={isDefault} title="Reset every setting to its default">Reset</Button>
        <Button variant="ghost" className="px-3 py-1.5 text-xs" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls={panelId}>
          Saved &amp; compare{saved.length > 0 && <Badge tone="brand">{saved.length}</Badge>} <span aria-hidden="true">{open ? '▴' : '▾'}</span>
        </Button>
      </div>

      {open && (
        <div id={panelId} className="grid gap-5 border-t border-zinc-800 p-4 lg:grid-cols-5">
          <section className="lg:col-span-2" aria-label="Saved scenarios">
            {naming && (
              <form onSubmit={commitSave} className="mb-3 flex gap-2">
                <label htmlFor={`${panelId}-name`} className="sr-only">Scenario name</label>
                <input
                  id={`${panelId}-name`}
                  ref={nameRef}
                  value={name}
                  maxLength={80}
                  onChange={(e) => setName(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Escape') setNaming(false) }}
                  className={select}
                />
                <Button type="submit" className="px-3 py-1.5 text-xs">Save</Button>
                <Button variant="ghost" className="px-2 py-1.5 text-xs" onClick={() => setNaming(false)}>Cancel</Button>
              </form>
            )}
            {!storeOk && <p className="mb-2 text-xs text-amber-300">This browser is not saving scenarios (private mode or storage blocked). Copy a link to keep one.</p>}
            {saved.length === 0 ? (
              <p className="rounded-lg border border-dashed border-zinc-800 px-3 py-4 text-center text-xs text-zinc-400">
                No saved scenarios yet. Save the current settings to come back to them or compare them with another plan. They stay in this browser.
              </p>
            ) : (
              <ul className="space-y-2">
                {saved.map((s) => {
                  const sc = loaded[s.id]
                  const current = sameScenario(sc, scenario, known)
                  return (
                    <li key={s.id} className={`rounded-lg px-3 py-2 ring-1 ring-inset ${current ? 'bg-indigo-500/10 ring-indigo-500/40' : 'bg-zinc-950/40 ring-zinc-800'}`}>
                      {editing?.id === s.id ? (
                        <form onSubmit={(e) => { e.preventDefault(); update((l) => renameSaved(l, s.id, editing.name)); setEditing(null) }} className="flex gap-2">
                          <label htmlFor={`${panelId}-r-${s.id}`} className="sr-only">New name</label>
                          <input id={`${panelId}-r-${s.id}`} autoFocus value={editing.name} maxLength={80} onChange={(e) => setEditing({ id: s.id, name: e.target.value })} onKeyDown={(e) => { if (e.key === 'Escape') setEditing(null) }} className={select} />
                          <Button type="submit" className="px-2.5 py-1 text-xs">OK</Button>
                        </form>
                      ) : (
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 text-sm font-medium text-zinc-100">
                              <span className="truncate">{s.name}</span>
                              {current && <Badge tone="brand">loaded</Badge>}
                            </div>
                            <div className="truncate text-[11px] text-zinc-400">{describe(sc, lenses)}{s.createdAt ? ` · ${new Date(s.createdAt).toLocaleDateString()}` : ''}</div>
                          </div>
                          <Button variant="secondary" className="px-2.5 py-1 text-xs" onClick={() => onApply(sc)} disabled={current} aria-label={`Load ${s.name}`}>Load</Button>
                        </div>
                      )}
                      <div className="mt-1.5 flex gap-3 text-[11px]">
                        <button type="button" className="text-zinc-400 hover:text-zinc-100" onClick={() => copyLink(s)} aria-label={`Copy link to ${s.name}`}>{copied === s.id ? 'Link copied' : 'Copy link'}</button>
                        <button type="button" className="text-zinc-400 hover:text-zinc-100" onClick={() => setEditing({ id: s.id, name: s.name })} aria-label={`Rename ${s.name}`}>Rename</button>
                        <button type="button" className="text-zinc-400 hover:text-zinc-100" onClick={() => { setCmpA(s.id); setCmpB(CURRENT) }} aria-label={`Compare ${s.name} with current settings`}>Compare</button>
                        <button type="button" className="ml-auto text-rose-300/80 hover:text-rose-300" onClick={() => remove(s.id)} aria-label={`Delete ${s.name}`}>Delete</button>
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>

          <section className="lg:col-span-3" aria-label="Compare scenarios">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">Compare</h3>
            {!aId ? (
              <p className="mt-2 text-xs text-zinc-400">Save a scenario, then change settings to see how the plans differ.</p>
            ) : (
              <>
                <div className="mt-2 grid grid-cols-2 gap-3">
                  {[['A', aId, setCmpA], ['B', bId, setCmpB]].map(([side, val, set]) => (
                    <label key={side} className="block">
                      <span className="text-[11px] font-medium text-zinc-400">Scenario {side}</span>
                      <select className={`${select} mt-1`} value={val} onChange={(e) => set(e.target.value)}>
                        <option value={CURRENT}>Current settings</option>
                        {saved.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                      </select>
                    </label>
                  ))}
                </div>
                {diff && (
                  <>
                    <div className="mt-3 overflow-x-auto">
                      <table className="w-full min-w-[420px] text-xs">
                        <caption className="sr-only">{label(aId)} compared with {label(bId)}</caption>
                        <thead className="text-zinc-400">
                          <tr>
                            <th scope="col" className="py-1.5 text-left font-medium">Metric</th>
                            <th scope="col" className="py-1.5 text-right font-medium">A</th>
                            <th scope="col" className="py-1.5 text-right font-medium">B</th>
                            <th scope="col" className="py-1.5 text-right font-medium">B − A</th>
                          </tr>
                        </thead>
                        <tbody className="tabular divide-y divide-zinc-800/70">
                          {rows.map((r) => {
                            const t = diff.totals[r.k]
                            return (
                              <tr key={r.k}>
                                <th scope="row" className="py-1.5 text-left font-normal text-zinc-300">{r.label}</th>
                                <td className="py-1.5 text-right text-zinc-200">{r.fmt(t.a)}</td>
                                <td className="py-1.5 text-right text-zinc-200">{r.fmt(t.b)}</td>
                                <td className="py-1.5 text-right"><Change delta={t.delta} fmt={r.dfmt ?? r.fmt} lowerIsBetter={r.lower} /></td>
                              </tr>
                            )
                          })}
                          <tr>
                            <th scope="row" className="py-1.5 text-left font-normal text-zinc-300">States funded</th>
                            <td className="py-1.5 text-right text-zinc-200">{diff.statesFunded.a}</td>
                            <td className="py-1.5 text-right text-zinc-200">{diff.statesFunded.b}</td>
                            <td className="py-1.5 text-right"><Change delta={diff.statesFunded.delta} fmt={String} /></td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                    {(diff.gained.length > 0 || diff.lost.length > 0) && (
                      <div className="mt-3 flex flex-wrap gap-1.5 text-[11px]">
                        {diff.gained.map((f) => <Badge key={f} tone="good">+ {stateName(f)}</Badge>)}
                        {diff.lost.map((f) => <Badge key={f} tone="bad">− {stateName(f)}</Badge>)}
                      </div>
                    )}
                    <h4 className="mt-4 text-[11px] font-medium text-zinc-400">Biggest dollar moves (B vs. A)</h4>
                    {diff.movers.length === 0 ? (
                      <p className="mt-1 text-xs text-zinc-400">Both scenarios fund every state the same.</p>
                    ) : (
                      <ul className="mt-1.5 space-y-1">
                        {diff.movers.map((m) => {
                          const max = Math.abs(diff.movers[0].delta) || 1
                          return (
                            <li key={m.fips} className="tabular grid grid-cols-[7rem_1fr_5rem] items-center gap-2 text-xs">
                              <span className="truncate text-zinc-300">{stateName(m.fips)}</span>
                              <span className="h-1.5 rounded-full bg-zinc-800" aria-hidden="true">
                                <span className={`block h-full rounded-full ${m.delta > 0 ? 'bg-emerald-400' : 'bg-rose-400'}`} style={{ width: `${(Math.abs(m.delta) / max) * 100}%` }} />
                              </span>
                              <span className="text-right"><Change delta={m.delta} fmt={fmtMoney} /></span>
                            </li>
                          )
                        })}
                      </ul>
                    )}
                    {aId === bId && <p className="mt-2 text-[11px] text-zinc-400">A and B are the same scenario. Pick another to compare.</p>}
                  </>
                )}
              </>
            )}
          </section>
        </div>
      )}
    </Card>
  )
}
