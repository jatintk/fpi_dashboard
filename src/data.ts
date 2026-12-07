import rawJson from '../data/fpi_sector.json'
import metaJson from '../data/meta.json'
import idxJson from '../data/sector_indices.json'
import type { Cur } from './fmt'

export type Metric = 'net' | 'auc'
export type Seg = 'all' | 'equity' | 'debt' | 'hybrid' | 'mf' | 'aif'
export const SEGS: { id: Seg; label: string; idx: number }[] = [
  { id: 'all', label: 'All', idx: 5 }, { id: 'equity', label: 'Equity', idx: 0 }, { id: 'debt', label: 'Debt', idx: 1 },
  { id: 'hybrid', label: 'Hybrid', idx: 2 }, { id: 'mf', label: 'Mutual funds', idx: 3 }, { id: 'aif', label: 'AIF', idx: 4 },
]
export const segIdx = (s: Seg) => SEGS.find((x) => x.id === s)!.idx
export const BREAKDOWN = ['equity', 'debt', 'hybrid', 'mf', 'aif'] as const

type Rec = (number | null)[] | null
interface Raw {
  groups: string[]; periods: string[]
  sectors: { id: string; name: string; scheme: string; sub: boolean; total: boolean }[]
  provenance: Record<string, Record<string, string>>
  net: Record<Cur, Record<string, Rec[]>>; auc: Record<Cur, Record<string, Rec[]>>
}
export interface Meta {
  date_range: [string, string]; last_updated: string; latest_page: string; pages_parsed: number; source: string
  fx_rbi_end_of_period: Record<string, number>
  sector_scheme_changes: { from: string; scheme: string }[]
  missing_fortnights: { period_end: string; net_investment: boolean; auc: boolean; page_published: boolean }[]
}
const raw = rawJson as unknown as Raw
export const meta = metaJson as unknown as Meta
export const periods = raw.periods
export const dates = periods.map((p) => new Date(p + 'T00:00:00Z'))
export const BSE_FROM = '2022-04-30'
export const provenance = raw.provenance

export interface Sector { name: string; sub: boolean; total: boolean; ids: string[]; schemes: string[]; latestAuc: number }
const byName = new Map<string, Sector>()
for (const s of raw.sectors) {
  const e = byName.get(s.name) ?? { name: s.name, sub: s.sub, total: s.total, ids: [], schemes: [], latestAuc: 0 }
  e.ids.push(s.id); e.schemes.push(s.scheme); byName.set(s.name, e)
}
const cache = new Map<string, (number | null)[]>()
/** Series over ALL periods for one sector (merging scheme variants by name). */
export function series(metric: Metric, cur: Cur, name: string, g: number): (number | null)[] {
  const k = `${metric}|${cur}|${name}|${g}`
  const hit = cache.get(k); if (hit) return hit
  const out: (number | null)[] = new Array(periods.length).fill(null)
  for (const id of byName.get(name)!.ids) {
    const arr = raw[metric][cur][id]; if (!arr) continue
    arr.forEach((r, i) => { if (r && r[g] != null && out[i] == null) out[i] = r[g] })
  }
  cache.set(k, out); return out
}
for (const s of byName.values()) { const a = series('auc', 'inr', s.name, 5); for (let i = a.length - 1; i >= 0; i--) if (a[i] != null) { s.latestAuc = a[i]!; break } }
export const sectors = [...byName.values()]
export const sectorByName = (n: string) => byName.get(n)
export const GRAND = 'Grand Total'
/** Regular sectors (no totals, no legacy sub-rows), largest latest AUC first. */
const cur24 = (s: Sector) => (s.schemes.includes('bse24') ? 1 : 0)
/** Current-classification sectors first (by latest AUC), then legacy-only names. */
export const mainSectors = sectors.filter((s) => !s.total && !s.sub).sort((a, b) => cur24(b) - cur24(a) || b.latestAuc - a.latestAuc)
export const allPickable = [...mainSectors, ...sectors.filter((s) => s.sub)]
export const hasData = (name: string, i: number) => raw.sectors.some((s) => s.name === name && (raw.net.inr[s.id]?.[i] || raw.auc.inr[s.id]?.[i]))
export const schemeAt = (i: number) => (periods[i] >= BSE_FROM ? 'bse24' : 'legacy')
/** Sectors with a row in period i. */
export const sectorsAt = (i: number) => mainSectors.filter((s) => series('auc', 'inr', s.name, 5)[i] != null || series('net', 'inr', s.name, 5)[i] != null)

export interface Pt { date: string; d: Date; v: number | null; n: number }
/** Aggregate to months: net = sum of fortnights, auc = last value in month. */
export function monthly(metric: Metric, idxs: number[], vals: (number | null)[]): Pt[] {
  const m = new Map<string, Pt>()
  for (const i of idxs) {
    const key = periods[i].slice(0, 7)
    const e = m.get(key) ?? { date: periods[i], d: dates[i], v: null, n: 0 }
    const v = vals[i]
    if (v != null) {
      e.n++
      e.v = metric === 'net' ? (e.v ?? 0) + v : v
    }
    e.date = periods[i]; e.d = dates[i]; m.set(key, e)
  }
  return [...m.values()]
}
export const asPts = (idxs: number[], vals: (number | null)[]): Pt[] => idxs.map((i) => ({ date: periods[i], d: dates[i], v: vals[i], n: vals[i] == null ? 0 : 1 }))
export const rangeIdx = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, k) => a + k)

export function toCsv(a: number, b: number, cur: Cur, seg: Seg): string {
  const g = segIdx(seg)
  const rows = ['period_end,sector,measure,currency,segment,value']
  for (let i = a; i <= b; i++) for (const s of sectors) for (const m of ['net', 'auc'] as Metric[]) {
    const v = series(m, cur, s.name, g)[i]
    if (v != null) rows.push(`${periods[i]},"${s.name.replace(/"/g, '""')}",${m === 'net' ? 'net_investment' : 'auc'},${cur === 'inr' ? 'INR_cr' : 'USD_mn'},${seg},${v}`)
  }
  return rows.join('\n')
}

// ---- sector price indices (optional; built by scripts/build_indices.py from user-downloaded BSE/NSE CSVs) ----
export interface SectorIndex { provider: 'BSE' | 'NSE'; index: string; match: string; first: string; last: string; values: (number | null)[] }
const idxData = idxJson as unknown as Record<string, SectorIndex>
export const indexFor = (name: string): SectorIndex | null => idxData[name] ?? null
export const indexSectors = Object.keys(idxData)
/** Index close at the given period indices, rebased to 100 at the first available value. */
export function rebased(name: string, idxs: number[]): (number | null)[] | null {
  const ix = indexFor(name); if (!ix) return null
  const base = idxs.map((i) => ix.values[i]).find((v) => v != null)
  if (base == null) return null
  return idxs.map((i) => (ix.values[i] == null ? null : (ix.values[i]! / base) * 100))
}
/** Index return (%) between two period indices, or null. */
export function indexReturn(name: string, a: number, b: number): number | null {
  const ix = indexFor(name); if (!ix || a < 0) return null
  const x = ix.values[a], y = ix.values[b]
  return x != null && y != null ? y / x - 1 : null
}
export const idxLabel = (ix: SectorIndex) => `${ix.index.startsWith(ix.provider) ? "" : ix.provider + " · "}${ix.index}${ix.match === 'partial' ? ' (partial match)' : ''}`
