export type Cur = 'inr' | 'usd'
export const unitLabel = (c: Cur) => (c === 'inr' ? 'INR Cr' : 'USD Mn')
const inr = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 })
const usd = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })

/** Exact value with unit, Indian digit grouping for INR. */
export function full(v: number | null | undefined, c: Cur): string {
  if (v == null) return 'n/a'
  const s = (c === 'inr' ? inr : usd).format(Math.abs(Math.round(v))), sg = Math.round(v) < 0 ? '−' : ''
  return c === 'inr' ? `${sg}₹${s} Cr` : `${sg}$${s} Mn`
}
/** Compact: ₹5.3 L Cr / ₹23,456 Cr ; $5.3 Bn / $539 Mn */
export function compact(v: number | null | undefined, c: Cur): string {
  if (v == null) return 'n/a'
  const a = Math.abs(v), sg = v < 0 ? '−' : ''
  if (c === 'inr') {
    if (a >= 1e5) return `${sg}₹${(a / 1e5).toFixed(a >= 1e6 ? 1 : 2)} L Cr`
    return `${sg}₹${inr.format(Math.round(a))} Cr`
  }
  if (a >= 1e3) return `${sg}$${(a / 1e3).toFixed(1)} Bn`
  return `${sg}$${usd.format(Math.round(a))} Mn`
}
/** Axis tick (unit shown in the axis title). */
export function tick(v: number, c: Cur): string {
  const a = Math.abs(v), sg = v < 0 ? '−' : ''
  if (c === 'inr') return a >= 1e5 ? `${sg}${+(a / 1e5).toFixed(2)}L` : `${sg}${inr.format(a)}`
  return a >= 1e3 ? `${sg}${+(a / 1e3).toFixed(1)}k` : `${sg}${a}`
}
export const pct = (v: number) => `${(v * 100).toFixed(1)}%`
export const signed = (s: string, v: number | null) => (v != null && v > 0 ? '+' + s : s)
export const dateLabel = (iso: string) => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' })
export const monthLabel = (iso: string) => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' })
