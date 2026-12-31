import { db, nextInvoiceNo, nextBillNo, ensureOpenShift, setSetting, SETTINGS_KEYS } from '../db/db'
import { round2, roundIQD, usdToIqd } from './money'
import { priceRate, stockDelta } from './units'

/**
 * Every mutation that touches money AND stock runs inside one Dexie transaction,
 * so a failed write can never leave the drawer and the warehouse disagreeing.
 *
 * Currency: the counter sells in dinars, so invoices, returns and customer debt
 * are IQD. The importer bills in dollars, so supplier debt is USD.
 */

const TABLES = [db.products, db.customers, db.invoices, db.debt_ledger, db.returns,
  db.payments, db.expenses, db.shifts, db.stock_moves, db.settings, db.users,
  db.suppliers, db.purchase_bills, db.supplier_payments, db.supplier_ledger,
  db.owners, db.owner_draws]

/** Cart line -> persisted line (denormalised: receipts must reprint forever). */
function freezeLine(l) {
  const qty = Number(l.qty)
  const iqd = Math.round(Number(l.unit_price_iqd))
  const rate = Number(l.price_rate) || 1
  return {
    product_id: l.product_id,
    sku: l.sku,
    category: l.category,
    name_en: l.name_en,
    name_ku: l.name_ku,
    mode: l.mode,
    unit_label_ku: l.unit_label_ku,
    unit_label_en: l.unit_label_en,
    ratio: l.ratio,
    qty,
    unit_price_iqd: iqd,
    line_total_iqd: Math.round(qty * iqd),
    unit_price_usd: round2(iqd / rate),
    line_total_usd: round2((qty * iqd) / rate),
    price_rate: rate,
    overridden: Boolean(l.overridden),
    approved_by: l.approved_by ?? null,
    // Filled in inside the transaction, from the product as it stands right
    // now. Without it, next month's profit report would have to guess what
    // today's goods cost.
    unit_cost_usd: 0,
    unit_cost_iqd: 0,
    cost_total_usd: 0,
    cost_total_iqd: 0,
  }
}

/** Stamp a frozen line with the cost of the goods leaving the shelf. */
function stampCost(line, product) {
  const ratio = line.mode === 'sub' ? Number(product.ratio) || 1 : 1
  const unitUsd = round2(Number(product.cost_price_usd) / ratio)
  const unitIqd = Math.round((Number(product.cost_price_usd) * priceRate(product)) / ratio)
  line.unit_cost_usd = unitUsd
  line.unit_cost_iqd = unitIqd
  line.cost_total_usd = round2(line.qty * unitUsd)
  line.cost_total_iqd = Math.round(line.qty * unitIqd)
}

export const cartTotalIqd = (lines) =>
  Math.round(lines.reduce((s, l) => s + Number(l.qty) * Number(l.unit_price_iqd), 0))

/** Document totals: dinars are what is owed, the rest is reference. */
function totalsFor(frozen) {
  const exact_iqd = Math.round(frozen.reduce((s, l) => s + l.line_total_iqd, 0))
  const total_iqd = roundIQD(exact_iqd)          // settle on a note the till holds
  return {
    exact_iqd,
    total_iqd,
    rounding_iqd: total_iqd - exact_iqd,
    total_usd: round2(frozen.reduce((s, l) => s + l.line_total_usd, 0)),
  }
}

/**
 * Settle a cart.
 * cash  -> the drawer receives dinars, no customer needed.
 * credit-> customer_id is mandatory; debt ledger and customer balance both move.
 */
export async function checkout({ lines, type, customer = null, rate, settle_currency = 'IQD', user = null, tier = 1 }) {
  if (!lines.length) throw new Error('EMPTY_CART')
  if (type === 'credit' && !customer) throw new Error('CUSTOMER_REQUIRED')

  const shift = await ensureOpenShift()
  const frozen = lines.map(freezeLine)
  const t = totalsFor(frozen)
  const invoice_no = await nextInvoiceNo()
  const now = Date.now()

  return db.transaction('rw', TABLES, async () => {
    // 1. Stock: fractional deduction in base units.
    for (const l of frozen) {
      const p = await db.products.get(l.product_id)
      if (!p) continue
      stampCost(l, p)
      const delta = stockDelta(p, l.qty, l.mode)
      await db.products.update(p.id, { stock_qty: round4(p.stock_qty - delta) })
      await db.stock_moves.add({
        product_id: p.id, datetime: now, qty_base: -delta,
        reason: 'sale', ref_id: invoice_no, unit_cost_usd: l.unit_cost_usd,
      })
    }

    // 2. Invoice document.
    const invId = await db.invoices.add({
      invoice_no, datetime: now, type,
      customer_id: customer ? customer.id : null,
      customer_name: customer ? customer.name : null,
      lines: frozen,
      total_iqd: t.total_iqd, exact_iqd: t.exact_iqd, rounding_iqd: t.rounding_iqd,
      total_usd: t.total_usd,
      rate_at_sale: Number(rate),
      settle_currency: type === 'cash' ? settle_currency : null,
      paid_usd: type === 'cash' && settle_currency === 'USD' ? round2(t.total_iqd / Number(rate)) : 0,
      paid_iqd: type === 'cash' && settle_currency === 'IQD' ? t.total_iqd : 0,
      shift_id: shift.id,
      user_id: user ? user.id : null,
      cashier: user ? user.name : '',
      price_tier: Number(tier) || 1,   // kept for the shop's audit, never printed
    })

    // 3. Credit: move the ledger.
    let prev_balance = 0, new_balance = 0
    if (type === 'credit') {
      const c = await db.customers.get(customer.id)
      prev_balance = Math.round(c.current_debt_iqd || 0)
      new_balance = prev_balance + t.total_iqd
      await db.customers.update(c.id, { current_debt_iqd: new_balance })
      await db.debt_ledger.add({
        customer_id: c.id, datetime: now, type: 'invoice', ref_id: invoice_no,
        amount_iqd: t.total_iqd, balance_after_iqd: new_balance,
        note: '', rate_at_tx: Number(rate),
      })
    }
    return { id: invId, invoice_no, ...t, prev_balance, new_balance, datetime: now }
  })
}

/** Contractor returns leftover fittings: restock + settle by credit or cash. */
export async function processReturn({ lines, customer, settlement, rate, refund_currency = 'IQD', user = null }) {
  if (!lines.length) throw new Error('EMPTY_RETURN')
  if (settlement === 'credit' && !customer) throw new Error('CUSTOMER_REQUIRED')

  const shift = await ensureOpenShift()
  const frozen = lines.map(freezeLine)
  const t = totalsFor(frozen)
  const now = Date.now()

  return db.transaction('rw', TABLES, async () => {
    for (const l of frozen) {
      const p = await db.products.get(l.product_id)
      if (!p) continue
      stampCost(l, p)
      const delta = stockDelta(p, l.qty, l.mode)
      await db.products.update(p.id, { stock_qty: round4(p.stock_qty + delta) })
      await db.stock_moves.add({
        product_id: p.id, datetime: now, qty_base: delta, reason: 'return', ref_id: null,
        unit_cost_usd: l.unit_cost_usd,
      })
    }

    const retId = await db.returns.add({
      datetime: now, customer_id: customer ? customer.id : null,
      customer_name: customer ? customer.name : null,
      lines: frozen, total_iqd: t.total_iqd, total_usd: t.total_usd,
      rate_at_tx: Number(rate),
      settlement, refund_currency: settlement === 'cash' ? refund_currency : null,
      refund_usd: settlement === 'cash' && refund_currency === 'USD' ? round2(t.total_iqd / Number(rate)) : 0,
      refund_iqd: settlement === 'cash' && refund_currency === 'IQD' ? t.total_iqd : 0,
      shift_id: shift.id, user_id: user ? user.id : null,
    })

    let new_balance = null
    if (settlement === 'credit') {
      const c = await db.customers.get(customer.id)
      new_balance = Math.round((c.current_debt_iqd || 0) - t.total_iqd)
      await db.customers.update(c.id, { current_debt_iqd: new_balance })
      await db.debt_ledger.add({
        customer_id: c.id, datetime: now, type: 'return', ref_id: retId,
        amount_iqd: -t.total_iqd, balance_after_iqd: new_balance,
        note: '', rate_at_tx: Number(rate),
      })
    }
    return { id: retId, ...t, new_balance }
  })
}

/**
 * A contractor pays an instalment. The debt is in dinars; dollars handed over
 * are converted at TODAY's rate, because that is what the shop can change them
 * for today.
 */
export async function recordPayment({ customer, amount, currency, rate, note = '', user = null }) {
  const amt = Number(amount)
  if (!customer || !(amt > 0)) throw new Error('INVALID_PAYMENT')
  const shift = await ensureOpenShift()
  const iqd = currency === 'IQD' ? Math.round(amt) : usdToIqd(amt, rate)
  const usd = currency === 'USD' ? round2(amt) : round2(amt / Number(rate))
  const now = Date.now()

  return db.transaction('rw', TABLES, async () => {
    const c = await db.customers.get(customer.id)
    const new_balance = Math.round((c.current_debt_iqd || 0) - iqd)
    await db.customers.update(c.id, { current_debt_iqd: new_balance })
    const payId = await db.payments.add({
      datetime: now, customer_id: c.id, customer_name: c.name,
      amount_iqd: iqd, amount_usd: usd, currency, rate_at_tx: Number(rate),
      note, shift_id: shift.id, user_id: user ? user.id : null,
    })
    await db.debt_ledger.add({
      customer_id: c.id, datetime: now, type: 'payment', ref_id: payId,
      amount_iqd: -iqd, balance_after_iqd: new_balance, note, rate_at_tx: Number(rate),
    })
    return { id: payId, iqd, usd, new_balance }
  })
}

export async function addExpense({ amount, currency, note, rate, user = null }) {
  const shift = await ensureOpenShift()
  const amt = Number(amount)
  if (!(amt > 0)) throw new Error('INVALID_EXPENSE')
  return db.expenses.add({
    datetime: Date.now(), shift_id: shift.id, note: note || '',
    currency,
    amount_usd: currency === 'USD' ? round2(amt) : 0,
    amount_iqd: currency === 'IQD' ? Math.round(amt) : 0,
    rate_at_tx: Number(rate),
    user_id: user ? user.id : null,
  })
}

/* ------------------------------------------------------ goods inwards */

/**
 * The shop pays a new price for the same item, so the cost on file becomes the
 * weighted average of what is already on the shelf and what just arrived —
 * the "middle price".
 *
 *   avg = (oldQty × oldCost + addQty × newCost) / (oldQty + addQty)
 */
export function averageCost(oldQty, oldCost, addQty, newCost) {
  const q0 = Math.max(0, Number(oldQty) || 0)
  const q1 = Math.max(0, Number(addQty) || 0)
  if (q0 + q1 <= 0 || q0 <= 0) return round2(newCost)
  return round2((q0 * Number(oldCost) + q1 * Number(newCost)) / (q0 + q1))
}

/**
 * Receive stock at a purchase cost, update the moving-average cost, and pin the
 * exchange rate this delivery was priced at. Sell prices change only if the
 * caller passes new ones: a cost change is a business decision, not an
 * automatic repricing.
 */
export async function receiveStock({ productId, qtyBase, unitCostUsd, rate, newSell1Iqd, newSell2Iqd, user = null, note = '', ref_id = null, supplier = null }) {
  const add = Number(qtyBase)
  if (!(add > 0)) throw new Error('INVALID_QTY')

  const p = await db.products.get(productId)
  if (!p) throw new Error('NO_PRODUCT')

  const cost = unitCostUsd == null || unitCostUsd === '' ? Number(p.cost_price_usd) : Number(unitCostUsd)
  const avg = averageCost(p.stock_qty, p.cost_price_usd, add, cost)
  const dayRate = Number(rate) || priceRate(p)

  const patch = {
    stock_qty: round4(Number(p.stock_qty) + add),
    cost_price_usd: avg,
    last_cost_usd: round2(cost),
    last_purchase_at: Date.now(),
  }
  // New dinar prices are pinned to the rate of the day the goods were bought.
  if (newSell1Iqd != null && newSell1Iqd !== '') {
    patch.sell_price_iqd = Math.round(newSell1Iqd)
    patch.price_rate = dayRate
  }
  if (newSell2Iqd != null && newSell2Iqd !== '') patch.sell_price2_iqd = Math.round(newSell2Iqd)
  // Every item remembers where it last came from, so the shelf can name its vendor.
  if (supplier) {
    patch.last_supplier_id = supplier.id
    patch.last_supplier_name = supplier.name
  }

  await db.products.update(p.id, patch)
  await db.stock_moves.add({
    product_id: p.id, datetime: Date.now(), qty_base: add, reason: 'purchase',
    ref_id, unit_cost_usd: round2(cost), avg_cost_after: avg, rate_at_tx: dayRate,
    supplier_id: supplier ? supplier.id : null,
    user_id: user ? user.id : null, note,
  })
  return { avg, previous_cost: round2(p.cost_price_usd), ...patch }
}

/* --------------------------------------------------- supplier payables */

/** What the shop still owes on a bill, in the bill's own currency. */
export const billBalance = (bill) => {
  const left = Number(bill.total) - Number(bill.paid || 0)
  return bill.currency === 'IQD' ? Math.round(left) : round2(left)
}
export const billStatus = (bill) => {
  const left = billBalance(bill)
  const tol = bill.currency === 'IQD' ? 1 : 0.005
  return left <= tol ? 'paid' : Number(bill.paid || 0) > 0 ? 'partial' : 'unpaid'
}

/** Round to whatever precision the currency actually has. */
const inCur = (n, currency) => (currency === 'IQD' ? Math.round(n) : round2(n))

/** One company's balance expressed in dinars, for adding several together. */
export const balanceIqd = (supplier, rate) =>
  (supplier.currency === 'IQD'
    ? Math.round(supplier.balance || 0)
    : Math.round((Number(supplier.balance) || 0) * Number(rate)))

/**
 * Post a purchase bill: receive the goods AND record what is still owed to the
 * company. One action, because in the shop they are one event — the van
 * arrives, the goods go on the shelf, the paper goes in the drawer unpaid.
 */
export async function postPurchaseBill({ supplier, lines, rate, paid_now = 0, paid_currency = null, due_date = null, note = '', supplier_ref = '', declared_total = null, bill_date = null, user = null }) {
  if (!supplier) throw new Error('SUPPLIER_REQUIRED')
  if (!lines.length) throw new Error('EMPTY_BILL')

  const shift = await ensureOpenShift()
  const bill_no = await nextBillNo()
  const now = Date.now()
  /**
   * The rate written on this bill is the rate of the day the goods were bought.
   * It converts the company's prices and pins the dinar shelf price — it is NOT
   * today's market rate, which may have moved since the van arrived.
   */
  const dayRate = Number(rate)
  const cur = supplier.currency === 'IQD' ? 'IQD' : 'USD'
  const payCur = paid_currency || cur

  // Item costs are held in dollars whatever the company billed in, so the
  // moving average survives a supplier switching currency.
  const toUsd = (v) => (cur === 'IQD' ? round2(Number(v) / dayRate) : round2(v))

  const frozen = lines.map((l) => {
    const qtyBase = Number(l.qty_base)
    const unit = inCur(l.unit_cost, cur)
    return {
      product_id: l.product_id, sku: l.sku, name_ku: l.name_ku, category: l.category,
      qty_base: qtyBase, unit_label_ku: l.unit_label_ku, mode: l.mode,
      qty_entered: Number(l.qty_entered ?? qtyBase),
      currency: cur,
      unit_cost: unit,
      line_total: inCur(qtyBase * unit, cur),
      unit_cost_usd: toUsd(unit),
      line_total_usd: round2(qtyBase * toUsd(unit)),
      new_sell_iqd: l.new_sell_iqd ?? null,
      new_sell2_iqd: l.new_sell2_iqd ?? null,
    }
  })

  const lines_total = inCur(frozen.reduce((s, l) => s + l.line_total, 0), cur)
  /**
   * The company's paper is what the shop owes. If the items add up to something
   * else — a discount, carriage, a rounding on their side — the difference is
   * kept as an adjustment rather than silently changing either number.
   */
  const total = declared_total != null && declared_total !== ''
    ? inCur(declared_total, cur) : lines_total
  const adjustment = inCur(total - lines_total, cur)

  // What was handed over now, in whatever cash was used.
  const paidInBillCur = payCur === cur ? inCur(paid_now, cur)
    : cur === 'USD' ? round2(Number(paid_now) / dayRate) : Math.round(Number(paid_now) * dayRate)
  const paid_usd_cash = payCur === 'USD' ? round2(paid_now) : 0
  const paid_iqd_cash = payCur === 'IQD' ? Math.round(paid_now) : 0
  if (paidInBillCur > total + (cur === 'IQD' ? 1 : 0.005)) throw new Error('OVERPAID')

  const total_usd = cur === 'USD' ? total : round2(total / dayRate)
  const total_iqd = cur === 'IQD' ? total : usdToIqd(total, dayRate)

  return db.transaction('rw', TABLES, async () => {
    for (const l of frozen) {
      await receiveStock({
        productId: l.product_id, qtyBase: l.qty_base, unitCostUsd: l.unit_cost_usd,
        rate: dayRate, newSell1Iqd: l.new_sell_iqd, newSell2Iqd: l.new_sell2_iqd,
        user, ref_id: bill_no, note: `#${bill_no}`, supplier,
      })
    }

    const owed = inCur(total - paidInBillCur, cur)
    const billId = await db.purchase_bills.add({
      bill_no, supplier_id: supplier.id, supplier_name: supplier.name,
      supplier_ref, datetime: bill_date || now, entered_at: now, due_date,
      currency: cur, lines: frozen,
      total, lines_total, adjustment, paid: paidInBillCur,
      total_usd, total_iqd,
      rate_at_bill: dayRate,
      paid_usd_cash, paid_iqd_cash, paid_currency: payCur,
      status: owed <= (cur === 'IQD' ? 1 : 0.005) ? 'paid' : paidInBillCur > 0 ? 'partial' : 'unpaid',
      note, shift_id: shift.id, user_id: user ? user.id : null,
    })

    const sp = await db.suppliers.get(supplier.id)
    const new_balance = inCur((sp.balance || 0) + owed, cur)
    await db.suppliers.update(sp.id, { balance: new_balance })
    await db.supplier_ledger.add({
      supplier_id: sp.id, datetime: bill_date || now, type: 'bill', ref_id: bill_no,
      currency: cur, amount: owed, balance_after: new_balance,
      note: supplier_ref || note, rate_at_tx: dayRate,
    })

    return { id: billId, bill_no, currency: cur, total, lines_total, adjustment,
      paid: paidInBillCur, owed, new_balance, total_usd, total_iqd }
  })
}

/**
 * Pay a company something on account, whenever the shop has cash — the whole
 * point of the payables book. `bill_id` is optional: a payment can settle one
 * paper or simply reduce the running balance.
 */
export async function paySupplier({ supplier, amount, currency, rate, note = '', bill_id = null, user = null }) {
  const amt = Number(amount)
  if (!supplier || !(amt > 0)) throw new Error('INVALID_PAYMENT')
  const shift = await ensureOpenShift()
  const cur = supplier.currency === 'IQD' ? 'IQD' : 'USD'

  // `amount` is the cash tendered; it may be in the other currency, in which
  // case today's rate decides how much of the debt it actually clears.
  const applied = currency === cur ? inCur(amt, cur)
    : cur === 'USD' ? round2(amt / Number(rate)) : Math.round(amt * Number(rate))
  const paid_usd = currency === 'USD' ? round2(amt) : 0
  const paid_iqd = currency === 'IQD' ? Math.round(amt) : 0
  const now = Date.now()

  return db.transaction('rw', TABLES, async () => {
    const sp = await db.suppliers.get(supplier.id)
    const new_balance = inCur((sp.balance || 0) - applied, cur)
    await db.suppliers.update(sp.id, { balance: new_balance })

    const payId = await db.supplier_payments.add({
      supplier_id: sp.id, supplier_name: sp.name, datetime: now,
      bill_currency: cur, amount: applied,
      currency, paid_usd, paid_iqd,
      amount_usd: currency === 'USD' ? round2(amt) : round2(amt / Number(rate)),
      amount_iqd: currency === 'IQD' ? Math.round(amt) : usdToIqd(amt, rate),
      rate_at_tx: Number(rate),
      bill_id, note, shift_id: shift.id, user_id: user ? user.id : null,
    })

    // Applying to one bill keeps that paper's own paid/unpaid state honest.
    if (bill_id) {
      const bill = await db.purchase_bills.get(bill_id)
      if (bill) {
        const paid = inCur(Number(bill.paid || 0) + applied, bill.currency)
        await db.purchase_bills.update(bill.id, {
          paid,
          status: paid >= Number(bill.total) - (bill.currency === 'IQD' ? 1 : 0.005) ? 'paid' : 'partial',
        })
      }
    }

    await db.supplier_ledger.add({
      supplier_id: sp.id, datetime: now, type: 'payment', ref_id: payId,
      currency: cur, amount: -applied, balance_after: new_balance,
      note, rate_at_tx: Number(rate),
    })
    return { id: payId, currency: cur, applied, paid_usd, paid_iqd, new_balance }
  })
}

/* ---------------------------------------------------- owner withdrawals */

/**
 * A partner takes money out of the till.
 *
 * This is a distribution of profit, not a cost of running the shop: it reduces
 * the cash on hand but never the profit figure, otherwise the owners could make
 * the business look unprofitable simply by paying themselves.
 */
export async function recordOwnerDraw({ owner, amount, currency, rate, note = '', user = null }) {
  const amt = Number(amount)
  if (!owner || !(amt > 0)) throw new Error('INVALID_DRAW')
  const shift = await ensureOpenShift()
  return db.owner_draws.add({
    owner_id: owner.id, owner_name: owner.name, datetime: Date.now(),
    currency,
    amount_usd: currency === 'USD' ? round2(amt) : 0,
    amount_iqd: currency === 'IQD' ? Math.round(amt) : 0,
    value_iqd: currency === 'IQD' ? Math.round(amt) : usdToIqd(amt, rate),
    rate_at_tx: Number(rate),
    note, shift_id: shift.id, user_id: user ? user.id : null,
  })
}

/* ------------------------------------------------------------- drawer */

/**
 * Drawer totals for one shift, kept per-currency: a dollar in the till is not
 * a dinar in the till, and the denomination count is physical.
 */
export async function shiftTotals(shiftId) {
  const shift = await db.shifts.get(shiftId)
  if (!shift) return null
  const [invoices, payments, expenses, rets, bills, supPays, draws] = await Promise.all([
    db.invoices.where('shift_id').equals(shiftId).toArray(),
    db.payments.where('shift_id').equals(shiftId).toArray(),
    db.expenses.where('shift_id').equals(shiftId).toArray(),
    db.returns.where('shift_id').equals(shiftId).toArray(),
    db.purchase_bills.where('shift_id').equals(shiftId).toArray(),
    db.supplier_payments.where('shift_id').equals(shiftId).toArray(),
    db.owner_draws.where('shift_id').equals(shiftId).toArray(),
  ])
  const cashInv = invoices.filter((i) => i.type === 'cash')
  const creditInv = invoices.filter((i) => i.type === 'credit')
  const cashRefunds = rets.filter((r) => r.settlement === 'cash')

  const sum = (arr, f) => round2(arr.reduce((s, x) => s + (Number(f(x)) || 0), 0))
  const sumI = (arr, f) => Math.round(arr.reduce((s, x) => s + (Number(f(x)) || 0), 0))

  const t = {
    shift,
    invoice_count: invoices.length,
    credit_count: creditInv.length,
    credit_total_iqd: sumI(creditInv, (i) => i.total_iqd),
    sales_usd: sum(cashInv, (i) => i.paid_usd),
    sales_iqd: sumI(cashInv, (i) => i.paid_iqd),
    collected_usd: sum(payments.filter((p) => p.currency === 'USD'), (p) => p.amount_usd),
    collected_iqd: sumI(payments.filter((p) => p.currency === 'IQD'), (p) => p.amount_iqd),
    refunds_usd: sum(cashRefunds, (r) => r.refund_usd),
    refunds_iqd: sumI(cashRefunds, (r) => r.refund_iqd),
    expenses_usd: sum(expenses, (e) => e.amount_usd),
    expenses_iqd: sumI(expenses, (e) => e.amount_iqd),
    // Cash handed to companies leaves the same drawer as everything else.
    supplier_usd: round2(sum(bills, (b) => b.paid_usd_cash) + sum(supPays, (p) => p.paid_usd)),
    supplier_iqd: Math.round(sumI(bills, (b) => b.paid_iqd_cash) + sumI(supPays, (p) => p.paid_iqd)),
    bill_count: bills.length,
    // Partners taking money out is cash leaving the same drawer.
    draws_usd: sum(draws, (d) => d.amount_usd),
    draws_iqd: sumI(draws, (d) => d.amount_iqd),
    draw_count: draws.length,
  }
  // Expected = float + cash sales + debt collected - refunds - expenses - paid to companies
  t.expected_usd = round2((shift.opening_float_usd || 0) + t.sales_usd + t.collected_usd
    - t.refunds_usd - t.expenses_usd - t.supplier_usd - t.draws_usd)
  t.expected_iqd = Math.round((shift.opening_float_iqd || 0) + t.sales_iqd + t.collected_iqd
    - t.refunds_iqd - t.expenses_iqd - t.supplier_iqd - t.draws_iqd)
  return t
}

export async function closeShift({ shiftId, counted_usd, counted_iqd, denominations, note, sweep_usd, sweep_iqd, carry_usd, carry_iqd, cashier, user = null }) {
  const t = await shiftTotals(shiftId)
  const disc_usd = round2(counted_usd - t.expected_usd)
  const disc_iqd = Math.round(counted_iqd - t.expected_iqd)

  await db.transaction('rw', TABLES, async () => {
    await db.shifts.update(shiftId, {
      status: 'closed', closed_at: Date.now(),
      cashier: cashier || (user ? user.name : ''), closed_by: user ? user.id : null,
      counted_usd, counted_iqd, denominations,
      expected_usd: t.expected_usd, expected_iqd: t.expected_iqd,
      discrepancy_usd: disc_usd, discrepancy_iqd: disc_iqd,
      note: note || '', sweep_usd, sweep_iqd,
      carry_float_usd: carry_usd, carry_float_iqd: carry_iqd,
      totals: {
        sales_usd: t.sales_usd, sales_iqd: t.sales_iqd,
        collected_usd: t.collected_usd, collected_iqd: t.collected_iqd,
        refunds_usd: t.refunds_usd, refunds_iqd: t.refunds_iqd,
        expenses_usd: t.expenses_usd, expenses_iqd: t.expenses_iqd,
        supplier_usd: t.supplier_usd, supplier_iqd: t.supplier_iqd,
        draws_usd: t.draws_usd, draws_iqd: t.draws_iqd,
        invoice_count: t.invoice_count, credit_count: t.credit_count,
        credit_total_iqd: t.credit_total_iqd,
      },
    })
    await setSetting(SETTINGS_KEYS.ACTIVE_SHIFT, null)
  })
  const fresh = await ensureOpenShift()
  return { ...t, discrepancy_usd: disc_usd, discrepancy_iqd: disc_iqd, counted_usd, counted_iqd, next_shift: fresh }
}

/** Guard against float dust accumulating in stock_qty (0.1 + 0.2 problems). */
const round4 = (n) => Math.round((Number(n) + Number.EPSILON) * 10000) / 10000

/* -------------------------------------------------------------- reports */

const inRange = (rows, from, to) =>
  rows.filter((r) => r.datetime >= from && r.datetime <= to)

/** Expenses can be paid in either currency; profit is reckoned in dinars. */
const expenseIqd = (e) => (Number(e.amount_iqd) || 0) +
  Math.round((Number(e.amount_usd) || 0) * (Number(e.rate_at_tx) || 1))

/**
 * Income and cost between two dates.
 *
 * Two views, because a shopkeeper asks two different questions:
 *   · profit   — what the shop earned: sales, minus what those goods cost it,
 *                minus running expenses. Buying stock is NOT a cost here; it is
 *                inventory until it sells.
 *   · cash     — what actually moved through the drawer in the period.
 */
export async function periodReport(from, to) {
  const [invoices, rets, expenses, payments, bills, supPays, draws] = await Promise.all([
    db.invoices.where('datetime').between(from, to, true, true).toArray(),
    db.returns.where('datetime').between(from, to, true, true).toArray(),
    db.expenses.where('datetime').between(from, to, true, true).toArray(),
    db.payments.where('datetime').between(from, to, true, true).toArray(),
    db.purchase_bills.where('datetime').between(from, to, true, true).toArray(),
    db.supplier_payments.where('datetime').between(from, to, true, true).toArray(),
    db.owner_draws.where('datetime').between(from, to, true, true).toArray(),
  ])

  const sumI = (arr, f) => Math.round(arr.reduce((s, x) => s + (Number(f(x)) || 0), 0))
  const sumU = (arr, f) => round2(arr.reduce((s, x) => s + (Number(f(x)) || 0), 0))
  const lineSum = (docs, f) => Math.round(docs.reduce(
    (s, d) => s + d.lines.reduce((t, l) => t + (Number(f(l)) || 0), 0), 0))

  const cash = invoices.filter((i) => i.type === 'cash')
  const credit = invoices.filter((i) => i.type === 'credit')

  const sales_iqd = sumI(invoices, (i) => i.total_iqd)
  const returns_iqd = sumI(rets, (r) => r.total_iqd)
  const net_sales_iqd = sales_iqd - returns_iqd

  const cogs_sold_iqd = lineSum(invoices, (l) => l.cost_total_iqd)
  const cogs_returned_iqd = lineSum(rets, (l) => l.cost_total_iqd)
  const cogs_iqd = cogs_sold_iqd - cogs_returned_iqd

  const expenses_iqd = sumI(expenses, expenseIqd)
  const gross_profit_iqd = net_sales_iqd - cogs_iqd
  const net_profit_iqd = gross_profit_iqd - expenses_iqd

  // ---- cash movement --------------------------------------------------
  const cash_in_iqd = sumI(cash, (i) => i.paid_iqd) + sumI(payments, (p) => p.amount_iqd)
  const cash_in_usd = sumU(cash, (i) => i.paid_usd) + sumU(payments, (p) => p.amount_usd)
  const refunds = rets.filter((r) => r.settlement === 'cash')
  const cash_out_iqd = sumI(refunds, (r) => r.refund_iqd) + sumI(expenses, (e) => e.amount_iqd)
    + sumI(bills, (b) => b.paid_iqd_cash) + sumI(supPays, (p) => p.paid_iqd)
    + sumI(draws, (d) => d.amount_iqd)
  const cash_out_usd = sumU(refunds, (r) => r.refund_usd) + sumU(expenses, (e) => e.amount_usd)
    + sumU(bills, (b) => b.paid_usd_cash) + sumU(supPays, (p) => p.paid_usd)
    + sumU(draws, (d) => d.amount_usd)

  // ---- per-day series, for the chart and the printed sheet -------------
  const days = new Map()
  const bucket = (ts) => {
    const d = new Date(ts)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  }
  const touch = (key) => {
    if (!days.has(key)) days.set(key, { day: key, sales_iqd: 0, cogs_iqd: 0, expenses_iqd: 0, count: 0 })
    return days.get(key)
  }
  for (const i of invoices) {
    const d = touch(bucket(i.datetime))
    d.sales_iqd += Number(i.total_iqd) || 0
    d.cogs_iqd += i.lines.reduce((t, l) => t + (Number(l.cost_total_iqd) || 0), 0)
    d.count += 1
  }
  for (const r of rets) {
    const d = touch(bucket(r.datetime))
    d.sales_iqd -= Number(r.total_iqd) || 0
    d.cogs_iqd -= r.lines.reduce((t, l) => t + (Number(l.cost_total_iqd) || 0), 0)
  }
  for (const e of expenses) touch(bucket(e.datetime)).expenses_iqd += expenseIqd(e)
  const daily = [...days.values()]
    .map((d) => ({ ...d, profit_iqd: Math.round(d.sales_iqd - d.cogs_iqd - d.expenses_iqd) }))
    .sort((a, b) => a.day.localeCompare(b.day))

  // ---- which goods actually earned the money ---------------------------
  const perItem = new Map()
  const addItem = (l, sign) => {
    const key = l.product_id ?? l.sku
    if (!perItem.has(key)) {
      perItem.set(key, { product_id: l.product_id, sku: l.sku, name_ku: l.name_ku,
        category: l.category, qty: 0, sales_iqd: 0, cogs_iqd: 0 })
    }
    const row = perItem.get(key)
    row.qty += sign * (Number(l.qty) || 0)
    row.sales_iqd += sign * (Number(l.line_total_iqd) || 0)
    row.cogs_iqd += sign * (Number(l.cost_total_iqd) || 0)
  }
  for (const i of invoices) i.lines.forEach((l) => addItem(l, 1))
  for (const r of rets) r.lines.forEach((l) => addItem(l, -1))
  const items = [...perItem.values()]
    .map((r) => ({ ...r, qty: round2(r.qty), profit_iqd: Math.round(r.sales_iqd - r.cogs_iqd) }))
    .sort((a, b) => b.profit_iqd - a.profit_iqd)

  // ---- what the partners took out ---------------------------------------
  const draws_iqd = sumI(draws, (d) => d.value_iqd)
  const byOwner = new Map()
  for (const d of draws) {
    if (!byOwner.has(d.owner_id)) {
      byOwner.set(d.owner_id, { owner_id: d.owner_id, owner_name: d.owner_name, total_iqd: 0, count: 0, last_at: 0 })
    }
    const row = byOwner.get(d.owner_id)
    row.total_iqd += Number(d.value_iqd) || 0
    row.count += 1
    row.last_at = Math.max(row.last_at, d.datetime)
  }

  return {
    from, to,
    invoice_count: invoices.length,
    cash_count: cash.length,
    credit_count: credit.length,
    sales_iqd,
    cash_sales_iqd: sumI(cash, (i) => i.total_iqd),
    credit_sales_iqd: sumI(credit, (i) => i.total_iqd),
    returns_iqd,
    net_sales_iqd,
    cogs_iqd,
    gross_profit_iqd,
    expenses_iqd,
    net_profit_iqd,
    margin_pct: net_sales_iqd > 0 ? round2((gross_profit_iqd / net_sales_iqd) * 100) : 0,
    collected_iqd: sumI(payments, (p) => p.amount_iqd),
    collected_usd: sumU(payments, (p) => p.amount_usd),
    purchases_usd: sumU(bills, (b) => b.total_usd),
    purchase_count: bills.length,
    supplier_paid_usd: round2(sumU(bills, (b) => b.paid_usd) + sumU(supPays, (p) => p.amount_usd)),
    cash_in_iqd, cash_in_usd, cash_out_iqd, cash_out_usd,
    cash_net_iqd: cash_in_iqd - cash_out_iqd,
    cash_net_usd: round2(cash_in_usd - cash_out_usd),
    // Drawings sit beside the profit, never inside it.
    draws_iqd,
    draws_usd: sumU(draws, (d) => d.amount_usd),
    draw_count: draws.length,
    draws,
    by_owner: [...byOwner.values()].sort((a, b) => b.total_iqd - a.total_iqd),
    retained_iqd: net_profit_iqd - draws_iqd,
    daily, items,
  }
}

/**
 * Where the shop stands right now, in dinars: what it holds against what it
 * still owes. This is the small sheet an owner actually wants — not a period,
 * a position.
 */
export async function ownerPosition(rate) {
  const [products, customers, suppliers, openShift] = await Promise.all([
    db.products.toArray(),
    db.customers.toArray(),
    db.suppliers.toArray(),
    db.shifts.where('status').equals('open').first(),
  ])

  const stock_iqd = Math.round(products.reduce(
    (s, p) => s + (Number(p.stock_qty) || 0) * (Number(p.cost_price_usd) || 0) * priceRate(p, rate), 0))
  const receivable_iqd = Math.round(customers.reduce((s, c) => s + (Number(c.current_debt_iqd) || 0), 0))

  const payable_usd = round2(suppliers.filter((x) => x.currency !== 'IQD')
    .reduce((s, x) => s + (Number(x.balance) || 0), 0))
  const payable_iqd_native = Math.round(suppliers.filter((x) => x.currency === 'IQD')
    .reduce((s, x) => s + (Number(x.balance) || 0), 0))
  const payable_iqd = Math.round(payable_iqd_native + payable_usd * Number(rate))

  const drawer = openShift ? await shiftTotals(openShift.id) : null
  const cash_iqd = drawer
    ? Math.round(drawer.expected_iqd + drawer.expected_usd * Number(rate)) : 0

  return {
    cash_iqd,
    cash_native: drawer ? { iqd: drawer.expected_iqd, usd: drawer.expected_usd } : { iqd: 0, usd: 0 },
    stock_iqd,
    receivable_iqd,
    payable_iqd,
    payable_usd,
    payable_iqd_native,
    // What would be left if every debt were settled and the stock sold at cost.
    net_worth_iqd: cash_iqd + stock_iqd + receivable_iqd - payable_iqd,
    supplier_count: suppliers.filter((x) => Math.abs(Number(x.balance) || 0) > 0).length,
    debtor_count: customers.filter((c) => (Number(c.current_debt_iqd) || 0) > 0).length,
  }
}

/** What one company has supplied, rolled up across all its bills. */
export async function supplierItems(supplierId) {
  const bills = await db.purchase_bills.where('supplier_id').equals(supplierId).toArray()
  const map = new Map()
  for (const b of bills) {
    for (const l of b.lines) {
      const key = l.product_id ?? l.sku
      if (!map.has(key)) {
        map.set(key, { product_id: l.product_id, sku: l.sku, name_ku: l.name_ku,
          category: l.category, qty: 0, total_usd: 0, last_cost_usd: 0, last_at: 0, bills: 0 })
      }
      const row = map.get(key)
      row.qty += Number(l.qty_base) || 0
      row.total_usd += Number(l.line_total_usd) || 0
      row.bills += 1
      if (b.datetime >= row.last_at) {
        row.last_at = b.datetime
        row.last_cost_usd = Number(l.unit_cost_usd) || 0
        row.unit_label_ku = l.unit_label_ku
      }
    }
  }
  return [...map.values()]
    .map((r) => ({ ...r, qty: round2(r.qty), total_usd: round2(r.total_usd) }))
    .sort((a, b) => b.total_usd - a.total_usd)
}
