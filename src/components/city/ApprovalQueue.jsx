// Top recommended tracts awaiting a planner's approve / reject. Reject re-runs the optimizer live.
import { Btn, ND, Panel, Pill, fmtInt, fmtMoney, isNum } from './primitives.jsx'

export default function ApprovalQueue({ queue, approved, rejected, names, qctMap, selected, onSelect, onApprove, onReject, onRestore, onApproveAll, onRestoreAll }) {
  const pending = queue.filter((r) => !approved.includes(r.geoid)).length
  return (
    <Panel
      title="Approval queue"
      subtitle="Top recommended tracts. Reject re-runs the optimizer live."
      action={
        <div className="flex items-center gap-1.5">
          <Pill tone="brand">{pending} pending</Pill>
          {pending > 0 && <Btn variant="good" onClick={onApproveAll}>Approve all</Btn>}
        </div>
      }
    >
      {!queue.length && <p className="text-sm text-zinc-400">No funded tracts yet.</p>}
      <ul className="divide-y divide-zinc-800">
        {queue.map((r) => {
          const ok = approved.includes(r.geoid)
          return (
            <li key={r.geoid} className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 py-2 ${selected === r.geoid ? '-mx-2 rounded-lg bg-indigo-500/10 px-2' : ''}`}>
              <button type="button" className="min-w-0 flex-1 text-left" onClick={() => onSelect(r.geoid)}>
                <div className="flex flex-wrap items-center gap-2 text-sm text-zinc-100">
                  <span className="tabular text-zinc-400">#{r.rank}</span> Tract {names[r.geoid]}
                  {qctMap[r.geoid] && <Pill tone="warn">QCT</Pill>}
                  {ok && <Pill tone="good">Approved</Pill>}
                </div>
                <div className="tabular text-xs text-zinc-400">{fmtMoney(r.dollars)} · {fmtInt(r.units)} units · need {isNum(r.needScore) ? r.needScore.toFixed(2) : ND}</div>
              </button>
              <div className="flex shrink-0 gap-1.5">
                <Btn variant="good" disabled={ok} onClick={() => onApprove(r.geoid)} aria-label={`Approve tract ${names[r.geoid]}`}>Approve</Btn>
                <Btn variant="bad" onClick={() => onReject(r.geoid)} aria-label={`Reject tract ${names[r.geoid]}`}>Reject</Btn>
              </div>
            </li>
          )
        })}
      </ul>
      {!!rejected.length && (
        <div className="mt-3 border-t border-zinc-800 pt-3">
          <div className="mb-1.5 flex items-center justify-between text-xs text-zinc-400">
            <span>Rejected ({rejected.length}), click to restore</span>
            <button type="button" onClick={onRestoreAll} className="text-zinc-400 underline-offset-2 hover:text-zinc-100 hover:underline">Restore all</button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {rejected.map((g) => (
              <button key={g} type="button" onClick={() => onRestore(g)} aria-label={`Restore tract ${names[g] ?? g}`} className="tabular rounded-md bg-rose-500/10 px-2 py-0.5 text-xs text-rose-300 ring-1 ring-inset ring-rose-500/30 hover:bg-rose-500/20">
                {names[g] ?? g} ×
              </button>
            ))}
          </div>
        </div>
      )}
    </Panel>
  )
}
