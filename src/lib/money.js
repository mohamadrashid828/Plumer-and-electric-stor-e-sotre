/** All monetary math funnels through here so rounding is identical everywhere. */

export const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100

/** IQD has no practical sub-unit; the till rounds to the nearest 250 dinar note. */
export const roundIQD = (n) => Math.round(Number(n) / 250) * 250

/**
 * A shelf price the shopkeeper would actually write on the bin.
 * Nobody prices a coupling at 532 IQD — it is 550; a cable roll is 79,000.
 */
export function roundPrice(n) {
  const v = Math.max(0, Number(n) || 0)
  if (v >= 10000) return Math.round(v / 500) * 500
  if (v >= 1000) return Math.round(v / 250) * 250
  return Math.round(v / 50) * 50
}

export const usdToIqd = (usd, rate) => roundIQD(Number(usd) * Number(rate))
export const iqdToUsd = (iqd, rate) => round2(Number(iqd) / Number(rate))

export function fmtUSD(n, { sign = true } = {}) {
  const v = round2(n || 0)
  const s = Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  return `${v < 0 ? '-' : ''}${sign ? '$' : ''}${s}`
}

export function fmtIQD(n, { suffix = true } = {}) {
  const v = Math.round(n || 0)
  const s = Math.abs(v).toLocaleString('en-US')
  return `${v < 0 ? '-' : ''}${s}${suffix ? ' IQD' : ''}`
}

export function fmtQty(n) {
  const v = Number(n || 0)
  // Show decimals only when they carry meaning (18.5 m, but 12 pieces).
  return Number.isInteger(v) ? String(v) : v.toFixed(2).replace(/0$/, '')
}

export const fmtStock = (n) => Number(n || 0).toFixed(2)

export function fmtDateTime(ts, lang = 'en') {
  const d = new Date(ts)
  const pad = (x) => String(x).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export const fmtDate = (ts) => fmtDateTime(ts).slice(0, 10)
