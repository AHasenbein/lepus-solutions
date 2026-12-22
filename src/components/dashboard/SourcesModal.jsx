import { Button, Card, CardHeader, PoweredBy } from '../ui.jsx'
import { fmtMoney } from './format.js'

// Lazy-loaded from App.jsx: only fetched the first time someone opens Sources.
export default function SourcesModal({ open, onClose, sources, fieldSources, interventions, presets, explanation }) {
  if (!open) return null
  const usedBy = {}
  Object.entries(fieldSources ?? {}).forEach(([field, id]) => { (usedBy[id] ??= []).push(field) })
  interventions.forEach((iv) => (iv.sourceIds ?? []).forEach((id) => { (usedBy[id] ??= []).push(iv.short || iv.name) }))
  const list = Object.entries(sources ?? {})
  return (
    <div className="fixed inset-0 z-[100] flex items-start justify-center overflow-y-auto bg-black/70 p-4 backdrop-blur-sm sm:p-10" onClick={onClose}>
      <div className="w-full max-w-3xl" onClick={(e) => e.stopPropagation()}>
        <Card className="bg-zinc-900">
          <CardHeader title="Sources & methodology" subtitle="Every number on this page comes from one of these public sources. Missing values stay missing." action={<Button variant="ghost" className="px-2 py-1 text-xs" onClick={onClose}>Close ✕</Button>} />
          <div className="space-y-6 p-5 text-sm">
            <section>
              <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-400">Methodology</h4>
              <ul className="list-disc space-y-1 pl-5 text-zinc-300">
                {(explanation?.length ? explanation : ['Need score blends ELI shortage, homelessness, severe rent burden and cost efficiency by the selected lens weights.']).map((e, i) => <li key={i}>{e}</li>)}
              </ul>
            </section>
            <section>
              <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-400">Data sources ({list.length})</h4>
              {list.length === 0 && <p className="text-zinc-400">No sources yet: the data files are still placeholders.</p>}
              <ul className="space-y-2">
                {list.map(([id, s]) => (
                  <li key={id} className="rounded-lg border border-zinc-800 px-3 py-2">
                    <a href={s.url} target="_blank" rel="noreferrer" className="font-medium text-indigo-300 hover:text-indigo-200">{s.title ?? id}</a>
                    <div className="text-xs text-zinc-400">{[s.publisher, s.year, s.accessed && `accessed ${s.accessed}`].filter(Boolean).join(' · ')}</div>
                    {usedBy[id] && <div className="mt-1 text-[11px] text-zinc-400">Used for: {[...new Set(usedBy[id])].join(', ')}</div>}
                  </li>
                ))}
              </ul>
            </section>
            <section>
              <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-400">Budget presets</h4>
              <ul className="space-y-2">
                {presets.map((p) => (
                  <li key={p.label} className="rounded-lg border border-zinc-800 px-3 py-2">
                    <a href={p.source.url} target="_blank" rel="noreferrer" className="font-medium text-indigo-300 hover:text-indigo-200">{p.label}: {fmtMoney(p.amount)}</a>
                    <div className="text-xs text-zinc-400">{p.source.title} · {p.source.year}</div>
                  </li>
                ))}
              </ul>
            </section>
            <PoweredBy />
          </div>
        </Card>
      </div>
    </div>
  )
}
