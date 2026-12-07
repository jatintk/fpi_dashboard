import { useEffect, useMemo, useState } from 'react'
import { BREAKDOWN, BSE_FROM, idxLabel, indexFor, indexReturn, indexSectors, rebased, GRAND, SEGS, allPickable, asPts, dates, mainSectors, meta, monthly, periods, rangeIdx, sectorByName, sectors, segIdx, series, toCsv, type Seg, type Pt } from './data'
import { Card, CAT, DivBars, FlowLegend, HeatLegend, Heatmap, Legend, TimeChart, Treemap, type S } from './charts'
import { compact, dateLabel, full, monthLabel, pct, signed, unitLabel, type Cur } from './fmt'
import Deciles from './Deciles'
import report from '../data/validation_report.json'

interface F { a: number; b: number; cur: Cur; seg: Seg; dark: boolean }
const PAGES = [['overview', 'Overview'], ['trends', 'Trends'], ['heatmap', 'Sector heatmap'], ['sector', 'Sector detail'], ['compare', 'Compare'], ['deciles', 'Cap deciles'], ['about', 'About']] as const
const N = periods.length
const segLabel = (s: Seg) => SEGS.find((x) => x.id === s)!.label
const cumulative = (v: (number | null)[]) => { let c = 0; return v.map((x) => (x == null ? (c || null) : (c += x))) }

function useHash(): [string[], (h: string) => void] {
  const get = () => location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent)
  const [h, setH] = useState(get())
  useEffect(() => { const f = () => setH(get()); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f) }, [])
  return [h, (x) => { location.hash = '#/' + x }]
}

export default function App() {
  const [route, go] = useHash()
  const page = (PAGES.find((p) => p[0] === route[0]) ?? PAGES[0])[0]
  const [dark, setDark] = useState(document.documentElement.dataset.theme === 'dark')
  const [cur, setCur] = useState<Cur>('inr')
  const [seg, setSeg] = useState<Seg>('all')
  const [[a, b], setRange] = useState<[number, number]>([0, N - 1])
  useEffect(() => { document.documentElement.dataset.theme = dark ? 'dark' : 'light'; try { localStorage.setItem('fpi-theme', dark ? 'dark' : 'light') } catch { /* ignore */ } }, [dark])
  const f: F = { a, b, cur, seg, dark }
  const openSector = (n: string) => go('sector/' + encodeURIComponent(n))
  const download = () => {
    const url = URL.createObjectURL(new Blob([toCsv(a, b, cur, seg)], { type: 'text/csv' }))
    const el = document.createElement('a'); el.href = url; el.download = `fpi_sector_${periods[a]}_${periods[b]}_${cur}_${seg}.csv`; el.click(); URL.revokeObjectURL(url)
  }
  return (
    <>
      <a href="#main" className="skip">Skip to content</a>
      <header className="top">
        <div className="brand"><h1>India FPI sector flows</h1><span className="muted">NSDL fortnightly sector-wise data · {dateLabel(periods[0])} – {dateLabel(periods[N - 1])}</span></div>
        <nav aria-label="Pages">{PAGES.map(([id, label]) => <a key={id} href={'#/' + id} aria-current={page === id ? 'page' : undefined}>{label}</a>)}</nav>
      </header>
      <div className="controls" role="group" aria-label="Global filters">
        {page !== 'deciles' && <>
        <div className="ctl range">
          <label>From <b>{dateLabel(periods[a])}</b><input type="range" min={0} max={N - 1} value={a} aria-label="Range start" onChange={(e) => { const v = +e.target.value; setRange([Math.min(v, b), b]) }} /></label>
          <label>To <b>{dateLabel(periods[b])}</b><input type="range" min={0} max={N - 1} value={b} aria-label="Range end" onChange={(e) => { const v = +e.target.value; setRange([a, Math.max(v, a)]) }} /></label>
        </div>
        <div className="ctl"><span id="cur-l">Currency</span>
          <div className="seg" role="group" aria-labelledby="cur-l">{(['inr', 'usd'] as Cur[]).map((c) => <button key={c} aria-pressed={cur === c} onClick={() => setCur(c)}>{unitLabel(c)}</button>)}</div></div>
        <label className="ctl">Segment
          <select value={seg} onChange={(e) => setSeg(e.target.value as Seg)}>{SEGS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select></label>
        <button className="btn" onClick={download}>Download CSV</button>
        </>}
        <button className="btn" aria-pressed={dark} onClick={() => setDark(!dark)}>{dark ? '☀ Light' : '☾ Dark'}</button>
      </div>
      <main id="main" tabIndex={-1}>
        {page === 'overview' && <Overview f={f} open={openSector} />}
        {page === 'trends' && <Trends f={f} />}
        {page === 'heatmap' && <HeatPage f={f} open={openSector} />}
        {page === 'sector' && <SectorPage f={f} name={route[1]} go={go} />}
        {page === 'compare' && <Compare f={f} />}
        {page === 'deciles' && <Deciles />}
        {page === 'about' && <About />}
      </main>
      <footer>Source: NSDL FPI Monitor · Data last refreshed {dateLabel(meta.last_updated.slice(0, 10))} · Units: {unitLabel(cur)} · Segment filter: {segLabel(seg)}</footer>
    </>
  )
}

// ---------- shared helpers ----------
const lastWith = (vals: (number | null)[], a: number, b: number) => { for (let i = b; i >= a; i--) if (vals[i] != null) return i; return -1 }
const prevWith = (vals: (number | null)[], i: number) => { for (let k = i - 1; k >= 0; k--) if (vals[k] != null) return k; return -1 }

function Kpi({ label, v, pv, cur, note }: { label: string; v: number | null; pv: number | null; cur: Cur; note: string }) {
  const d = v != null && pv != null ? v - pv : null
  return (
    <div className="kpi"><div className="kpi-l">{label}</div><div className="kpi-v" title={full(v, cur)}>{compact(v, cur)}</div>
      <div className="kpi-d">{d == null ? 'no comparison' : <><span className={d >= 0 ? 'up' : 'down'}>{d >= 0 ? '▲' : '▼'} {compact(Math.abs(d), cur)}</span> {note}{pv !== 0 && pv != null && label.includes('AUC') ? ` (${signed(pct(d / Math.abs(pv)), d)})` : ''}</>}</div>
    </div>)
}

// ---------- 6-month ranking ----------
const winIdx = (end: number, fromM: number, toM: number) => {
  const lo = new Date(dates[end]); lo.setUTCMonth(lo.getUTCMonth() - fromM)
  const hi = new Date(dates[end]); hi.setUTCMonth(hi.getUTCMonth() - toM)
  return rangeIdx(0, end).filter((i) => dates[i] > lo && dates[i] <= hi)
}
function Ranking({ f, sel, open }: { f: F; sel: number; open: (n: string) => void }) {
  const [by, setBy] = useState<'net' | 'pct'>('net')
  const g = segIdx(f.seg)
  const cur6 = winIdx(sel, 6, 0), prev6 = winIdx(sel, 12, 6)
  const gt = series('net', f.cur, GRAND, 5)
  const have = cur6.filter((i) => gt[i] != null).length
  const openIdx = (() => { for (let i = (cur6[0] ?? sel) - 1; i >= 0; i--) if (series('auc', f.cur, GRAND, 5)[i] != null) return i; return -1 })()
  const calc = (name: string, win: number[], base: number) => {
    const v = series('net', f.cur, name, g); const got = win.filter((i) => v[i] != null)
    if (!got.length) return null
    const net = got.reduce((a, i) => a + v[i]!, 0), a0 = base >= 0 ? series('auc', f.cur, name, g)[base] : null
    return { net, n: got.length, pct: a0 ? net / a0 : null }
  }
  const prevBase = (() => { for (let i = (prev6[0] ?? 0) - 1; i >= 0; i--) if (series('auc', f.cur, GRAND, 5)[i] != null) return i; return -1 })()
  const key = (r: { net: number; pct: number | null } | null) => (r == null ? null : by === 'net' ? r.net : r.pct)
  const rank = (win: number[], base: number) => {
    const r = mainSectors.map((s) => ({ name: s.name, r: calc(s.name, win, base) })).filter((x) => key(x.r) != null)
    r.sort((a, b) => key(b.r)! - key(a.r)!); return r
  }
  const now = rank(cur6, openIdx), before = new Map(rank(prev6, prevBase).map((x, i) => [x.name, i + 1]))
  const maxAbs = Math.max(1, ...now.map((x) => Math.abs(key(x.r)!)))
  const nPos = now.filter((x) => key(x.r)! > 0).length
  if (!cur6.length || !now.length) return null
  return (
    <Card id="c-rank" title={`6-month sector ranking — ${dateLabel(periods[cur6[0]])} to ${dateLabel(periods[sel])}`}
      sub={`Sum of net investment over the last 6 months, ${segLabel(f.seg)}, ${unitLabel(f.cur)}. Rank 1 = most preferred by FPIs; the last rank = most sold. Movement is vs the prior 6 months.`}>
      <div className="seg" role="group" aria-label="Rank by">{([['net', 'Net investment'], ['pct', '% of opening AUC']] as const).map(([k, l]) => <button key={k} aria-pressed={by === k} onClick={() => setBy(k)}>{l}</button>)}</div>
      {have < 12 && <p className="note" role="note">Only {have} of about 12 fortnights in this window have data (NSDL did not publish the rest; see About). Sums cover available fortnights only.</p>}
      <div className="tablewrap"><table className="rank"><thead><tr><th>Rank</th><th>Sector</th><th>Verdict</th><th className="bar-h">{by === 'net' ? 'Net investment (6m)' : 'Net / opening AUC'}</th><th>Fortnights</th><th>Index 6m</th><th>vs prior 6m</th></tr></thead><tbody>
        {now.map((x, i) => { const v = key(x.r)!, pr = before.get(x.name), mv = pr == null ? null : pr - (i + 1)
          return <tr key={x.name}><td>{i + 1}</td><th scope="row"><button className="linkbtn" onClick={() => open(x.name)}>{x.name}</button></th>
            <td><span className={'badge ' + (v >= 0 ? (i < 5 ? 'pref' : 'mild') : (i >= now.length - 5 ? 'rel' : 'mildneg'))}>{v >= 0 ? (i < 5 ? 'Preferred' : 'Net bought') : (i >= now.length - 5 ? 'Released' : 'Net sold')}</span></td>
            <td><div className="bar-c"><div className="bar-w"><div className="bar-f" style={{ width: `${(Math.abs(v) / maxAbs) * 50}%`, background: v >= 0 ? 'var(--pos)' : 'var(--neg)', [v >= 0 ? 'left' : 'right']: '50%' } as React.CSSProperties} /></div><span>{by === 'net' ? compact(x.r!.net, f.cur) : pct(x.r!.pct!)}</span></div></td>
            <td>{x.r!.n}</td><td>{(() => { const r = indexFor(x.name) ? indexReturn(x.name, openIdx, sel) : null; return r == null ? '—' : <span title={idxLabel(indexFor(x.name)!)}>{r >= 0 ? '+' : '−'}{(Math.abs(r) * 100).toFixed(1)}%</span> })()}</td><td>{mv == null ? '—' : mv === 0 ? '=' : mv > 0 ? `▲ ${mv}` : `▼ ${-mv}`}{pr != null && <span className="muted"> (was {pr})</span>}</td></tr> })}
      </tbody></table></div>
      <p className="muted small">{nPos} of {now.length} sectors were net bought. “Preferred” = top 5 net-bought, “Released” = bottom 5 net-sold. Net investment is dominated by the largest sectors; the % of opening AUC view adjusts for size. Net investment excludes price moves. “Index 6m” is the price change of the matching sector index over the same window (— where no index is loaded).</p>
    </Card>)
}

function Overview({ f, open }: { f: F; open: (n: string) => void }) {
  const g = segIdx(f.seg)
  const gt = series('net', f.cur, GRAND, 5)
  const def = lastWith(gt, f.a, f.b)
  const [selR, setSel] = useState<number | null>(null)
  const sel = selR != null && selR >= f.a && selR <= f.b ? selR : def
  const prev = prevWith(gt, sel)
  const gauc = series('auc', f.cur, GRAND, 5)
  const opts = rangeIdx(f.a, f.b).filter((i) => gt[i] != null || gauc[i] != null).reverse()
  const kp = (m: 'net' | 'auc', gi: number) => { const s = series(m, f.cur, GRAND, gi); return [s[sel] ?? null, prev >= 0 ? s[prev] ?? null : null] as const }
  const items = useMemo(() => mainSectors.map((s) => ({ name: s.name, net: series('net', f.cur, s.name, g)[sel], auc: series('auc', f.cur, s.name, g)[sel] })), [f.cur, g, sel])
  const bars = items.filter((i) => i.net != null).map((i) => ({ name: i.name, value: i.net! }))
  const tm = items.filter((i) => i.auc != null && i.auc > 0).map((i) => ({ name: i.name, auc: i.auc!, net: i.net }))
  const note = `vs ${prev >= 0 ? dateLabel(periods[prev]) : '—'}`
  if (sel < 0) return <p>No data in the selected range.</p>
  return (
    <>
      <div className="pagehead"><h2>Overview</h2>
        <label className="ctl">Fortnight ending <select value={sel} onChange={(e) => setSel(+e.target.value)}>{opts.map((i) => <option key={i} value={i}>{dateLabel(periods[i])}</option>)}</select></label></div>
      <div className="kpis" role="list">
        <Kpi label="Total net investment" {...(([v, pv]) => ({ v, pv }))(kp('net', 5))} cur={f.cur} note={note} />
        <Kpi label="Equity net investment" {...(([v, pv]) => ({ v, pv }))(kp('net', 0))} cur={f.cur} note={note} />
        <Kpi label="Debt net investment" {...(([v, pv]) => ({ v, pv }))(kp('net', 1))} cur={f.cur} note={note} />
        <Kpi label="Total AUC" {...(([v, pv]) => ({ v, pv }))(kp('auc', 5))} cur={f.cur} note={note} />
      </div>
      <p className="muted small">Tiles always show all-sector totals; charts below follow the segment filter ({segLabel(f.seg)}). Net investment in recent fortnights is dominated by the “Others” category.</p>
      <Ranking f={f} sel={sel} open={open} />
      <Card id="c-bars" title={`Net investment by sector — fortnight ending ${dateLabel(periods[sel])}`} sub={`${segLabel(f.seg)} · ${unitLabel(f.cur)} · click a bar to open the sector`}>
        <FlowLegend />
        <DivBars items={bars} cur={f.cur} onOpen={open} aria={`Net investment by sector in ${unitLabel(f.cur)}, fortnight ending ${periods[sel]}`} />
      </Card>
      <Card id="c-tm" title="Assets under custody (AUC) by sector" sub={`Area = AUC; colour = direction and relative size of the fortnight's net flow (${unitLabel(f.cur)}, ${segLabel(f.seg)})`}>
        <FlowLegend /><Treemap items={tm} cur={f.cur} onOpen={open} />
      </Card>
    </>)
}

// ---------- Trends ----------
function Trends({ f }: { f: F }) {
  const [agg, setAgg] = useState<'fortnight' | 'month'>('fortnight')
  const [picked, setPicked] = useState<string[]>(mainSectors.slice(0, 4).map((s) => s.name))
  const [q, setQ] = useState('')
  const g = segIdx(f.seg), idxs = rangeIdx(f.a, f.b)
  const build = (name: string) => {
    const vals = series('net', f.cur, name, g)
    const pts: Pt[] = agg === 'month' ? monthly('net', idxs, vals) : asPts(idxs, vals)
    return pts
  }
  const heads = (pts: Pt[]) => pts.map((p) => (agg === 'month' ? `${monthLabel(p.date)}${p.n < 2 ? ' (partial: ' + p.n + ' of 2 fortnights)' : ''}` : `Fortnight ending ${dateLabel(p.date)}`))
  const gp = build(GRAND)
  const missing = idxs.length ? meta.missing_fortnights.filter((m) => m.period_end >= periods[f.a] && m.period_end <= periods[f.b]).length : 0
  const vals = gp.map((p) => p.v)
  const tog = (n: string) => setPicked((p) => (p.includes(n) ? p.filter((x) => x !== n) : [...p, n]))
  const list = allPickable.filter((s) => s.name.toLowerCase().includes(q.toLowerCase()))
  return (
    <>
      <div className="pagehead"><h2>Trends</h2>
        <div className="ctl"><span id="agg-l">Aggregation</span><div className="seg" role="group" aria-labelledby="agg-l">
          {(['fortnight', 'month'] as const).map((m) => <button key={m} aria-pressed={agg === m} onClick={() => setAgg(m)}>{m === 'month' ? 'Monthly' : 'Fortnightly'}</button>)}</div></div></div>
      <Card id="t-total" title={`Total net investment — ${agg === 'month' ? 'monthly' : 'fortnightly'}, with cumulative line`} sub={`All sectors · ${segLabel(f.seg)} · ${unitLabel(f.cur)}. Cumulative covers available fortnights only${missing ? ` (${missing} fortnights in this range have no data, see About)` : ''}.`}>
        <FlowLegend />
        <TimeChart pts={gp.map((p) => p.d)} heads={heads(gp)} cur={f.cur} breakDate={BSE_FROM} rightUnit={`Cumulative ${unitLabel(f.cur)}`} aria={`Net investment over time in ${unitLabel(f.cur)} with cumulative line`}
          series={[{ key: 'net', label: 'Net investment', kind: 'bar', signColor: true, values: vals }, { key: 'cum', label: 'Cumulative', color: '#6b4fbb', kind: 'line', axis: 'right', values: cumulative(vals) }]} hideLegend />
        <Legend items={[{ label: 'Cumulative (right axis)', color: '#6b4fbb' }]} />
      </Card>
      <Card id="t-sectors" title="Sectors — small multiples" sub="Pick any number of sectors; each panel shows net investment with its own scale.">
        <div className="picker">
          <input type="search" placeholder="Search sectors…" aria-label="Search sectors" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="chips" role="group" aria-label="Selected sectors">{picked.map((n) => <button key={n} className="chip on" onClick={() => tog(n)} aria-label={`Remove ${n}`}>{n} ✕</button>)}
            {picked.length > 0 && <button className="chip" onClick={() => setPicked([])}>Clear</button>}</div>
          <div className="options" role="group" aria-label="Available sectors">{list.map((s) => <label key={s.name}><input type="checkbox" checked={picked.includes(s.name)} onChange={() => tog(s.name)} />{s.sub ? '↳ ' : ''}{s.name}</label>)}</div>
        </div>
        <div className="grid-sm">
          {picked.map((n) => { const p = build(n); const ix = indexFor(n); const rb = ix ? rebased(n, p.map((x) => periods.indexOf(x.date))) : null
            const ss: S[] = [{ key: 'n', label: 'Net investment', kind: 'bar', signColor: true, values: p.map((x) => x.v) }]
            if (ix && rb) ss.push({ key: 'ix', label: `${ix.index} (start = 100)`, color: '#7b3fa0', kind: 'line', axis: 'right', values: rb, fmtv: (v) => v.toFixed(1) })
            return (
            <div key={n} className="mini"><h4>{n}</h4>{ix && <p className="muted small idxnote">Line: {idxLabel(ix)}, rebased to 100, right axis</p>}
              <TimeChart pts={p.map((x) => x.d)} heads={heads(p)} cur={f.cur} height={170} breakDate={BSE_FROM} aria={`Net investment${ix ? ' and ' + ix.index : ''} for ${n}`} hideLegend rightUnit="Index" series={ss} /></div>) })}
          {picked.length === 0 && <p className="muted">No sectors selected.</p>}
        </div>
      </Card>
    </>)
}

// ---------- Heatmap ----------
function HeatPage({ f, open }: { f: F; open: (n: string) => void }) {
  const g = segIdx(f.seg), idxs = rangeIdx(f.a, f.b)
  const rows = mainSectors.map((s) => ({ name: s.name, values: idxs.map((i) => series('net', f.cur, s.name, g)[i]) })).filter((r) => r.values.some((v) => v != null))
  return (
    <>
      <div className="pagehead"><h2>Sector heatmap</h2></div>
      <Card id="h" title="Net investment by sector and fortnight" sub={`${segLabel(f.seg)} · ${unitLabel(f.cur)} · hover for exact values, click a row (or press Enter on its label) to open the sector. Use ← → on a focused label to read values by keyboard.`}>
        <HeatLegend cur={f.cur} dark={f.dark} />
        <Heatmap rows={rows} cols={idxs.map((i) => periods[i])} cur={f.cur} dark={f.dark} onOpen={open} headFor={(c) => `Fortnight ending ${dateLabel(periods[idxs[c]])}`} />
        <p className="muted small">Sectors before {dateLabel(BSE_FROM)} use NSDL's earlier classification; only sectors with matching names are connected across the change.</p>
      </Card>
    </>)
}

// ---------- Sector detail ----------
const share = (name: string, f: F, g: number) => { const s = series('auc', f.cur, name, g), t = series('auc', f.cur, GRAND, g); return s.map((v, i) => (v != null && t[i] ? v / t[i]! : null)) }
function SectorPage({ f, name, go }: { f: F; name?: string; go: (h: string) => void }) {
  const [bm, setBm] = useState<'auc' | 'net'>('auc')
  const nm = name && sectorByName(name) ? name : mainSectors[0].name
  const g = segIdx(f.seg), idxs = rangeIdx(f.a, f.b)
  const pts = idxs.map((i) => dates[i]), heads = idxs.map((i) => dateLabel(periods[i]))
  const pick = (v: (number | null)[]) => idxs.map((i) => v[i])
  const sh = pick(share(nm, f, g))
  const ix = indexFor(nm), rb = ix ? rebased(nm, idxs) : null
  return (
    <>
      <div className="pagehead"><h2>Sector detail</h2>
        <label className="ctl">Sector <select value={nm} onChange={(e) => go('sector/' + encodeURIComponent(e.target.value))}>
          {allPickable.map((s) => <option key={s.name} value={s.name}>{s.sub ? '↳ ' : ''}{s.name}</option>)}</select></label></div>
      <h3 className="big">{nm}</h3>
      {sectorByName(nm)!.schemes.length === 1 && <p className="note" role="note">{sectorByName(nm)!.schemes[0] === 'legacy' ? `“${nm}” exists only in NSDL's pre-${dateLabel(BSE_FROM)} classification, so its history ends there.` : `“${nm}” exists only in the BSE classification used from ${dateLabel(BSE_FROM)}; no data under this name before that.`}</p>}
      <div className="two">
        <Card id="s1" title="Assets under custody" sub={`${segLabel(f.seg)} · ${unitLabel(f.cur)}`}>
          <TimeChart pts={pts} heads={heads} cur={f.cur} breakDate={BSE_FROM} aria={`AUC over time for ${nm}`} hideLegend series={[{ key: 'a', label: 'AUC', color: CAT[0], kind: 'area', values: pick(series('auc', f.cur, nm, g)) }, { key: 'a2', label: 'AUC', color: CAT[0], kind: 'line', values: pick(series('auc', f.cur, nm, g)) }]} /></Card>
        <Card id="s2" title="Net investment" sub={`${segLabel(f.seg)} · ${unitLabel(f.cur)}`}><FlowLegend />
          <TimeChart pts={pts} heads={heads} cur={f.cur} breakDate={BSE_FROM} aria={`Net investment over time for ${nm}`} hideLegend rightUnit="Index" series={[{ key: 'n', label: 'Net investment', kind: 'bar', signColor: true, values: pick(series('net', f.cur, nm, g)) }, ...(rb ? [{ key: 'ix', label: `${ix!.index} (start = 100)`, color: '#7b3fa0', kind: 'line' as const, axis: 'right' as const, values: rb, fmtv: (v: number) => v.toFixed(1) }] : [])]} />{ix && <p className="muted small">Line: {idxLabel(ix)}, rebased to 100 at the start of the selected range (right axis).</p>}</Card>
        <Card id="s3" title="Segment breakdown" sub={`Equity, debt, hybrid, mutual funds and AIF · ${unitLabel(f.cur)} · segments added over time (see About)`}>
          <div className="seg" role="group" aria-label="Breakdown measure">{(['auc', 'net'] as const).map((m) => <button key={m} aria-pressed={bm === m} onClick={() => setBm(m)}>{m === 'auc' ? 'AUC' : 'Net investment'}</button>)}</div>
          <TimeChart pts={pts} heads={heads} cur={f.cur} stack breakDate={BSE_FROM} aria={`${bm === 'auc' ? 'AUC' : 'Net investment'} by segment for ${nm}`}
            series={BREAKDOWN.map((k, i) => ({ key: k, label: SEGS.find((s) => s.id === k)!.label, color: CAT[i], kind: 'bar' as const, values: pick(series(bm, f.cur, nm, SEGS.find((s) => s.id === k)!.idx)) }))} /></Card>
        <Card id="s4" title="Share of total AUC" sub={`${nm} as % of all-sector AUC (${segLabel(f.seg)})`}>
          <TimeChart pts={pts} heads={heads} cur={f.cur} breakDate={BSE_FROM} aria={`Share of total AUC for ${nm}`} hideLegend leftUnit="% of total AUC" fmtTick={(v) => (v * 100).toFixed(1) + '%'}
            series={[{ key: 'sh', label: 'Share of AUC', color: CAT[2], kind: 'line', values: sh, fmtv: pct }]} /></Card>
      </div>
    </>)
}

// ---------- Compare ----------
function Compare({ f }: { f: F }) {
  const [picked, setPicked] = useState<string[]>(mainSectors.slice(0, 3).map((s) => s.name))
  const g = segIdx(f.seg), idxs = rangeIdx(f.a, f.b)
  const pts = idxs.map((i) => dates[i]), heads = idxs.map((i) => dateLabel(periods[i]))
  const tog = (n: string) => setPicked((p) => (p.includes(n) ? p.filter((x) => x !== n) : p.length < 4 ? [...p, n] : p))
  const mk = (fn: (n: string) => (number | null)[], fmtv?: (v: number) => string): S[] => picked.map((n, i) => ({ key: n, label: n, color: CAT[i], kind: 'line' as const, values: fn(n), fmtv }))
  const pick = (v: (number | null)[]) => idxs.map((i) => v[i])
  const T = (title: string, s: S[], extra: object = {}) => <Card id={'cmp-' + title} title={title} sub={`${segLabel(f.seg)} · ${extra && (extra as any).leftUnit ? '' : unitLabel(f.cur)}`}><TimeChart pts={pts} heads={heads} cur={f.cur} aria={`${title}: ${picked.join(', ')}`} breakDate={BSE_FROM} series={s} {...extra} /></Card>
  return (
    <>
      <div className="pagehead"><h2>Compare sectors</h2></div>
      <div className="picker"><p className="small muted">Choose 2–4 sectors ({picked.length} selected).</p>
        <div className="options" role="group" aria-label="Sectors to compare">{allPickable.map((s) => <label key={s.name}><input type="checkbox" checked={picked.includes(s.name)} disabled={!picked.includes(s.name) && picked.length >= 4} onChange={() => tog(s.name)} />{s.sub ? '↳ ' : ''}{s.name}</label>)}</div></div>
      {picked.length < 2 ? <p>Select at least two sectors.</p> : <>
        <div className="two">
          {T('AUC', mk((n) => pick(series('auc', f.cur, n, g))))}
          {T('Net investment', mk((n) => pick(series('net', f.cur, n, g))))}
          {T('Cumulative net investment', mk((n) => cumulative(pick(series('net', f.cur, n, g)))))}
          {T('Share of total AUC', mk((n) => pick(share(n, f, g)), pct), { leftUnit: '% of total AUC', fmtTick: (v: number) => (v * 100).toFixed(1) + '%' })}
        </div>
        <Card id="cmp-t" title="Summary" sub={`Within the selected range · ${unitLabel(f.cur)}`}>
          <div className="tablewrap"><table><thead><tr><th>Sector</th><th>Latest AUC</th><th>Cumulative net investment</th><th>Share of total AUC (latest)</th></tr></thead><tbody>
            {picked.map((n, i) => { const au = series('auc', f.cur, n, g), li = lastWith(au, f.a, f.b), net = pick(series('net', f.cur, n, g)).reduce<number>((s, v) => s + (v ?? 0), 0), shv = share(n, f, g)[li]
              return <tr key={n}><th scope="row"><i className="dot" style={{ background: CAT[i] }} />{n}</th><td>{li >= 0 ? full(au[li], f.cur) : 'n/a'}</td><td>{full(net, f.cur)}</td><td>{shv != null ? pct(shv) : 'n/a'}</td></tr> })}
          </tbody></table></div></Card>
      </>}
    </>)
}

// ---------- About ----------
function About() {
  const rep = report as unknown as { counts: Record<string, number>; spot_checks: { label: string; expected: number; got: number; ok: boolean }[]; issues: Record<string, any[]> }
  const names = new Map<string, Set<string>>()
  sectors.forEach((s) => names.set(s.name, new Set(s.schemes)))
  const legacyOnly = [...names].filter(([, v]) => v.size === 1 && v.has('legacy')).map(([k]) => k)
  const newOnly = [...names].filter(([, v]) => v.size === 1 && v.has('bse24')).map(([k]) => k)
  const fx = Object.entries(meta.fx_rbi_end_of_period).slice(-6)
  const gaps = meta.missing_fortnights
  return (
    <article className="prose">
      <h2>About &amp; methodology</h2>
      <p><b>Source.</b> <a href="https://www.fpi.nsdl.co.in/web/StaticReports/Fortnightly_Sector_wise_FII_Investment_Data/FIIInvestSector_Nov152026.html" target="_blank" rel="noreferrer">NSDL FPI Monitor — fortnightly sector-wise FPI investment</a> (one static page per fortnight). Pages were scraped, cached and parsed into tidy rows; every chart reads from the processed JSON. <b>Data last updated: {dateLabel(meta.last_updated.slice(0, 10))}</b> · latest fortnight in the data: {dateLabel(meta.latest_page)} · {meta.pages_parsed} pages parsed, covering {dateLabel(meta.date_range[0])} to {dateLabel(meta.date_range[1])}.</p>
      <h3>How the figures are defined</h3>
      <ul>
        <li>Each page shows four blocks: AUC at the start of the fortnight, net investment in the previous fortnight, net investment in the current fortnight, and AUC at the end. <b>Net investment</b> is the flow during a fortnight; <b>AUC</b> is assets under custody at period end. AUC changes by more than net investment because of price movements.</li>
        <li>Because each page repeats the previous fortnight, one canonical value is kept per period: the figure from the page <i>published for that period</i>; if that page is missing, the repeat on the next page is used.</li>
        <li>Segments: Equity, Debt (general limit + VRR + FAR), Hybrid, Mutual Funds (equity, debt, hybrid, solution-oriented, other) and AIF. The “All” total is the figure NSDL publishes as Total.</li>
        <li><b>Segments added over time:</b> Debt VRR from 30 Apr 2020. Debt-FAR, Mutual Funds and AIF AUC from 31 Aug 2024; their net investment from 15 Sep 2024. Earlier values are blank (null), not zero, and the Mutual Funds / AIF segments are therefore empty before then.</li>
        <li><b>Sector classification:</b> from 30 Apr 2022 NSDL uses the BSE common industry classification (24 sector rows). Earlier pages use a different, hierarchical list (about 45 rows with parent and sub-sector rows). Sectors are matched across the change by <b>exact name only</b>; a vertical line marks the break in the charts. Legacy-only names: {legacyOnly.join(', ')}. New-only names: {newOnly.join(', ')}. Even identically named sectors may have changed composition.</li>
        <li><b>Currency.</b> USD Mn figures are NSDL's own conversion using the RBI reference rate at the <i>end</i> of each period (not the daily rate), so USD series are not exactly the INR series divided by a constant rate. Recent rates: {fx.map(([k, v]) => `${k}: ${v}`).join(' · ')}.</li>
        <li>Recent net investment is dominated by the “Others” category, which holds issuers outside the ~4,800 BSE-classified issuers (mostly debt instruments of unlisted entities).</li>
      </ul>
      <h3>Sector indices</h3>
      <p>Where a matching sector index is loaded, it is drawn beside the sector's net investment (rebased to 100) and its 6-month change is shown in the ranking. Indices come from BSE (default) and NSE (to fill gaps) history files, matched to NSDL sectors by the mapping in <code>data/indices/sector_index_mapping.csv</code>; several are partial matches and many sectors have none. {indexSectors.length ? <>Loaded now: {indexSectors.map((n) => `${n} → ${indexFor(n)!.index}`).join('; ')}.</> : <>No index files are loaded in this build.</>} Index series are price levels as downloaded; confirm BSE / NSE terms before redistributing them.</p>
      <h3>Cap deciles page</h3>
      <p>The NSDL sector reports have no market-cap split. The <i>Cap deciles</i> page instead uses NSE's India Ownership Tracker (June 2026 edition, Tables 20–22): FPI <b>holdings</b> by market-cap decile of NSE-listed companies, quarterly from June 2022. It is holdings, not flows, so quarter-on-quarter changes include price moves. Decile 1 is roughly the largest 250 companies; deciles do not correspond to SEBI large/mid/small categories, and SME companies are not covered.</p>
      <h3>Missing fortnights</h3>
      <p>NSDL has no page for {gaps.length} fortnight-ends between {dateLabel(meta.date_range[0])} and {dateLabel(meta.date_range[1])} (the page returns an error, or does not exist). Coverage before September 2020 is only two isolated pages (15 May 2019 and 31 May 2020, plus the periods they repeat); continuous data starts in September 2020. Also missing: June–August 2021, June–July of 2022, 2024 and 2025, and June 2026. When the <i>following</i> page exists, it repeats the missing period, so those periods are still shown (marked below); the rest are real gaps in the charts.</p>
      <details><summary>List of {gaps.length} fortnight-ends without a published page</summary>
        <div className="tablewrap"><table><thead><tr><th>Period end</th><th>Net investment recovered</th><th>AUC recovered</th></tr></thead><tbody>
          {gaps.map((m) => <tr key={m.period_end}><td>{dateLabel(m.period_end)}</td><td>{m.net_investment ? 'yes (from next page)' : 'no'}</td><td>{m.auc ? 'yes (from next page)' : 'no'}</td></tr>)}</tbody></table></div></details>
      <h3>Data quality checks</h3>
      <ul>
        {rep.spot_checks.map((s) => <li key={s.label}>{s.ok ? '✔' : '✘'} {s.label}: {s.got.toLocaleString('en-IN')} (expected {s.expected.toLocaleString('en-IN')})</li>)}
        <li>Segment sums vs published total (±1 INR): {rep.counts.segments_vs_total} rows outside tolerance, all arising in NSDL's published figures (e.g. 2022-05, 2022-10, 2022-11).</li>
        <li>Sector rows vs Grand Total: {rep.counts.sectors_vs_grand_total} blocks differ by more than rounding in the published data (Oct 2022, Dec 2022, Jan 2023).</li>
        <li>Overlap consistency: {rep.counts.dedup_conflicts} cells where a repeated figure differs from the original (NSDL revisions or typos, mostly Nov 2021 and Jul–Nov 2023). The original page's figure is shown.</li>
      </ul>
    </article>)
}
