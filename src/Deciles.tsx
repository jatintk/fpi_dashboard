import { useState } from 'react'
import dec from '../data/ownership_deciles.json'
import { Card, CAT, TimeChart, type S } from './charts'
import { dateLabel } from './fmt'

type Tbl = Record<string, number[]>
const D = dec as unknown as { source: string; report: string; quarters: string[]; held_inr_lakh_cr: Tbl; share_of_fpi_portfolio_pct: Tbl; universe_mcap_inr_lakh_cr: Tbl; held_inr_lakh_cr_total: number[]; universe_mcap_inr_lakh_cr_total: number[] }
const Q = D.quarters, NQ = Q.length
const GROUPS: { label: string; ids: number[] }[] = [
  { label: 'Decile 1 (largest)', ids: [1] }, { label: 'Decile 2', ids: [2] }, { label: 'Decile 3', ids: [3] }, { label: 'Deciles 4–10 (smallest)', ids: [4, 5, 6, 7, 8, 9, 10] },
]
const sum = (t: Tbl, ids: number[], q: number) => ids.reduce((s, d) => s + t[d][q], 0)
const lc = (v: number) => `₹${v.toFixed(1)} L Cr`
const pc = (v: number) => `${v.toFixed(1)}%`
const pp = (v: number) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(1)} pp`
const pts = Q.map((q) => new Date(q + 'T00:00:00Z'))
const heads = Q.map((q) => `Quarter ending ${dateLabel(q)}`)
const decileNote = 'Decile 1 ≈ the largest ~10% of NSE-listed companies by market cap (roughly the top 250), so it spans SEBI large caps and much of the mid-cap range. Deciles are not large/mid/small/SME categories.'

export default function Deciles() {
  const [mode, setMode] = useState<'value' | 'share'>('value')
  const last = NQ - 1
  const stackSeries = (fn: (g: { label: string; ids: number[] }, q: number) => number, fmt: (v: number) => string): S[] =>
    GROUPS.map((g, i) => ({ key: g.label, label: g.label, color: CAT[i], kind: 'bar' as const, fmtv: fmt, values: Q.map((_, q) => fn(g, q)) }))
  const valueS = stackSeries((g, q) => sum(D.held_inr_lakh_cr, g.ids, q), lc)
  const shareS = stackSeries((g, q) => sum(D.share_of_fpi_portfolio_pct, g.ids, q), pc)
  const chgS = stackSeries((g, q) => (q === 0 ? 0 : sum(D.held_inr_lakh_cr, g.ids, q) - sum(D.held_inr_lakh_cr, g.ids, q - 1)), (v) => `${v >= 0 ? '+' : '−'}₹${Math.abs(v).toFixed(1)} L Cr`)
  const mkt = (ids: number[], q: number) => (sum(D.universe_mcap_inr_lakh_cr, ids, q) / D.universe_mcap_inr_lakh_cr_total[q]) * 100
  const fpi = (ids: number[], q: number) => sum(D.share_of_fpi_portfolio_pct, ids, q)
  const tiltS: S[] = [
    { key: 'f', label: 'FPI portfolio share in decile 1', color: CAT[0], kind: 'line', values: Q.map((_, q) => fpi([1], q)), fmtv: pc },
    { key: 'm', label: 'Decile 1 share of total market cap', color: CAT[1], kind: 'line', dashed: true, values: Q.map((_, q) => mkt([1], q)), fmtv: pc },
  ]
  const rows = Array.from({ length: 10 }, (_, k) => k + 1).map((d) => ({
    d, held: D.held_inr_lakh_cr[d][last], chg: D.held_inr_lakh_cr[d][last] - D.held_inr_lakh_cr[d][last - 1], fs: D.share_of_fpi_portfolio_pct[d][last], ms: mkt([d], last),
  }))
  const tot = D.held_inr_lakh_cr_total
  return (
    <>
      <div className="pagehead"><h2>FPI holdings by market-cap decile</h2></div>
      <p className="note" role="note"><b>This is holdings (stock), not flows.</b> NSE publishes the value FPIs hold in each market-cap decile; quarter-on-quarter changes mix net buying/selling with price moves. {decileNote} SME companies are not covered. Quarterly, INR only, Jun {Q[0].slice(0, 4)} – Jun {Q[last].slice(0, 4)}; the global date range, currency and segment filters do not apply here. Source: <a href={D.source} target="_blank" rel="noreferrer">NSE India Ownership Tracker Q1 FY27</a> (CMIE Prowess, NSE EPR), Tables 20–22.</p>
      <div className="kpis" role="list">
        <div className="kpi"><div className="kpi-l">FPI holdings, NSE-listed</div><div className="kpi-v">{lc(tot[last])}</div><div className="kpi-d">{pp(tot[last] - tot[last - 1]).replace('pp', '')}L Cr vs prior quarter (incl. price moves)</div></div>
        <div className="kpi"><div className="kpi-l">Decile 1 share of FPI portfolio</div><div className="kpi-v">{pc(fpi([1], last))}</div><div className="kpi-d">{pp(fpi([1], last) - fpi([1], last - 1))} vs prior quarter</div></div>
        <div className="kpi"><div className="kpi-l">Decile 1 share of market cap</div><div className="kpi-v">{pc(mkt([1], last))}</div><div className="kpi-d">FPI tilt: {pp(fpi([1], last) - mkt([1], last))}</div></div>
        <div className="kpi"><div className="kpi-l">Deciles 2–10 held</div><div className="kpi-v">{lc(sum(D.held_inr_lakh_cr, [2, 3, 4, 5, 6, 7, 8, 9, 10], last))}</div><div className="kpi-d">{pc(100 - fpi([1], last))} of FPI portfolio</div></div>
      </div>
      <Card id="d1" title="Where FPIs hold their money, by market-cap decile" sub={mode === 'value' ? 'Value held, ₹ lakh crore (L Cr)' : 'Share of FPI portfolio, %'}>
        <div className="seg" role="group" aria-label="Measure">{(['value', 'share'] as const).map((m) => <button key={m} aria-pressed={mode === m} onClick={() => setMode(m)}>{m === 'value' ? 'Value held' : 'Share of portfolio'}</button>)}</div>
        <TimeChart pts={pts} heads={heads} cur="inr" stack height={300} series={mode === 'value' ? valueS : shareS} leftUnit={mode === 'value' ? '₹ L Cr' : '%'} fmtTick={(v) => (mode === 'value' ? `${v}` : `${v}%`)} aria="FPI holdings by market-cap decile, by quarter" />
      </Card>
      <div className="two">
        <Card id="d2" title="Change in value held, by decile group" sub="Quarter-on-quarter, ₹ L Cr. Includes price changes, not just net buying or selling.">
          <TimeChart pts={pts.slice(1)} heads={heads.slice(1)} cur="inr" stack series={chgS.map((s) => ({ ...s, values: s.values.slice(1) }))} leftUnit="₹ L Cr" fmtTick={(v) => `${v}`} aria="Quarterly change in FPI value held by decile group" />
        </Card>
        <Card id="d3" title="Top-decile tilt vs the market" sub="FPI portfolio share in decile 1 compared with decile 1's share of total market cap. A gap means FPIs are over-weight the largest companies.">
          <TimeChart pts={pts} heads={heads} cur="inr" series={tiltS} leftUnit="%" fmtTick={(v) => `${v}%`} aria="FPI top-decile share versus market share" />
        </Card>
      </div>
      <Card id="d4" title={`Latest quarter — ${dateLabel(Q[last])}`} sub="Over/under-weight = FPI portfolio share minus the decile's share of total market cap.">
        <div className="tablewrap"><table><thead><tr><th>Decile</th><th>FPI holdings (₹ L Cr)</th><th>QoQ change (₹ L Cr)</th><th>Share of FPI portfolio</th><th>Share of market cap</th><th>Over/under-weight</th></tr></thead><tbody>
          {rows.map((r) => <tr key={r.d}><th scope="row">{r.d}{r.d === 1 ? ' (largest)' : r.d === 10 ? ' (smallest)' : ''}</th><td>{r.held.toFixed(1)}</td><td>{r.chg >= 0 ? '+' : '−'}{Math.abs(r.chg).toFixed(1)}</td><td>{pc(r.fs)}</td><td>{pc(r.ms)}</td><td>{pp(r.fs - r.ms)}</td></tr>)}
        </tbody></table></div>
        <p className="muted small">Figures are rounded to 0.1 in the source, so small deciles show as 0.0.</p>
      </Card>
    </>)
}
