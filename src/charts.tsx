import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import * as d3 from 'd3'
import { compact, full, tick, unitLabel, type Cur } from './fmt'

export const POS = '#2166ac'   // inflow  (blue)
export const NEG = '#e66101'   // outflow (orange)
export const CAT = ['#0072B2', '#E69F00', '#009E73', '#CC79A7', '#56B4E9', '#D55E00', '#F0E442', '#666666'] // Okabe-Ito (colour-blind safe)

export function useWidth<T extends HTMLElement>(): [React.RefObject<T>, number] {
  const ref = useRef<T>(null)
  const [w, setW] = useState(0)
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return
    const ro = new ResizeObserver(() => setW(Math.floor(el.clientWidth)))
    ro.observe(el); setW(Math.floor(el.clientWidth))
    return () => ro.disconnect()
  }, [])
  return [ref, w]
}

export interface TipState { x: number; y: number; head: string; rows: { label: string; value: string; color?: string }[] }
export function Tip({ tip, boxW }: { tip: TipState | null; boxW: number }) {
  if (!tip) return null
  const left = tip.x > boxW * 0.6 ? undefined : Math.max(4, tip.x + 14)
  const right = tip.x > boxW * 0.6 ? Math.max(4, boxW - tip.x + 14) : undefined
  return (
    <div className="tip" style={{ left, right, top: Math.max(4, tip.y) }} aria-hidden="true">
      <strong>{tip.head}</strong>
      {tip.rows.map((r, i) => <div key={i} className="tip-row">{r.color && <i style={{ background: r.color }} />}<span>{r.label}</span><b>{r.value}</b></div>)}
    </div>
  )
}
const srText = (t: TipState | null) => (t ? `${t.head}. ${t.rows.map((r) => `${r.label} ${r.value}`).join('. ')}` : '')

export interface S {
  key: string; label: string; color?: string; kind: 'bar' | 'line' | 'area'; values: (number | null)[]
  axis?: 'left' | 'right'; signColor?: boolean; dashed?: boolean; fmtv?: (v: number) => string
}
interface TCProps {
  pts: Date[]; heads: string[]; series: S[]; cur: Cur; height?: number; stack?: boolean; aria: string
  breakDate?: string | null; rightUnit?: string; leftUnit?: string; fmtTick?: (v: number) => string; hideLegend?: boolean
}
export function TimeChart({ pts, heads, series, cur, height = 260, stack, aria, breakDate, rightUnit, leftUnit, fmtTick, hideLegend }: TCProps) {
  const [ref, w] = useWidth<HTMLDivElement>()
  const [cursor, setCursor] = useState<number | null>(null)
  const [tipY, setTipY] = useState(10)
  const hasRight = series.some((s) => s.axis === 'right')
  const m = { t: 10, r: hasRight ? 54 : 10, b: 24, l: 54 }
  const iw = Math.max(50, w - m.l - m.r), ih = height - m.t - m.b
  const n = pts.length
  const ts = pts.map((d) => d.getTime())
  const delta = useMemo(() => { let g = Infinity; for (let i = 1; i < ts.length; i++) g = Math.min(g, ts[i] - ts[i - 1]); return isFinite(g) ? g : 15 * 864e5 }, [pts])
  const x = d3.scaleTime().domain([new Date(ts[0] - delta / 2), new Date(ts[n - 1] + delta / 2)]).range([0, iw])
  const barW = Math.max(1, (iw * delta * 0.82) / (ts[n - 1] - ts[0] + delta))
  const left = series.filter((s) => s.axis !== 'right'), right = series.filter((s) => s.axis === 'right')
  const stackKeys = stack ? left.filter((s) => s.kind === 'bar') : []
  const stacked = useMemo(() => {
    if (!stack) return null
    const rows = pts.map((_, i) => Object.fromEntries(stackKeys.map((s) => [s.key, s.values[i] ?? 0])))
    return d3.stack<Record<string, number>>().keys(stackKeys.map((s) => s.key)).offset(d3.stackOffsetDiverging)(rows)
  }, [series, pts, stack])
  const ext = (ss: S[], st: boolean, zero = true) => {
    let lo = zero ? 0 : Infinity, hi = zero ? 0 : -Infinity
    if (st && stacked) for (const l of stacked) for (const p of l) { lo = Math.min(lo, p[0], p[1]); hi = Math.max(hi, p[0], p[1]) }
    for (const s of ss) { if (st && s.kind === 'bar') continue; for (const v of s.values) if (v != null) { lo = Math.min(lo, s.kind === 'bar' || s.kind === 'area' ? v : v); hi = Math.max(hi, v) } }
    if (!isFinite(lo) || !isFinite(hi)) { lo = 0; hi = 1 }
    if (lo === hi) hi = lo + 1
    return [lo, hi] as [number, number]
  }
  const lineOnly = left.every((s) => s.kind === 'line')
  const le = ext(left, !!stack)
  const yl = d3.scaleLinear().domain(lineOnly ? [Math.min(le[0], 0) === 0 && le[0] >= 0 ? 0 : le[0], le[1]] : le).nice().range([ih, 0])
  const yr = d3.scaleLinear().domain(right.length ? ext(right, false, right.some((r) => r.kind !== 'line')) : [0, 1]).nice().range([ih, 0])
  const f = fmtTick ?? ((v: number) => tick(v, cur))

  const tipFor = (i: number): TipState => {
    const rows = series.map((s) => ({ label: s.label, color: s.color, v: s.values[i] }))
      .map((r, k) => ({ label: r.label, color: series[k].signColor ? ((r.v ?? 0) >= 0 ? POS : NEG) : r.color, value: r.v == null ? 'n/a' : (series[k].fmtv ?? ((v: number) => full(v, cur)))(r.v) }))
    if (stack && stackKeys.length > 1) { const tot = stackKeys.reduce((a, s) => a + (s.values[i] ?? 0), 0); rows.push({ label: 'Total', color: undefined, value: (stackKeys[0].fmtv ?? ((v: number) => full(v, cur)))(tot) }) }
    return { x: m.l + x(pts[i]), y: tipY, head: heads[i], rows }
  }
  const nearest = (clientX: number, rect: DOMRect) => {
    const t = x.invert(clientX - rect.left - m.l).getTime()
    const k = d3.bisectCenter(ts, t); return Math.max(0, Math.min(n - 1, k))
  }
  const onKey = (e: React.KeyboardEvent) => {
    let c = cursor ?? n - 1
    if (e.key === 'ArrowLeft') c = Math.max(0, c - 1); else if (e.key === 'ArrowRight') c = Math.min(n - 1, c + 1)
    else if (e.key === 'Home') c = 0; else if (e.key === 'End') c = n - 1; else if (e.key === 'Escape') { setCursor(null); return } else return
    e.preventDefault(); setCursor(c)
  }
  const tip = cursor != null && cursor < n ? tipFor(cursor) : null
  const xt = x.ticks(Math.max(2, Math.floor(iw / 90)))
  const bx = breakDate ? x(new Date(breakDate + 'T00:00:00Z')) : null
  const line = (s: S, sc: d3.ScaleLinear<number, number>) => d3.line<number>().defined((i) => s.values[i] != null).x((i) => x(pts[i])).y((i) => sc(s.values[i]!))(d3.range(n))
  const area = (s: S, sc: d3.ScaleLinear<number, number>) => d3.area<number>().defined((i) => s.values[i] != null).x((i) => x(pts[i])).y0(sc(0)).y1((i) => sc(s.values[i]!))(d3.range(n))
  return (
    <div className="chart" ref={ref} style={{ position: 'relative' }}>
      {w > 0 && (
        <svg width={w} height={height} role="img" aria-label={aria} tabIndex={0} onKeyDown={onKey} onFocus={() => cursor == null && setCursor(n - 1)} onBlur={() => setCursor(null)}
          onPointerMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setTipY(Math.max(4, e.clientY - r.top - 20)); setCursor(nearest(e.clientX, r)) }}
          onPointerLeave={(e) => { if (e.pointerType === 'mouse') setCursor(null) }}
          onPointerDown={(e) => { const r = e.currentTarget.getBoundingClientRect(); setCursor(nearest(e.clientX, r)) }}>
          <g transform={`translate(${m.l},${m.t})`}>
            {yl.ticks(5).map((t) => <g key={t}><line x1={0} x2={iw} y1={yl(t)} y2={yl(t)} className="grid" /><text x={-6} y={yl(t)} dy="0.32em" textAnchor="end" className="axis">{f(t)}</text></g>)}
            {right.length > 0 && yr.ticks(5).map((t) => <text key={t} x={iw + 6} y={yr(t)} dy="0.32em" className="axis">{f(t)}</text>)}
            {xt.map((t) => <text key={+t} x={x(t)} y={ih + 16} textAnchor="middle" className="axis">{d3.utcFormat(delta > 20 * 864e5 || iw / xt.length < 70 ? "%b '%y" : '%b %Y')(t)}</text>)}
            <line x1={0} x2={iw} y1={yl(0)} y2={yl(0)} className="zero" />
            {bx != null && bx > 0 && bx < iw && <g><line x1={bx} x2={bx} y1={0} y2={ih} className="brk" /><text x={bx + 4} y={10} className="axis brk-t">sector classification changes</text></g>}
            {left.map((s) => s.kind === 'area' ? <path key={s.key} d={area(s, yl) ?? ''} fill={s.color} opacity={0.22} /> : null)}
            {stack && stacked && stackKeys.map((s, k) => stacked[k].map((p, i) => <rect key={s.key + i} x={x(pts[i]) - barW / 2} width={barW} y={yl(Math.max(p[0], p[1]))} height={Math.abs(yl(p[0]) - yl(p[1]))} fill={s.color} />))}
            {!stack && left.filter((s) => s.kind === 'bar').map((s) => s.values.map((v, i) => v == null ? null : <rect key={s.key + i} x={x(pts[i]) - barW / 2} width={barW} y={Math.min(yl(0), yl(v))} height={Math.max(0.5, Math.abs(yl(v) - yl(0)))} fill={s.signColor ? (v >= 0 ? POS : NEG) : s.color} />))}
            {left.filter((s) => s.kind !== 'bar').map((s) => <path key={s.key} d={line(s, yl) ?? ''} fill="none" stroke={s.color} strokeWidth={1.8} strokeDasharray={s.dashed ? '5 3' : undefined} />)}
            {right.map((s) => <path key={s.key} d={line(s, yr) ?? ''} fill="none" stroke={s.color} strokeWidth={2} strokeDasharray={s.dashed ? '5 3' : undefined} />)}
            {cursor != null && <line x1={x(pts[cursor])} x2={x(pts[cursor])} y1={0} y2={ih} className="cursor" />}
            {cursor != null && series.filter((s) => s.kind === 'line' && s.values[cursor] != null).map((s) => <circle key={s.key} cx={x(pts[cursor])} cy={(s.axis === 'right' ? yr : yl)(s.values[cursor]!)} r={3.5} fill={s.color} stroke="var(--bg)" />)}
            <text x={-m.l + 2} y={-1} className="axis unit">{leftUnit ?? unitLabel(cur)}</text>
            {hasRight && <text x={iw + m.r - 2} y={-1} textAnchor="end" className="axis unit">{rightUnit}</text>}
          </g>
        </svg>
      )}
      <Tip tip={tip} boxW={w} />
      <div className="sr-only" aria-live="polite">{srText(tip)}</div>
      {!hideLegend && series.length > 1 && <Legend items={series.map((s) => ({ label: s.label, color: s.color!, dashed: s.dashed }))} />}
    </div>
  )
}
export function Legend({ items }: { items: { label: string; color: string; dashed?: boolean }[] }) {
  return <ul className="legend">{items.map((i) => <li key={i.label}><i style={{ background: i.dashed ? 'transparent' : i.color, borderTop: i.dashed ? `2px dashed ${i.color}` : undefined }} />{i.label}</li>)}</ul>
}
export function FlowLegend() {
  return <ul className="legend"><li><i style={{ background: POS }} />Net inflow</li><li><i style={{ background: NEG }} />Net outflow</li></ul>
}

// ---------------- diverging horizontal bars ----------------
export function DivBars({ items, cur, onOpen, aria }: { items: { name: string; value: number }[]; cur: Cur; onOpen: (n: string) => void; aria: string }) {
  const [ref, w] = useWidth<HTMLDivElement>()
  const [tip, setTip] = useState<TipState | null>(null)
  const rowH = 24, narrow = w < 520
  const lw = narrow ? Math.min(120, w * 0.34) : Math.min(230, w * 0.28)
  const sorted = [...items].sort((a, b) => b.value - a.value)
  const ext = d3.extent(sorted, (d) => d.value) as [number, number]
  const pad = 70
  const x = d3.scaleLinear().domain([Math.min(0, ext[0]), Math.max(0, ext[1])]).range([0, Math.max(40, w - lw - pad * 2)])
  const x0 = x(0), h = sorted.length * rowH + 22
  const show = (e: { clientX: number; clientY: number } | null, d: { name: string; value: number }, el: Element) => {
    const r = ref.current!.getBoundingClientRect(), b = el.getBoundingClientRect()
    setTip({ x: e ? e.clientX - r.left : b.left - r.left + 40, y: e ? e.clientY - r.top - 24 : b.top - r.top, head: d.name, rows: [{ label: d.value >= 0 ? 'Net inflow' : 'Net outflow', color: d.value >= 0 ? POS : NEG, value: full(d.value, cur) }] })
  }
  const maxChars = Math.floor(lw / 6.2)
  return (
    <div className="chart" ref={ref} style={{ position: 'relative' }}>
      {w > 0 && <svg width={w} height={h} role="list" aria-label={aria}>
        <g transform={`translate(${lw},14)`}>
          {x.ticks(Math.max(2, Math.floor((w - lw) / 120))).map((t) => <g key={t}><line x1={x(t) + pad} x2={x(t) + pad} y1={-4} y2={sorted.length * rowH} className="grid" /><text x={x(t) + pad} y={-6} textAnchor="middle" className="axis">{tick(t, cur)}</text></g>)}
          <line x1={x0 + pad} x2={x0 + pad} y1={-4} y2={sorted.length * rowH} className="zero" />
          {sorted.map((d, i) => {
            const bw = Math.abs(x(d.value) - x0), bxs = d.value >= 0 ? x0 : x0 - bw
            const lbl = d.name.length > maxChars ? d.name.slice(0, maxChars - 1) + '…' : d.name
            return (
              <g key={d.name} role="listitem" tabIndex={0} aria-label={`${d.name}: ${full(d.value, cur)} net ${d.value >= 0 ? 'inflow' : 'outflow'}. Press Enter to open sector.`} className="barrow"
                transform={`translate(0,${i * rowH})`} onClick={() => onOpen(d.name)} onKeyDown={(e) => { if (e.key === 'Enter') onOpen(d.name) }}
                onPointerMove={(e) => show(e, d, e.currentTarget)} onPointerLeave={() => setTip(null)} onFocus={(e) => show(null, d, e.currentTarget)} onBlur={() => setTip(null)}>
                <rect x={-lw} y={0} width={w} height={rowH} fill="transparent" />
                <text x={-8} y={rowH / 2} dy="0.32em" textAnchor="end" className="rowlabel">{lbl}</text>
                <rect x={bxs + pad} y={3} width={Math.max(1, bw)} height={rowH - 6} fill={d.value >= 0 ? POS : NEG} rx={2} />
                <text x={d.value >= 0 ? bxs + pad + bw + 4 : bxs + pad - 4} y={rowH / 2} dy="0.32em" textAnchor={d.value >= 0 ? 'start' : 'end'} className="vlabel">{compact(d.value, cur).replace(/[₹$]/, '')}</text>
              </g>)
          })}
        </g>
      </svg>}
      <Tip tip={tip} boxW={w} />
    </div>
  )
}

// ---------------- treemap ----------------
export function Treemap({ items, cur, onOpen }: { items: { name: string; auc: number; net: number | null }[]; cur: Cur; onOpen: (n: string) => void }) {
  const [ref, w] = useWidth<HTMLDivElement>()
  const [tip, setTip] = useState<TipState | null>(null)
  const h = Math.round(Math.max(300, Math.min(520, w * (w < 500 ? 1.0 : 0.5))))
  const root = useMemo(() => {
    const r = d3.hierarchy<{ name?: string; auc?: number; net?: number | null; children?: any[] }>({ children: items.filter((i) => i.auc > 0) }).sum((d) => d.auc ?? 0).sort((a, b) => (b.value ?? 0) - (a.value ?? 0))
    return d3.treemap<any>().size([Math.max(w, 10), h]).paddingInner(2).round(true)(r)
  }, [items, w, h])
  const color = (net: number | null, auc: number) => {
    if (net == null) return '#8a8f98'
    const t = Math.min(1, Math.abs(net) / auc / 0.02)
    return d3.interpolateRgb('#c9ced6', net >= 0 ? POS : NEG)(0.25 + 0.75 * t)
  }
  const show = (e: { clientX: number; clientY: number } | null, d: any, el: Element) => {
    const r = ref.current!.getBoundingClientRect(), b = el.getBoundingClientRect()
    setTip({ x: e ? e.clientX - r.left : b.left - r.left + 20, y: e ? e.clientY - r.top - 30 : b.top - r.top + 10, head: d.name, rows: [{ label: 'AUC', value: full(d.auc, cur) }, { label: 'Net investment', value: full(d.net, cur), color: d.net == null ? undefined : d.net >= 0 ? POS : NEG }] })
  }
  return (
    <div className="chart" ref={ref} style={{ position: 'relative' }}>
      {w > 0 && <svg width={w} height={h} role="list" aria-label="Treemap of assets under custody by sector, coloured by net flow direction">
        {root.leaves().map((l: any) => {
          const d = l.data, cw = l.x1 - l.x0, ch = l.y1 - l.y0, fill = color(d.net, d.auc)
          const tc = bestText(fill)
          return (
            <g key={d.name} role="listitem" tabIndex={0} className="tmcell" aria-label={`${d.name}: AUC ${full(d.auc, cur)}, net investment ${full(d.net, cur)}. Press Enter to open sector.`}
              transform={`translate(${l.x0},${l.y0})`} onClick={() => onOpen(d.name)} onKeyDown={(e) => { if (e.key === 'Enter') onOpen(d.name) }}
              onPointerMove={(e) => show(e, d, e.currentTarget)} onPointerLeave={() => setTip(null)} onFocus={(e) => show(null, d, e.currentTarget)} onBlur={() => setTip(null)}>
              <rect width={cw} height={ch} fill={fill} rx={2} />
              {cw > 56 && ch > 30 && <text x={5} y={15} style={{ fill: tc }} className="tmlabel">{clip(d.name, cw - 8)}</text>}
              {cw > 56 && ch > 46 && <text x={5} y={30} style={{ fill: tc }} className="tmsub">{compact(d.auc, cur)}</text>}
            </g>)
        })}
      </svg>}
      <Tip tip={tip} boxW={w} />
    </div>
  )
}
const relLum = (hex: string) => { const c = d3.rgb(hex); const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b) }
const bestText = (bg: string) => { const L = relLum(bg); return (L + 0.05) / 0.05 > (1.05) / (L + 0.05) ? '#000' : '#fff' }
const clip = (s: string, px: number) => { const n = Math.max(3, Math.floor(px / 6.6)); return s.length > n ? s.slice(0, n - 1) + '…' : s }

// ---------------- heatmap ----------------
export function Heatmap({ rows, cols, cur, dark, onOpen, headFor }: { rows: { name: string; values: (number | null)[] }[]; cols: string[]; cur: Cur; dark: boolean; onOpen: (n: string) => void; headFor: (i: number) => string }) {
  const [box, w] = useWidth<HTMLDivElement>()
  const [tip, setTip] = useState<TipState | null>(null)
  const [cur2, setCur2] = useState<{ r: number; c: number } | null>(null)
  const rowH = 20, top = 26, lw = w < 560 ? 130 : 210
  const cw = Math.max(5, Math.floor((w - lw - 4) / cols.length))
  const gw = cw * cols.length
  const absVals = rows.flatMap((r) => r.values).filter((v): v is number => v != null).map(Math.abs).sort(d3.ascending)
  const maxv = absVals.length ? d3.quantile(absVals, 0.97)! || 1 : 1
  const neutral = dark ? '#2b303b' : '#f3f4f6'
  const colr = (v: number) => d3.interpolateRgb(neutral, v >= 0 ? POS : NEG)(Math.sqrt(Math.min(1, Math.abs(v) / maxv)))
  const showAt = (r: number, c: number, px: number, py: number) => {
    const row = rows[r], v = row.values[c]
    setTip({ x: px, y: py, head: row.name, rows: [{ label: headFor(c), value: full(v, cur), color: v == null ? undefined : v >= 0 ? POS : NEG }] })
  }
  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const b = e.currentTarget.getBoundingClientRect(), c = Math.floor((e.clientX - b.left) / cw), r = Math.floor((e.clientY - b.top - top) / rowH)
    if (r < 0 || r >= rows.length || c < 0 || c >= cols.length) { setTip(null); return }
    const wb = box.current!.getBoundingClientRect()
    showAt(r, c, e.clientX - wb.left, e.clientY - wb.top - 40)
  }
  const onKey = (e: React.KeyboardEvent, r: number) => {
    const c0 = cur2?.r === r ? cur2.c : cols.length - 1
    let c = c0
    if (e.key === 'ArrowLeft') c = Math.max(0, c0 - 1); else if (e.key === 'ArrowRight') c = Math.min(cols.length - 1, c0 + 1); else return
    e.preventDefault(); setCur2({ r, c }); showAt(r, c, lw + c * cw, top + r * rowH)
  }
  const ticks = cols.map((c, i) => ({ c, i })).filter(({ c, i }, k, arr) => (i === 0 || c.slice(0, 4) !== cols[i - 1].slice(0, 4)) && (k === arr.length - 1 || (arr[k + 1].i - i) * cw > 30))
  const sc = useRef<HTMLDivElement>(null)
  useEffect(() => { if (sc.current) sc.current.scrollLeft = sc.current.scrollWidth }, [w, cols.length, rows.length])
  return (
    <div className="chart" ref={box} style={{ position: 'relative' }}>
      {w > 0 && <div className="heat">
        <div className="heat-labels" style={{ width: lw, paddingTop: top }}>
          {rows.map((r, i) => <button key={r.name} className="heat-label" style={{ height: rowH }} onClick={() => onOpen(r.name)} onKeyDown={(e) => onKey(e, i)} onBlur={() => setTip(null)}
            aria-label={`${r.name}. Open sector detail. Left and right arrow keys read values by fortnight.`} title={r.name}>{r.name}</button>)}
        </div>
        <div className="heat-scroll" ref={sc}>
          <svg width={Math.max(gw, 10)} height={top + rows.length * rowH} role="img" aria-label="Heatmap of net investment by sector (rows) and fortnight (columns). Blue is net inflow, orange is net outflow." onPointerMove={onMove} onPointerLeave={() => setTip(null)}
            onClick={(e) => { const b = e.currentTarget.getBoundingClientRect(), r = Math.floor((e.clientY - b.top - top) / rowH); if (r >= 0 && r < rows.length) onOpen(rows[r].name) }}>
            {ticks.map(({ c, i }) => <text key={c} x={i * cw} y={14} className="axis">{c.slice(0, 4)}</text>)}
            {rows.map((r, ri) => <g key={r.name} transform={`translate(0,${top + ri * rowH})`}>{r.values.map((v, ci) => <rect key={ci} x={ci * cw} width={cw} height={rowH - 1} fill={v == null ? 'transparent' : colr(v)} stroke={v == null ? 'var(--line)' : 'none'} strokeWidth={0.5} strokeDasharray={v == null ? '2 2' : undefined} />)}</g>)}
            {cur2 && <rect x={cur2.c * cw} y={top + cur2.r * rowH} width={cw} height={rowH - 1} fill="none" stroke="var(--fg)" strokeWidth={2} />}
          </svg>
        </div>
      </div>}
      <Tip tip={tip} boxW={w} />
      <div className="sr-only" aria-live="polite">{srText(tip)}</div>
    </div>
  )
}
export function HeatLegend({ cur, dark }: { cur: Cur; dark: boolean }) {
  const neutral = dark ? '#2b303b' : '#f3f4f6'
  return <div className="heatlegend" aria-hidden="true"><span>Net outflow</span><i style={{ background: `linear-gradient(90deg, ${NEG}, ${neutral}, ${POS})` }} /><span>Net inflow</span><span className="muted">(colour scale compressed; clipped at the 97th percentile · {unitLabel(cur)}) · dashed = no data</span></div>
}
export const Card = ({ title, sub, children, id }: { title: string; sub?: string; children: ReactNode; id?: string }) => (
  <section className="card" aria-labelledby={id}><h3 id={id}>{title}</h3>{sub && <p className="sub">{sub}</p>}{children}</section>
)
export { useEffect }
