import { round2, roundPrice } from './money'

/**
 * Purchase unit -> sale unit.
 *
 * The shop buys a 6 m drain pipe as one length, a 60 m coil of wire as one
 * coil, a 100 m roll of cable as one roll. The customer asks for metres.
 * Stock therefore lives in BASE units and a sub-unit sale deducts qty / ratio:
 * 15 m off a 60 m coil = 0.25 coils.
 */

export const hasSubUnit = (p) => Boolean(p && p.sub_unit_ku && Number(p.ratio) > 1)

export const baseUnit = (p) => p.base_unit_ku || p.base_unit_en || 'دانە'
export const subUnit = (p) => p.sub_unit_ku || p.sub_unit_en || ''

export function unitOptions(p) {
  const opts = [{ mode: 'base', label: baseUnit(p), ratio: 1 }]
  if (hasSubUnit(p)) opts.push({ mode: 'sub', label: subUnit(p), ratio: Number(p.ratio) })
  return opts
}

/** The counter defaults to the smallest unit the shop sells. */
export const defaultMode = (p) => (hasSubUnit(p) ? 'sub' : 'base')

export const unitLabel = (p, mode) => (mode === 'sub' ? subUnit(p) : baseUnit(p))

/** Stock delta in base units for a quantity expressed in `mode`. */
export function stockDelta(product, qty, mode) {
  const ratio = mode === 'sub' ? Number(product.ratio) || 1 : 1
  return Number(qty) / ratio
}

/* ------------------------------------------------------------- pricing */

/**
 * The rate this product's dinar prices were set at — the rate on the day the
 * goods were bought. Today's market rate never re-prices the shelf; only
 * buying new stock does.
 */
export const priceRate = (p, fallback = 1520) => Number(p?.price_rate) || Number(fallback)

/** Shelf price for a tier, per BASE unit, in dinars. Tier 2 falls back to 1. */
export function tierPriceIqd(product, tier = 1) {
  if (Number(tier) === 2 && Number(product.sell_price2_iqd) > 0) return Number(product.sell_price2_iqd)
  return Number(product.sell_price_iqd) || 0
}

/** Dinar price of one unit of `mode`. This is what the customer pays. */
export function unitPriceIqd(product, mode, tier = 1) {
  const ratio = mode === 'sub' ? Number(product.ratio) || 1 : 1
  return Math.round(tierPriceIqd(product, tier) / ratio)
}

/**
 * Dollar equivalent, at the product's OWN purchase rate rather than today's.
 * That keeps the pair consistent: a line never shows a dinar price and a dollar
 * price that disagree because the market moved this morning.
 */
export function unitPriceUsd(product, mode, tier = 1) {
  return round2(unitPriceIqd(product, mode, tier) / priceRate(product))
}

/** Cost floor for one unit of `mode`, in dinars — the price-override guard rail. */
export function unitCostIqd(product, mode) {
  const ratio = mode === 'sub' ? Number(product.ratio) || 1 : 1
  return Math.round((Number(product.cost_price_usd) * priceRate(product)) / ratio)
}

export function unitCostUsd(product, mode) {
  const ratio = mode === 'sub' ? Number(product.ratio) || 1 : 1
  return round2(Number(product.cost_price_usd) / ratio)
}

/** Cost of one base unit in dinars, at the rate the stock was bought. */
export const costIqd = (product) => Math.round(Number(product.cost_price_usd) * priceRate(product))

/** Suggested dinar shelf price that holds the margin the shop already works on. */
export function repriceIqd(oldCostIqd, oldSellIqd, newCostIqd) {
  const c0 = Number(oldCostIqd) || 0
  if (c0 <= 0 || !(Number(oldSellIqd) > 0)) return roundPrice(oldSellIqd)
  return roundPrice((Number(oldSellIqd) / c0) * Number(newCostIqd))
}

/* --------------------------------------------------------------- stock */

/** How much is left, said the way the shopkeeper counts it. */
export function stockLabel(product) {
  const qty = Number(product.stock_qty || 0)
  if (!hasSubUnit(product)) return `${qty.toFixed(qty % 1 ? 2 : 0)} ${baseUnit(product)}`
  return `${qty.toFixed(2)} ${baseUnit(product)} = ${round2(qty * Number(product.ratio))} ${subUnit(product)}`
}

/** Short form for tiles, where space is tight. */
export function stockShort(product) {
  const qty = Number(product.stock_qty || 0)
  if (!hasSubUnit(product)) return `${qty.toFixed(qty % 1 ? 1 : 0)} ${baseUnit(product)}`
  return `${round2(qty * Number(product.ratio))} ${subUnit(product)}`
}

export function stockStatus(product) {
  const qty = Number(product.stock_qty || 0)
  const min = Number(product.alert_min_stock || 0)
  if (qty <= min) return 'low'
  if (qty <= min * 1.5) return 'warn'
  return 'ok'
}
