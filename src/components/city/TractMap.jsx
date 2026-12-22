import { useMemo, useRef, useState } from 'react'
import { geoMercator, geoPath } from 'd3-geo'
import { scaleLinear } from 'd3-scale'
import { useTheme } from '../theme.js'

import { K_MAX, K_MIN, MAP_H as H, MAP_W as W, clampView, fitBounds, zoomAt } from './helpers.js'

const LO = '#27272a' // zinc-800
const HI = '#818cf8' // indigo-400
// Light theme: zinc-100 -> indigo-700 (darker = more).
const RAMP = { dark: [LO, HI], light: ['#f4f4f5', '#4338ca'] }

const ZBtn = ({ label, onClick, children, disabled }) => (
  <button
    type="button"
    aria-label={label}
    title={label}
    disabled={disabled}
    onClick={onClick}
    className="flex h-8 w-8 items-center justify-center text-sm text-zinc-200 transition-colors hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-40"
  >
    {children}
  </button>
)

/**
 * Tract choropleth with zoom/pan. Props: geometry (rewound FeatureCollection), values {geoid: number|null},
 * units {geoid: number}, qct {geoid: bool}, excluded Set, selected, onSelect, formatValue, label, names,
 * highlight (Set of geoids to outline, e.g. search matches), describe (geoid => extra tooltip lines).
 * Keyboard: focus the map, then +/− zoom, arrow keys pan, 0 resets.
 */
export default function TractMap({ geometry, fitTo, values, units, qct, excluded, selected, onSelect, formatValue, label, names, highlight, describe }) {
  const [hover, setHover] = useState(null)
  const ramp = RAMP[useTheme()] ?? RAMP.dark
  const [view, setView] = useState({ k: 1, x: 0, y: 0 })
  const drag = useRef(null)
  const svgRef = useRef(null)

  const shapes = useMemo(() => {
    if (!geometry?.features?.length) return []
    // Fit to `fitTo` (e.g. without empty offshore tracts) so the populated area fills the frame.
    const projection = geoMercator().fitSize([W, H], fitTo?.features?.length ? fitTo : geometry)
    const path = geoPath(projection)
    return geometry.features.map((f) => {
      const id = String(f.properties?.GEOID ?? f.id ?? '')
      return { id, d: path(f) ?? '', c: path.centroid(f), b: path.bounds(f) }
    })
  }, [geometry, fitTo])
  const byId = useMemo(() => Object.fromEntries(shapes.map((s) => [s.id, s])), [shapes])

  const [min, max] = useMemo(() => {
    const v = Object.values(values ?? {}).filter((x) => x != null && Number.isFinite(x))
    return v.length ? [Math.min(...v), Math.max(...v)] : [0, 1]
  }, [values])
  const color = useMemo(() => scaleLinear().domain([min, max === min ? min + 1 : max]).range(ramp).clamp(true), [min, max, ramp])
  const maxUnits = useMemo(() => Math.max(1, ...Object.values(units ?? {})), [units])
  const anyQct = useMemo(() => Object.values(qct ?? {}).some(Boolean), [qct])

  if (!shapes.length) return <div className="flex h-64 items-center justify-center text-sm text-zinc-400">No tract geometry in this file.</div>

  // Screen px -> viewBox units.
  const toSvg = (e) => {
    const r = svgRef.current.getBoundingClientRect()
    return { sx: ((e.clientX - r.left) / r.width) * W, sy: ((e.clientY - r.top) / r.height) * H, r }
  }
  const onPointerDown = (e) => {
    if (e.button !== 0 || view.k === 1) { drag.current = { moved: false, start: null }; return }
    const { sx, sy } = toSvg(e)
    drag.current = { start: { sx, sy, x: view.x, y: view.y }, moved: false }
  }
  const onPointerMove = (e) => {
    const d = drag.current
    if (!d?.start || !(e.buttons & 1)) return
    const { sx, sy } = toSvg(e)
    const dx = sx - d.start.sx
    const dy = sy - d.start.sy
    if (!d.moved && Math.hypot(dx, dy) < 4) return
    if (!d.moved) e.currentTarget.setPointerCapture?.(e.pointerId)
    d.moved = true
    setHover(null)
    setView(clampView({ k: view.k, x: d.start.x + dx, y: d.start.y + dy }))
  }
  const endDrag = () => { if (drag.current) drag.current.start = null }
  const click = (id) => { if (!drag.current?.moved) onSelect?.(id) }
  const onKeyDown = (e) => {
    const step = 60
    const map = {
      '+': () => setView((v) => zoomAt(v, 1.5)), '=': () => setView((v) => zoomAt(v, 1.5)), '-': () => setView((v) => zoomAt(v, 1 / 1.5)),
      0: () => setView({ k: 1, x: 0, y: 0 }),
      ArrowLeft: () => setView((v) => clampView({ ...v, x: v.x + step })), ArrowRight: () => setView((v) => clampView({ ...v, x: v.x - step })),
      ArrowUp: () => setView((v) => clampView({ ...v, y: v.y + step })), ArrowDown: () => setView((v) => clampView({ ...v, y: v.y - step })),
    }
    if (map[e.key]) { e.preventDefault(); map[e.key]() }
  }
  const zoomToSelected = () => byId[selected] && setView(fitBounds(byId[selected].b))

  const hv = hover ? byId[hover.id] : null
  const sw = 1 / view.k // keep strokes visually constant while zoomed

  return (
    <div className="relative">
      <div className="relative overflow-hidden rounded-lg">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${H}`}
          className={`h-auto w-full touch-pan-y select-none ${view.k > 1 ? 'cursor-grab active:cursor-grabbing' : ''}`}
          role="img"
          tabIndex={0}
          aria-label={`Census tract map: ${label}. Use plus and minus to zoom, arrow keys to pan, 0 to reset. Pick tracts with the tract finder or the ranked table.`}
          onKeyDown={onKeyDown}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onDoubleClick={(e) => { const { sx, sy } = toSvg(e); setView((v) => zoomAt(v, 2, sx, sy)) }}
        >
          <defs>
            <pattern id="qct-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <line x1="0" y1="0" x2="0" y2="6" style={{ stroke: 'var(--map-qct)' }} strokeWidth="1" strokeOpacity="0.45" />
            </pattern>
          </defs>
          <g transform={`translate(${view.x},${view.y}) scale(${view.k})`}>
            <g>
              {shapes.map((s) => {
                const v = values?.[s.id]
                const isEx = excluded?.has(s.id)
                return (
                  <path
                    key={s.id}
                    d={s.d}
                    fill={isEx || v == null ? 'var(--map-hatch-bg)' : color(v)}
                    style={{ stroke: 'var(--map-border)' }}
                    strokeWidth={0.5 * sw}
                    opacity={isEx ? 0.5 : 1}
                    className="cursor-pointer"
                    onMouseMove={(e) => {
                      if (drag.current?.moved) return
                      const r = e.currentTarget.ownerSVGElement.getBoundingClientRect()
                      setHover({ id: s.id, x: e.clientX - r.left, y: e.clientY - r.top, w: r.width })
                    }}
                    onMouseLeave={() => setHover(null)}
                    onClick={() => click(s.id)}
                  />
                )
              })}
            </g>
            <g pointerEvents="none">
              {shapes.filter((s) => qct?.[s.id]).map((s) => (
                <path key={`q${s.id}`} d={s.d} fill="url(#qct-hatch)" style={{ stroke: 'var(--map-qct)' }} strokeWidth={0.9 * sw} strokeOpacity={0.8} />
              ))}
              {highlight?.size > 0 && shapes.filter((s) => highlight.has(s.id)).map((s) => (
                <path key={`h${s.id}`} d={s.d} fill="rgba(129,140,248,0.25)" style={{ stroke: 'var(--map-hover)' }} strokeWidth={1.5 * sw} />
              ))}
              {hv && <path d={hv.d} fill="none" style={{ stroke: 'var(--map-hover)' }} strokeWidth={1.25 * sw} strokeOpacity={0.9} />}
              {byId[selected] && <path d={byId[selected].d} fill="none" style={{ stroke: 'var(--map-selected)' }} strokeWidth={2.5 * sw} />}
              {shapes.map((s) => {
                const u = units?.[s.id]
                if (!u || !Number.isFinite(s.c[0])) return null
                return <circle key={`c${s.id}`} cx={s.c[0]} cy={s.c[1]} r={(2 + 12 * Math.sqrt(u / maxUnits)) * Math.max(sw, 0.35)} fillOpacity={0.35} strokeWidth={sw} style={{ fill: 'var(--chart-good)', stroke: 'var(--chart-good)' }} />
              })}
            </g>
          </g>
        </svg>
        <div className="absolute right-2 top-2 flex flex-col overflow-hidden rounded-lg border border-zinc-700 bg-zinc-900/90 shadow-lg backdrop-blur" role="group" aria-label="Map zoom">
          <ZBtn label="Zoom in" onClick={() => setView((v) => zoomAt(v, 1.5))} disabled={view.k >= K_MAX}>+</ZBtn>
          <ZBtn label="Zoom out" onClick={() => setView((v) => zoomAt(v, 1 / 1.5))} disabled={view.k <= K_MIN}>−</ZBtn>
          <ZBtn label="Reset zoom" onClick={() => setView({ k: 1, x: 0, y: 0 })} disabled={view.k === 1}>
            <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M2 6V2h4M14 6V2h-4M2 10v4h4M14 10v4h-4" /></svg>
          </ZBtn>
          <ZBtn label="Zoom to selected tract" onClick={zoomToSelected} disabled={!byId[selected]}>
            <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><circle cx="8" cy="8" r="3" /><path d="M8 1v3M8 12v3M1 8h3M12 8h3" /></svg>
          </ZBtn>
        </div>
        {view.k > 1 && <div className="tabular pointer-events-none absolute bottom-2 right-2 rounded bg-zinc-900/80 px-1.5 py-0.5 text-[10px] text-zinc-400">{view.k.toFixed(1)}×</div>}
      </div>
      {hv && (
        <div
          className="pointer-events-none absolute z-10 w-60 rounded-lg border border-zinc-700 bg-zinc-900/95 px-3 py-2 text-xs shadow-xl"
          style={{ left: Math.max(0, Math.min(hover.x + 12, hover.w - 244)), top: hover.y + 12 }}
        >
          <div className="font-semibold text-zinc-100">
            Tract {names?.[hv.id] ?? hv.id}
            {qct?.[hv.id] && <span className="ml-1.5 text-amber-300">QCT</span>}
          </div>
          <div className="mt-0.5 text-zinc-400">{label}: <span className="tabular text-zinc-100">{formatValue(values?.[hv.id])}</span></div>
          <div className="text-zinc-400">Units funded: <span className="tabular text-emerald-300">{(units?.[hv.id] ?? 0).toLocaleString()}</span></div>
          {describe?.(hv.id)?.map((line) => <div key={line} className="text-zinc-400">{line}</div>)}
          {excluded?.has(hv.id) && <div className="text-rose-300">Excluded by planner</div>}
        </div>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-zinc-400">
        <div className="flex items-center gap-2">
          <span className="tabular">{formatValue(min)}</span>
          <span className="h-2 w-28 rounded-full" style={{ background: `linear-gradient(to right,${ramp[0]},${ramp[1]})` }} />
          <span className="tabular">{formatValue(max)}</span>
          <span>{label}</span>
        </div>
        {anyQct && (
          <span className="flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-sm border border-amber-500" style={{ background: 'repeating-linear-gradient(45deg,transparent 0 2px,rgba(245,158,11,.5) 2px 3px)' }} /> HUD QCT
          </span>
        )}
        <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-full border border-emerald-400 bg-emerald-400/30" /> Units funded</span>
        <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-sm" style={{ background: 'var(--map-hatch-bg)', outline: '1px solid var(--map-hatch-line)' }} /> No data</span>
        <span className="hidden sm:inline">Click a tract for detail · double-click or +/− to zoom, drag to pan</span>
      </div>
    </div>
  )
}
