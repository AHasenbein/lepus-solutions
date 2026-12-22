import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Badge } from '../ui.jsx'
import { fmtMoney, fmtNum } from './format.js'

// Recharts is the largest dependency, so these charts load as their own chunk (see HowToBuild.jsx).

const AXIS = { stroke: 'var(--chart-axis)', fontSize: 11, tickLine: false, tick: { fill: 'var(--chart-tick)' } }
const TIP = { contentStyle: { background: 'var(--chart-tip-bg)', border: '1px solid var(--chart-tip-border)', borderRadius: 8, fontSize: 12, color: 'var(--chart-tip-text)' }, labelStyle: { color: 'var(--chart-tip-text)' }, itemStyle: { color: 'var(--chart-tip-text)' } }

/** Units funded by approach (bar) and cumulative units ready by month (area). */
export default function HowToBuildCharts({ mix, timeline }) {
  return (
    <>
      <div>
        <div className="mb-2 text-xs font-medium text-zinc-400">Mix: units funded by approach</div>
        <div className="h-48">
          {mix.length ? (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={mix} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
                <XAxis dataKey="name" {...AXIS} />
                <YAxis {...AXIS} tickFormatter={(v) => fmtNum(v)} width={56} />
                <Tooltip {...TIP} cursor={{ fill: 'rgba(129,140,248,0.08)' }} formatter={(v, n, p) => [`${fmtNum(v)} units · ${fmtMoney(p.payload.dollars)}`, 'Funded']} />
                <Bar dataKey="units" fill="var(--chart-brand)" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <div className="flex h-full items-center justify-center text-xs text-zinc-400">No units funded</div>
          )}
        </div>
      </div>
      <div>
        <div className="mb-2 flex items-center gap-2 text-xs font-medium text-zinc-400">
          Delivery timeline: cumulative units ready
          {timeline.derived && <Badge>estimated from months to occupancy</Badge>}
        </div>
        <div className="h-48">
          {timeline.data.length ? (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={timeline.data} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="tl" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--chart-good)" stopOpacity={0.45} />
                    <stop offset="100%" stopColor="var(--chart-good)" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
                <XAxis dataKey="month" {...AXIS} tickFormatter={(m) => `${m}mo`} />
                <YAxis {...AXIS} tickFormatter={(v) => fmtNum(v)} width={56} />
                <Tooltip {...TIP} labelFormatter={(m) => `Month ${m}`} formatter={(v) => [fmtNum(v), 'Units ready']} />
                <Area type="stepAfter" dataKey="units" stroke="var(--chart-good)" strokeWidth={2} fill="url(#tl)" />
              </AreaChart>
            </ResponsiveContainer>
          ) : (
            <div className="flex h-full items-center justify-center text-xs text-zinc-400">No timeline data</div>
          )}
        </div>
        {timeline.missing?.length > 0 && (
          <p className="mt-2 text-[11px] leading-snug text-zinc-400">
            Not shown: {timeline.missing.map((m) => `${m.name} (${fmtNum(m.units)} units)`).join(', ')}. No cited months-to-occupancy figure exists for {timeline.missing.length === 1 ? 'it' : 'them'}, so the chart leaves {timeline.missing.length === 1 ? 'it' : 'them'} out rather than guess.
          </p>
        )}
      </div>
    </>
  )
}
