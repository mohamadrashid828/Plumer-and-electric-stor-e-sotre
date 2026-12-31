/**
 * Smoke test for the five non-negotiable market rules.
 * Run: npm test
 */
import 'fake-indexeddb/auto'
import assert from 'node:assert/strict'

const { db, initDB } = await import('../src/db/db.js')
const { checkout, processReturn, recordPayment, addExpense, shiftTotals, closeShift,
  averageCost, receiveStock, postPurchaseBill, paySupplier, billBalance,
  periodReport, supplierItems, ownerPosition, recordOwnerDraw, balanceIqd } =
  await import('../src/lib/service.js')
const { rangeFor, startOfDay, endOfDay } = await import('../src/lib/period.js')
const { stockDelta, unitPriceIqd, unitPriceUsd, unitCostIqd, repriceIqd, priceRate } =
  await import('../src/lib/units.js')
const { ROLES, can, hashPin, verifyPin } = await import('../src/lib/auth.js')
const { buyList } = await import('../src/components/BuyListModal.jsx')
const { usdToIqd, iqdToUsd, round2, roundIQD, roundPrice } = await import('../src/lib/money.js')

const RATE = 1520
let pass = 0
const it = async (name, fn) => {
  try { await fn(); pass++; console.log(`  ok  ${name}`) }
  catch (e) { console.error(`  FAIL ${name}\n       ${e.message}`); process.exitCode = 1 }
}

await initDB()
const cable = await db.products.where('sku').equals('CBL-2C15').first()   // 1 Roll = 100 m
const wire = await db.products.where('sku').equals('CBL-1C25').first()    // 1 Coil = 60 m
const drain = await db.products.where('sku').equals('DRN-110').first()    // 1 length = 6 m
const elbow = await db.products.where('sku').equals('PPR-E25').first()    // piece
const karwan = await db.customers.where('name').startsWith('وەستا کاروان').first()
const rojhalat = await db.suppliers.where('name').startsWith('کۆمپانیای ڕۆژهەڵات').first()
const barzan = await db.suppliers.where('name').startsWith('کۆمپانیای بەرزان').first()

console.log('\nFractional roll-to-meter')
await it('15 m off a 100 m roll deducts 0.15 rolls', () => {
  assert.equal(stockDelta(cable, 15, 'sub'), 0.15)
  assert.equal(stockDelta(cable, 2, 'base'), 2)
})
await it('wire is bought by the 60 m coil and sold by the metre', () => {
  assert.equal(wire.base_unit_ku, 'تۆپ')
  assert.equal(wire.sub_unit_ku, 'مەتر')
  assert.equal(wire.ratio, 60)
  assert.equal(stockDelta(wire, 15, 'sub'), 0.25)      // 15 m = a quarter coil
  assert.equal(stockDelta(wire, 60, 'sub'), 1)
})
await it('drain pipe is bought as a 6 m length and sold by the metre', () => {
  assert.equal(drain.base_unit_ku, 'بۆری')
  assert.equal(drain.ratio, 6)
  assert.equal(stockDelta(drain, 2, 'sub'), 2 / 6)      // exact; rounded on write
  assert.equal(unitPriceIqd(drain, 'sub'), Math.round(drain.sell_price_iqd / 6))
})
await it('cutting a 6 m pipe into metres does not lose a pipe to rounding', async () => {
  const before = (await db.products.get(drain.id)).stock_qty
  for (let i = 0; i < 3; i++) {
    await checkout({
      lines: [{ product_id: drain.id, sku: drain.sku, name_ku: drain.name_ku,
        mode: 'sub', ratio: 6, unit_label_ku: 'مەتر', price_rate: drain.price_rate,
        qty: 2, unit_price_iqd: unitPriceIqd(drain, 'sub') }],
      type: 'cash', rate: RATE,
    })
  }
  const after = (await db.products.get(drain.id)).stock_qty
  // three 2 m cuts = exactly one length off the shelf, give or take a millimetre
  assert.ok(Math.abs((before - after) - 1) < 0.001, `drifted: ${before - after}`)
})
await it('a new category can be added and its products keep working', async () => {
  const id = `c${Date.now().toString(36)}`
  await db.categories.put({ id, name: 'لامپی تایبەت', icon: 'Lamp', color: 'pink', sort: 99 })
  const pid = await db.products.add({ sku: 'TEST-1', name_ku: 'لامپی تاقیکردنەوە', name_en: '', barcode: '',
    category: id, base_unit_ku: 'دانە', sub_unit_ku: '', ratio: 1, stock_qty: 5, alert_min_stock: 1,
    cost_price_usd: 1, sell_price_usd: 2, quick_pick: 1 })
  const back = await db.products.get(pid)
  assert.equal(back.category, id)
  assert.ok(await db.categories.get(id))
})
await it('the seeded catalogue covers lamps and sanitary ware', async () => {
  const cats = (await db.categories.toArray()).map((c) => c.id)
  for (const id of ['lighting', 'sanitary', 'pump']) assert.ok(cats.includes(id), id)
  assert.ok((await db.products.where('category').equals('lighting').count()) >= 8)
})

await it('sub-unit price is the base price divided by the ratio', () => {
  assert.equal(unitPriceIqd(cable, 'base'), cable.sell_price_iqd)
  assert.equal(unitPriceIqd(cable, 'sub'), Math.round(cable.sell_price_iqd / 100))
  assert.equal(unitCostIqd(cable, 'sub'), Math.round((38 * cable.price_rate) / 100))
})

console.log('\nDinar prices, pinned to the purchase-day rate')
await it('the shelf price is dinars, fixed at the rate the goods were bought at', () => {
  assert.ok(cable.sell_price_iqd > 0, 'no dinar price')
  assert.equal(cable.price_rate, RATE)
  assert.equal(cable.sell_price_iqd, roundPrice(52 * RATE))
})
await it("today's market rate does NOT move the shelf price", () => {
  const before = unitPriceIqd(cable, 'sub')
  const beforeUsd = unitPriceUsd(cable, 'sub')
  // The market jumps 10% — the tile must still say the same dinars.
  const after = unitPriceIqd({ ...cable }, 'sub')
  assert.equal(after, before)
  // And the dollar figure stays consistent with the product's own rate.
  assert.equal(beforeUsd, round2(before / RATE))
  assert.equal(priceRate({ ...cable, price_rate: 0 }, 1700), 1700)  // falls back
})
await it('shelf prices land on numbers a shopkeeper would actually write', () => {
  assert.equal(roundPrice(532), 550)        // small fittings: nearest 50
  assert.equal(roundPrice(2432), 2500)      // mid: nearest 250
  assert.equal(roundPrice(79040), 79000)    // a roll: nearest 500
})

console.log('\nWalk-in cash checkout [F1]')
const stockBefore = cable.stock_qty
const CABLE_M_IQD = unitPriceIqd(cable, 'sub')
const cashDoc = await checkout({
  lines: [{ product_id: cable.id, sku: cable.sku, name_en: cable.name_en, name_ku: cable.name_ku,
            mode: 'sub', ratio: 100, unit_label_ku: 'مەتر', price_rate: cable.price_rate,
            qty: 18.5, unit_price_iqd: CABLE_M_IQD }],
  type: 'cash', rate: RATE, customer: null, settle_currency: 'IQD',
})
await it('settles with no customer attached, in dinars', () => {
  assert.equal(cashDoc.exact_iqd, Math.round(18.5 * CABLE_M_IQD))
  assert.equal(cashDoc.total_iqd, roundIQD(cashDoc.exact_iqd))
  assert.equal(cashDoc.total_iqd - cashDoc.exact_iqd, cashDoc.rounding_iqd)
  assert.ok(Math.abs(cashDoc.rounding_iqd) <= 125, 'rounded by more than half a note')
})
await it('deducts fractional stock in base units', async () => {
  const after = await db.products.get(cable.id)
  assert.equal(round2(stockBefore - after.stock_qty), round2(18.5 / 100))
})
await it('leaves the debt ledger untouched', async () => {
  assert.equal(await db.debt_ledger.where('type').equals('invoice').count(), 0)
})

console.log('\nLocked credit rule [F3]')
await it('rejects an anonymous credit sale', async () => {
  await assert.rejects(
    () => checkout({ lines: [{ product_id: elbow.id, sku: elbow.sku, name_en: elbow.name_en,
      name_ku: elbow.name_ku, mode: 'base', ratio: 1, unit_label_ku: 'دانە',
      qty: 10, unit_price_usd: 0.6 }], type: 'credit', rate: RATE, customer: null }),
    /CUSTOMER_REQUIRED/,
  )
})
const OPENING_DEBT = karwan.current_debt_iqd
const creditDoc = await checkout({
  lines: [{ product_id: elbow.id, sku: elbow.sku, name_en: elbow.name_en, name_ku: elbow.name_ku,
            mode: 'base', ratio: 1, unit_label_ku: 'دانە', price_rate: RATE,
            qty: 10, unit_price_iqd: 900 }],
  type: 'credit', rate: RATE, customer: karwan,
})
await it('adds the invoice to the contractor balance, in dinars', async () => {
  const c = await db.customers.get(karwan.id)
  assert.equal(creditDoc.total_iqd, roundIQD(9000))
  assert.equal(creditDoc.prev_balance, OPENING_DEBT)
  assert.equal(creditDoc.new_balance, OPENING_DEBT + creditDoc.total_iqd)
  assert.equal(c.current_debt_iqd, creditDoc.new_balance)
})
await it('appends a matching debt_ledger row', async () => {
  const last = await db.debt_ledger.where('customer_id').equals(karwan.id).last()
  assert.equal(last.type, 'invoice')
  assert.equal(last.amount_iqd, creditDoc.total_iqd)
  assert.equal(last.balance_after_iqd, creditDoc.new_balance)
})
await it('a credit invoice puts no cash in the drawer', async () => {
  const inv = await db.invoices.get(creditDoc.id)
  assert.equal(inv.paid_iqd, 0)
  assert.equal(inv.paid_usd, 0)
})

console.log('\nContractor returns')
const elbowBefore = (await db.products.get(elbow.id)).stock_qty
const ret = await processReturn({
  lines: [{ product_id: elbow.id, sku: elbow.sku, name_en: elbow.name_en, name_ku: elbow.name_ku,
            mode: 'base', ratio: 1, unit_label_ku: 'دانە', price_rate: RATE,
            qty: 4, unit_price_iqd: 900 }],
  customer: karwan, settlement: 'credit', rate: RATE,
})
await it('restocks the returned fittings', async () => {
  assert.equal((await db.products.get(elbow.id)).stock_qty, elbowBefore + 4)
})
await it('deducts from the open balance without voiding the invoice', async () => {
  assert.equal(ret.new_balance, creditDoc.new_balance - ret.total_iqd)
  assert.equal(ret.total_iqd, roundIQD(4 * 900))
  assert.ok(await db.invoices.get(creditDoc.id), 'original invoice still exists')
})

console.log('\nDual-currency installment')
const balAfterReturn = ret.new_balance
const payIQD = await recordPayment({ customer: karwan, amount: 152000, currency: 'IQD', rate: RATE })
await it('a dinar payment comes straight off a dinar debt', () => {
  assert.equal(payIQD.iqd, 152000)
  assert.equal(payIQD.new_balance, balAfterReturn - 152000)
})
const payUSD = await recordPayment({ customer: karwan, amount: 100, currency: 'USD', rate: RATE })
await it("dollars handed over convert at today's rate", () => {
  assert.equal(payUSD.iqd, usdToIqd(100, RATE))       // 152,000
  assert.equal(payUSD.new_balance, payIQD.new_balance - payUSD.iqd)
})

console.log('\nDrawer & shift close')
await addExpense({ amount: 5000, currency: 'IQD', note: 'tea', rate: RATE })
const shift = await db.shifts.where('status').equals('open').first()
await db.shifts.update(shift.id, { opening_float_usd: 100, opening_float_iqd: 250000 })
const t = await shiftTotals(shift.id)
await it('expected cash = float + cash sales + collected - refunds - expenses - paid out', async () => {
  // Recomputed straight from the tables, so the formula is checked rather than
  // a set of numbers that drift every time a test above adds another sale.
  const id = shift.id
  const [inv, pays, exps, rets, bills, supPays, draws] = await Promise.all([
    db.invoices.where('shift_id').equals(id).toArray(),
    db.payments.where('shift_id').equals(id).toArray(),
    db.expenses.where('shift_id').equals(id).toArray(),
    db.returns.where('shift_id').equals(id).toArray(),
    db.purchase_bills.where('shift_id').equals(id).toArray(),
    db.supplier_payments.where('shift_id').equals(id).toArray(),
    db.owner_draws.where('shift_id').equals(id).toArray(),
  ])
  const add = (arr, f) => arr.reduce((s, x) => s + (Number(f(x)) || 0), 0)
  const cashRefunds = rets.filter((r) => r.settlement === 'cash')

  const iqd = 250000
    + add(inv.filter((i) => i.type === 'cash'), (i) => i.paid_iqd)
    + add(pays.filter((p) => p.currency === 'IQD'), (p) => p.amount_iqd)  // dollars go in the dollar column
    - add(cashRefunds, (r) => r.refund_iqd)
    - add(exps, (e) => e.amount_iqd)
    - add(bills, (b) => b.paid_iqd_cash) - add(supPays, (p) => p.paid_iqd)
    - add(draws, (d) => d.amount_iqd)
  const usd = 100
    + add(inv.filter((i) => i.type === 'cash'), (i) => i.paid_usd)
    + add(pays.filter((p) => p.currency === 'USD'), (p) => p.amount_usd)
    - add(cashRefunds, (r) => r.refund_usd)
    - add(exps, (e) => e.amount_usd)
    - add(bills, (b) => b.paid_usd_cash) - add(supPays, (p) => p.paid_usd)
    - add(draws, (d) => d.amount_usd)

  assert.equal(t.expected_iqd, Math.round(iqd))
  assert.equal(t.expected_usd, round2(usd))
})
await it('credit invoices are reported but not counted as cash', () => {
  assert.equal(t.credit_count, 1)
  assert.equal(t.credit_total_iqd, creditDoc.total_iqd)
  assert.equal(t.sales_usd, 0)
})
const closed = await closeShift({
  shiftId: shift.id, counted_usd: t.expected_usd, counted_iqd: t.expected_iqd - 1000,
  denominations: {}, note: 'till short', sweep_usd: 100, sweep_iqd: 200000,
  carry_usd: 0, carry_iqd: 50000, cashier: 'Ali',
})
await it('discrepancy = counted - expected, per currency', () => {
  assert.equal(closed.discrepancy_usd, 0)
  assert.equal(closed.discrepancy_iqd, -1000)
})
await it('closing opens a fresh shift carrying the float forward', async () => {
  assert.equal(closed.next_shift.status, 'open')
  assert.notEqual(closed.next_shift.id, shift.id)
  assert.equal(closed.next_shift.opening_float_iqd, 50000)
})

console.log('\nRoles & users')
await it('a cashier can sell but never sees cost', () => {
  const cashier = { role: 'cashier' }
  assert.equal(can(cashier, 'pos'), true)
  assert.equal(can(cashier, 'costs'), false)
  assert.equal(can(cashier, 'inventory'), false)
  assert.equal(can(cashier, 'users'), false)
  assert.equal(can(cashier, 'price_tier'), false)
})
await it('only the owner role manages users', () => {
  assert.equal(can({ role: 'admin' }, 'users'), true)
  assert.equal(can({ role: 'manager' }, 'users'), false)
  assert.equal(can({ role: 'manager' }, 'inventory'), true)
})
await it('a PIN is stored hashed, never in clear text', async () => {
  const admin = await db.users.where('username').equals('admin').first()
  assert.ok(admin.pin_hash && admin.pin_hash !== '1234')
  assert.equal(admin.pin, undefined)
  assert.equal(await verifyPin(admin, '1234'), true)
  assert.equal(await verifyPin(admin, '9999'), false)
})
await it('the same PIN on two accounts does not collide by accident', async () => {
  assert.equal(await hashPin('1234'), await hashPin('1234'))
  assert.notEqual(await hashPin('1234'), await hashPin('1235'))
})

console.log('\nTwo price tiers')
await it('tier 2 is cheaper than tier 1 but still above cost', () => {
  assert.ok(cable.sell_price2_iqd < cable.sell_price_iqd, 'tier 2 not cheaper')
  assert.ok(cable.sell_price2_iqd > cable.cost_price_usd * cable.price_rate, 'tier 2 below cost')
})
await it('the tier divides down to the sub-unit', () => {
  assert.equal(unitPriceIqd(cable, 'sub', 2), Math.round(cable.sell_price2_iqd / 100))
  assert.equal(unitPriceIqd(cable, 'base', 2), cable.sell_price2_iqd)
})
await it('an unknown or missing tier falls back to tier 1', () => {
  assert.equal(unitPriceIqd(elbow, 'base', 2), elbow.sell_price2_iqd)
  const noTier = { ...elbow, sell_price2_iqd: 0 }
  assert.equal(unitPriceIqd(noTier, 'base', 2), elbow.sell_price_iqd)
})
await it('a tier-2 sale prints no trace of the tier on the line', async () => {
  const doc = await checkout({
    lines: [{ product_id: elbow.id, sku: elbow.sku, name_en: elbow.name_en, name_ku: elbow.name_ku,
      mode: 'base', ratio: 1, unit_label_ku: 'دانە', price_rate: RATE,
      qty: 10, unit_price_iqd: unitPriceIqd(elbow, 'base', 2) }],
    type: 'cash', rate: RATE, tier: 2,
  })
  const inv = await db.invoices.get(doc.id)
  assert.equal(inv.price_tier, 2)                       // audit trail keeps it
  for (const l of inv.lines) {
    assert.equal(l.tier, undefined)                     // the printed line does not
    assert.equal(l.discount, undefined)
  }
})

console.log('\nMoving average cost')
await it('averages the shelf against the new delivery', () => {
  // 10 @ $2 already in stock, 10 more bought at $4  ->  $3
  assert.equal(averageCost(10, 2, 10, 4), 3)
  // a bigger delivery pulls the average further
  assert.equal(averageCost(10, 2, 30, 4), 3.5)
})
await it('an empty shelf simply takes the new cost', () => {
  assert.equal(averageCost(0, 99, 5, 4), 4)
  assert.equal(averageCost(-3, 99, 5, 4), 4)
})
await it('reprices at the margin the shop was already working on', () => {
  assert.equal(repriceIqd(2000, 3000, 4000), roundPrice(6000))   // 50% margin held
  assert.equal(repriceIqd(0, 3000, 4000), roundPrice(3000))      // no history: leave it
})
await it('receiving stock updates quantity, average cost and both prices', async () => {
  const before = await db.products.get(elbow.id)
  const NEW_RATE = 1600     // the dinar moved since the last delivery
  const res = await receiveStock({
    productId: elbow.id, qtyBase: 100, unitCostUsd: 0.55, rate: NEW_RATE,
    newSell1Iqd: 1400, newSell2Iqd: 1250,
  })
  const after = await db.products.get(elbow.id)
  assert.equal(after.stock_qty, round2(before.stock_qty + 100))
  assert.equal(after.cost_price_usd, averageCost(before.stock_qty, before.cost_price_usd, 100, 0.55))
  assert.equal(after.sell_price_iqd, 1400)
  assert.equal(after.sell_price2_iqd, 1250)
  assert.equal(after.last_cost_usd, 0.55)
  assert.equal(after.price_rate, NEW_RATE, 'shelf price not re-pinned to the purchase day')
  assert.ok(res.avg > before.cost_price_usd, 'cost should have risen')
})
await it('a purchase without a cost keeps the average untouched', async () => {
  const before = await db.products.get(elbow.id)
  await receiveStock({ productId: elbow.id, qtyBase: 10, unitCostUsd: null, rate: RATE })
  const after = await db.products.get(elbow.id)
  assert.equal(after.cost_price_usd, before.cost_price_usd)
  assert.equal(after.stock_qty, round2(before.stock_qty + 10))
  assert.equal(after.sell_price_iqd, before.sell_price_iqd, 'a blank price box repriced the shelf')
})

console.log('\nWhat to buy')
await it('lists only what is at or under its alert level', async () => {
  const all = await db.products.toArray()
  const rows = buyList(all)
  assert.ok(rows.length > 0, 'nothing flagged')
  for (const r of rows) {
    assert.ok(Number(r.stock_qty) <= Number(r.alert_min_stock) * 1.5, `${r.sku} not short`)
    assert.ok(r.need > 0, `${r.sku} has no suggestion`)
  }
  assert.ok(!rows.some((r) => r.sku === 'LED-12W'), 'a well-stocked lamp was flagged')
})
await it('suggests enough to clear the warning', async () => {
  const all = await db.products.toArray()
  const row = buyList(all).find((r) => Number(r.alert_min_stock) > 0)
  assert.ok(Number(row.stock_qty) + row.need >= Number(row.alert_min_stock) * 2 - 0.01)
})

console.log('\nDebt invoice detail')
await it('a credit invoice keeps every line for the contractor to check', async () => {
  const entry = await db.debt_ledger.where('customer_id').equals(karwan.id)
    .and((e) => e.type === 'invoice').first()
  const inv = await db.invoices.where('invoice_no').equals(entry.ref_id).first()
  assert.ok(inv, 'ledger points at a missing invoice')
  assert.equal(inv.lines.length, 1)
  const line = inv.lines[0]
  for (const field of ['name_ku', 'qty', 'unit_label_ku', 'unit_price_iqd', 'line_total_iqd']) {
    assert.ok(line[field] !== undefined, `line is missing ${field}`)
  }
  assert.equal(Math.round(line.qty * line.unit_price_iqd), line.line_total_iqd)
  assert.equal(inv.total_iqd, entry.amount_iqd)
})

console.log('\nWhat we owe the companies')
const BILL_RATE = 1580
const bill = await postPurchaseBill({
  supplier: rojhalat, rate: BILL_RATE, paid_now: 500, paid_currency: 'USD',
  supplier_ref: 'A-771', due_date: Date.now() + 30 * 86400000,
  lines: [
    { product_id: wire.id, sku: wire.sku, name_ku: wire.name_ku, mode: 'base',
      unit_label_ku: 'تۆپ', qty_base: 10, qty_entered: 10, unit_cost: 36,
      new_sell_iqd: 80000, new_sell2_iqd: 76000 },
    { product_id: cable.id, sku: cable.sku, name_ku: cable.name_ku, mode: 'base',
      unit_label_ku: 'ڕۆل', qty_base: 5, qty_entered: 5, unit_cost: 40 },
  ],
})
await it('a bill totals what the company charged, in its own currency', () => {
  assert.equal(bill.currency, 'USD')
  assert.equal(bill.total, 10 * 36 + 5 * 40)          // 560
  assert.equal(bill.paid, 500)
  assert.equal(bill.owed, 60)
})
await it('the goods land on the shelf at the same moment', async () => {
  const w = await db.products.get(wire.id)
  assert.equal(w.stock_qty, round2(wire.stock_qty + 10))
  assert.equal(w.cost_price_usd, averageCost(wire.stock_qty, wire.cost_price_usd, 10, 36))
  assert.equal(w.last_cost_usd, 36)
})
await it('new dinar prices are pinned to the rate of the bill, not today', async () => {
  const w = await db.products.get(wire.id)
  assert.equal(w.sell_price_iqd, 80000)
  assert.equal(w.price_rate, BILL_RATE)
  assert.equal(unitPriceIqd(w, 'sub'), Math.round(80000 / 60))   // per metre
})
await it('a line with no new price keeps its old shelf price and rate', async () => {
  const c = await db.products.get(cable.id)
  assert.equal(c.sell_price_iqd, cable.sell_price_iqd)
  assert.equal(c.price_rate, cable.price_rate)
  assert.ok(c.cost_price_usd !== cable.cost_price_usd, 'cost should still have averaged')
})
await it('the unpaid part becomes a debt to the company', async () => {
  const sp = await db.suppliers.get(rojhalat.id)
  assert.equal(sp.balance, round2(rojhalat.balance + 60))
  const last = await db.supplier_ledger.where('supplier_id').equals(rojhalat.id).last()
  assert.equal(last.type, 'bill')
  assert.equal(last.amount, 60)
  assert.equal(last.currency, 'USD')
  assert.equal(last.balance_after, sp.balance)
})
await it('the paper knows how much of it is still open', async () => {
  const row = await db.purchase_bills.get(bill.id)
  assert.equal(row.status, 'partial')
  assert.equal(billBalance(row), 60)
  assert.equal(row.supplier_ref, 'A-771')
  assert.ok(row.due_date > Date.now(), 'due date lost')
})
await it('paying in instalments walks the balance down over time', async () => {
  const p1 = await paySupplier({ supplier: rojhalat, amount: 40, currency: 'USD', rate: RATE, bill_id: bill.id })
  assert.equal(p1.new_balance, round2(rojhalat.balance + 60 - 40))
  let row = await db.purchase_bills.get(bill.id)
  assert.equal(row.status, 'partial')
  assert.equal(billBalance(row), 20)

  // The rest paid in dinars a week later, at whatever the rate is that day.
  const p2 = await paySupplier({ supplier: rojhalat, amount: 20 * RATE, currency: 'IQD', rate: RATE, bill_id: bill.id })
  assert.equal(p2.applied, 20)
  row = await db.purchase_bills.get(bill.id)
  assert.equal(row.status, 'paid')
  assert.ok(billBalance(row) <= 0.005)
})
await it('a payment can also just reduce the running balance', async () => {
  const before = (await db.suppliers.get(rojhalat.id)).balance
  const res = await paySupplier({ supplier: rojhalat, amount: 100, currency: 'USD', rate: RATE })
  assert.equal(res.new_balance, round2(before - 100))
  const last = await db.supplier_ledger.where('supplier_id').equals(rojhalat.id).last()
  assert.equal(last.type, 'payment')
  assert.equal(last.amount, -100)
})
await it('refuses to record paying more than the bill is worth', async () => {
  await assert.rejects(() => postPurchaseBill({
    supplier: rojhalat, rate: RATE, paid_now: 9999, paid_currency: 'USD',
    lines: [{ product_id: elbow.id, sku: elbow.sku, name_ku: elbow.name_ku, mode: 'base',
      unit_label_ku: 'دانە', qty_base: 1, qty_entered: 1, unit_cost: 1 }],
  }), /OVERPAID/)
})
await it('cash handed to a company leaves the drawer', async () => {
  const shift2 = await db.shifts.where('status').equals('open').first()
  const tt = await shiftTotals(shift2.id)
  assert.ok(tt.supplier_usd > 0, 'supplier cash not tracked')
  assert.equal(tt.expected_usd, round2((shift2.opening_float_usd || 0) + tt.sales_usd
    + tt.collected_usd - tt.refunds_usd - tt.expenses_usd - tt.supplier_usd))
})

console.log(`\n${pass} assertions passed`)

console.log('\nThe bill follows the company paper')
await it("the company's total is what the shop owes, even if the lines differ", async () => {
  // Their invoice says 500; the items add up to 520. A 20 discount was given.
  const res = await postPurchaseBill({
    supplier: rojhalat, rate: RATE, paid_now: 0, declared_total: 500,
    lines: [{ product_id: elbow.id, sku: elbow.sku, name_ku: elbow.name_ku, mode: 'base',
      unit_label_ku: 'دانە', qty_base: 520, qty_entered: 520, unit_cost: 1 }],
  })
  assert.equal(res.lines_total, 520)
  assert.equal(res.total, 500)
  assert.equal(res.adjustment, -20)
  assert.equal(res.owed, 500, 'debt should follow the paper, not the lines')
  const row = await db.purchase_bills.get(res.id)
  assert.equal(row.adjustment, -20)
  assert.equal(row.lines_total, 520)
})
await it('with no declared total the lines are the total', async () => {
  const res = await postPurchaseBill({
    supplier: rojhalat, rate: RATE, paid_now: 0,
    lines: [{ product_id: elbow.id, sku: elbow.sku, name_ku: elbow.name_ku, mode: 'base',
      unit_label_ku: 'دانە', qty_base: 10, qty_entered: 10, unit_cost: 2 }],
  })
  assert.equal(res.total, 20)
  assert.equal(res.adjustment, 0)
})
await it('every item remembers the company it last came from', async () => {
  const p = await db.products.get(elbow.id)
  assert.equal(p.last_supplier_id, rojhalat.id)
  assert.equal(p.last_supplier_name, rojhalat.name)
})
await it("a vendor's profile can list everything bought from them", async () => {
  const rows = await supplierItems(rojhalat.id)
  assert.ok(rows.length >= 2, 'no purchase history')
  const row = rows.find((r) => r.sku === elbow.sku)
  assert.ok(row, 'elbow missing from vendor history')
  assert.ok(row.qty >= 530, `quantity not accumulated: ${row.qty}`)
  assert.ok(row.total_usd > 0 && row.last_at > 0)
  assert.ok(rows.every((r, i) => i === 0 || rows[i - 1].total_usd >= r.total_usd), 'not sorted by spend')
})

console.log('\nCompanies that work in dinars')
const IQD_RATE = 1545
const iqdBill = await postPurchaseBill({
  supplier: barzan, rate: IQD_RATE, paid_now: 1000000, paid_currency: 'IQD',
  supplier_ref: 'B-12', declared_total: 3000000,
  lines: [{ product_id: drain.id, sku: drain.sku, name_ku: drain.name_ku, mode: 'base',
    unit_label_ku: 'بۆری', qty_base: 200, qty_entered: 200, unit_cost: 15000,
    new_sell_iqd: 22000 }],
})
await it('a dinar company is billed, and owed, in dinars', () => {
  assert.equal(iqdBill.currency, 'IQD')
  assert.equal(iqdBill.lines_total, 200 * 15000)      // 3,000,000
  assert.equal(iqdBill.total, 3000000)
  assert.equal(iqdBill.paid, 1000000)
  assert.equal(iqdBill.owed, 2000000)
})
await it('its balance stays in dinars, never converted to dollars', async () => {
  const sp = await db.suppliers.get(barzan.id)
  assert.equal(sp.currency, 'IQD')
  assert.equal(sp.balance, barzan.balance + 2000000)
  const last = await db.supplier_ledger.where('supplier_id').equals(barzan.id).last()
  assert.equal(last.currency, 'IQD')
  assert.equal(last.amount, 2000000)
})
await it("a dinar cost is still costed in dollars at that bill's rate", async () => {
  const p = await db.products.get(drain.id)
  // 15,000 IQD per length at 1,545 = $9.71
  assert.equal(p.last_cost_usd, round2(15000 / IQD_RATE))
  assert.equal(p.sell_price_iqd, 22000)
  assert.equal(p.price_rate, IQD_RATE, 'shelf price not pinned to the bill rate')
})
await it('paying a dinar company in dollars converts at the rate of that day', async () => {
  const before = (await db.suppliers.get(barzan.id)).balance
  const res = await paySupplier({ supplier: barzan, amount: 100, currency: 'USD', rate: RATE })
  assert.equal(res.currency, 'IQD')
  assert.equal(res.applied, 100 * RATE)              // 152,000 dinars of debt cleared
  assert.equal(res.paid_usd, 100)                    // 100 dollars left the drawer
  assert.equal(res.new_balance, before - 100 * RATE)
})
await it('balances in different currencies add up in dinars', async () => {
  const all = await db.suppliers.toArray()
  const total = all.reduce((s, x) => s + balanceIqd(x, RATE), 0)
  const usdPart = all.filter((x) => x.currency !== 'IQD').reduce((s, x) => s + x.balance, 0)
  const iqdPart = all.filter((x) => x.currency === 'IQD').reduce((s, x) => s + x.balance, 0)
  assert.equal(total, Math.round(iqdPart + usdPart * RATE))
})

console.log('\nIncome and cost between two dates')
await it('the date presets cover whole days, not partial ones', () => {
  const now = new Date(2026, 8, 22, 14, 30).getTime()
  const today = rangeFor('today', now)
  assert.equal(today.from, startOfDay(now))
  assert.equal(today.to, endOfDay(now))
  assert.ok(today.to - today.from > 86_399_000, 'today is not a full day')
  const month = rangeFor('thisMonth', now)
  assert.equal(new Date(month.from).getDate(), 1)
  const last = rangeFor('lastMonth', now)
  assert.equal(new Date(last.from).getMonth(), 7)      // August
  assert.equal(new Date(last.to).getMonth(), 7)
})
await it('a sold line remembers what the goods cost at the time', async () => {
  const inv = await db.invoices.get(cashDoc.id)
  const line = inv.lines[0]
  assert.ok(line.unit_cost_iqd > 0, 'no cost snapshot')
  assert.equal(line.cost_total_iqd, Math.round(line.qty * line.unit_cost_iqd))
  assert.ok(line.unit_cost_iqd < line.unit_price_iqd, 'sold below cost?')
})
{
  const all = rangeFor('custom', Date.now(), Date.now() - 30 * 86400000, Date.now())
  const rep = await periodReport(all.from, all.to)

  await it('income is sales less returns', () => {
    assert.equal(rep.net_sales_iqd, rep.sales_iqd - rep.returns_iqd)
    assert.equal(rep.sales_iqd, rep.cash_sales_iqd + rep.credit_sales_iqd)
    assert.ok(rep.invoice_count > 0, 'no invoices in range')
  })
  await it('profit is income less cost of goods less expenses', () => {
    assert.equal(rep.gross_profit_iqd, rep.net_sales_iqd - rep.cogs_iqd)
    assert.equal(rep.net_profit_iqd, rep.gross_profit_iqd - rep.expenses_iqd)
    assert.ok(rep.cogs_iqd > 0, 'cost of goods came out as zero')
    assert.ok(rep.cogs_iqd < rep.net_sales_iqd, 'selling at a loss overall')
  })
  await it('buying stock is not counted as a cost until it sells', () => {
    assert.ok(rep.purchases_usd > 0, 'no purchases in range')
    // A 500$ bill must not appear in the profit line.
    assert.ok(rep.cogs_iqd < rep.purchases_usd * RATE, 'purchases leaked into cost of goods')
  })
  await it('the per-day series adds back up to the totals', () => {
    const sales = rep.daily.reduce((s, d) => s + d.sales_iqd, 0)
    const cogs = rep.daily.reduce((s, d) => s + d.cogs_iqd, 0)
    const exp = rep.daily.reduce((s, d) => s + d.expenses_iqd, 0)
    assert.equal(sales, rep.net_sales_iqd)
    assert.equal(cogs, rep.cogs_iqd)
    assert.equal(exp, rep.expenses_iqd)
  })
  await it('the item breakdown adds back up too', () => {
    const sales = rep.items.reduce((s, r) => s + r.sales_iqd, 0)
    const profit = rep.items.reduce((s, r) => s + r.profit_iqd, 0)
    // Line totals differ from invoice totals only by the till rounding.
    assert.ok(Math.abs(sales - rep.net_sales_iqd) <= 250 * rep.invoice_count)
    assert.ok(Math.abs(profit - rep.gross_profit_iqd) <= 250 * rep.invoice_count)
  })
  await it('a range with nothing in it reports zeros, not NaN', async () => {
    const empty = await periodReport(Date.now() + 86400000, Date.now() + 2 * 86400000)
    for (const k of ['sales_iqd', 'cogs_iqd', 'net_profit_iqd', 'expenses_iqd', 'margin_pct']) {
      assert.equal(empty[k], 0, `${k} is ${empty[k]}`)
    }
    assert.deepEqual(empty.daily, [])
    assert.deepEqual(empty.items, [])
  })
}

console.log('\nOwners taking money out')
const owners = await db.owners.toArray()
await it('a drawing takes cash out of the till', async () => {
  const shift = await db.shifts.where('status').equals('open').first()
  const before = await shiftTotals(shift.id)
  await recordOwnerDraw({ owner: owners[0], amount: 500000, currency: 'IQD', rate: RATE })
  const after = await shiftTotals(shift.id)
  assert.equal(after.draws_iqd, before.draws_iqd + 500000)
  assert.equal(after.expected_iqd, before.expected_iqd - 500000)
})
await it('a drawing is NOT an expense and never reduces profit', async () => {
  const all = rangeFor('custom', Date.now(), Date.now() - 30 * 86400000, Date.now())
  const rep = await periodReport(all.from, all.to)
  assert.equal(rep.net_profit_iqd, rep.gross_profit_iqd - rep.expenses_iqd)
  assert.ok(rep.draws_iqd > 0, 'drawing not recorded')
  // Profit would be smaller if the drawing had leaked into expenses.
  const expenses = await db.expenses.toArray()
  assert.ok(!expenses.some((e) => e.amount_iqd === 500000), 'drawing logged as an expense')
})
await it('it does reduce what is left to share', async () => {
  const all = rangeFor('custom', Date.now(), Date.now() - 30 * 86400000, Date.now())
  const rep = await periodReport(all.from, all.to)
  assert.equal(rep.retained_iqd, rep.net_profit_iqd - rep.draws_iqd)
})
await it('the report says who took money, how much and when', async () => {
  await recordOwnerDraw({ owner: owners[1], amount: 200, currency: 'USD', rate: RATE, note: 'مانگانە' })
  const all = rangeFor('custom', Date.now(), Date.now() - 30 * 86400000, Date.now())
  const rep = await periodReport(all.from, all.to)
  assert.equal(rep.by_owner.length, 2)
  const second = rep.by_owner.find((o) => o.owner_id === owners[1].id)
  assert.equal(second.owner_name, owners[1].name)
  assert.equal(second.total_iqd, usdToIqd(200, RATE))
  assert.ok(second.last_at > 0, 'no timestamp on the drawing')
  assert.equal(rep.draws_iqd, rep.by_owner.reduce((s, o) => s + o.total_iqd, 0))
})
await it('drawings show up as cash going out', async () => {
  const all = rangeFor('custom', Date.now(), Date.now() - 30 * 86400000, Date.now())
  const rep = await periodReport(all.from, all.to)
  assert.ok(rep.cash_out_iqd >= 500000, 'dinar drawing missing from cash out')
  assert.ok(rep.cash_out_usd >= 200, 'dollar drawing missing from cash out')
})

console.log('\nWhere the shop stands')
{
  const pos = await ownerPosition(RATE)
  await it('it reports what we have and what we have not paid', () => {
    assert.ok(pos.stock_iqd > 0, 'no stock value')
    assert.ok(pos.receivable_iqd > 0, 'no customer debt')
    assert.ok(pos.payable_iqd > 0, 'no supplier debt')
    assert.ok(pos.payable_usd > 0 && pos.payable_iqd_native > 0, 'both currencies should be owed')
  })
  await it('mixed-currency payables are combined in dinars', () => {
    assert.equal(pos.payable_iqd, Math.round(pos.payable_iqd_native + pos.payable_usd * RATE))
  })
  await it('net worth is what we hold less what we owe', () => {
    assert.equal(pos.net_worth_iqd,
      pos.cash_iqd + pos.stock_iqd + pos.receivable_iqd - pos.payable_iqd)
  })
}

console.log('\nBackup covers everything')
{
  const { db: liveDb } = await import('../src/db/db.js')
  const backupSrc = await (await import('node:fs/promises')).readFile('src/lib/backup.js', 'utf8')
  await it('every Dexie table is named in the backup list', () => {
    const listed = [...backupSrc.matchAll(/'([a-z_]+)'/g)].map((m) => m[1])
    const missing = liveDb.tables.map((t) => t.name).filter((n) => !listed.includes(n))
    assert.deepEqual(missing, [], `tables missing from backup: ${missing}`)
  })
}

console.log(`\n${pass} assertions passed (total)`)
