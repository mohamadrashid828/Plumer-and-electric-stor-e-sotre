import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  ArrowRight, Building2, Check, FileText, Minus, Plus, Search, TrendingDown, TrendingUp,
  Trash2, TriangleAlert, Wallet,
} from 'lucide-react'
import { db } from '../db/db'
import { useApp } from '../state/AppContext'
import { findCategory, getColor, getIcon } from '../lib/catalog'
import { pname, t } from '../lib/i18n'
import { fmtIQD, fmtUSD, round2, usdToIqd } from '../lib/money'
import { averageCost, postPurchaseBill } from '../lib/service'
import { baseUnit, costIqd, repriceIqd, subUnit, tierPriceIqd, unitOptions } from '../lib/units'
import { Empty, Field, Modal, NumPad } from './ui'

const STEPS = ['supplier', 'money', 'total', 'paid', 'items']

/**
 * A delivery, entered in the order the paperwork arrives:
 *
 *   1. which company        2. the total on their invoice
 *   3. what was paid now    4. the items and their prices
 *
 * The company's total is what the shop owes; if the items add up to something
 * different the gap is shown and kept as an adjustment rather than quietly
 * changing either figure.
 */
export default function PurchaseBillModal({ supplier: initialSupplier, onClose }) {
  const { rate, notify, user } = useApp()
  const [step, setStep] = useState(initialSupplier ? 'money' : 'supplier')
  const [supplier, setSupplier] = useState(initialSupplier || null)
  const [supplierQ, setSupplierQ] = useState('')

  // The rate of the day the goods were bought — not today's market rate.
  const [billRate, setBillRate] = useState(String(Math.round(rate)))
  const [billDate, setBillDate] = useState(() => {
    const d = new Date()
    const pad = (n) => String(n).padStart(2, '0')
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
  })

  const [declared, setDeclared] = useState('')
  const [ref, setRef] = useState('')
  const [due, setDue] = useState('')
  const [note, setNote] = useState('')

  const [paidNow, setPaidNow] = useState('')
  const [paidCurrency, setPaidCurrency] = useState(
    initialSupplier?.currency === 'IQD' ? 'IQD' : 'USD')

  const cur = supplier?.currency === 'IQD' ? 'IQD' : 'USD'
  const dayRate = Number(billRate) > 0 ? Number(billRate) : rate

  const [lines, setLines] = useState([])
  const [q, setQ] = useState('')
  const [pad, setPad] = useState(null)
  const [busy, setBusy] = useState(false)

  const suppliers = useLiveQuery(() => db.suppliers.orderBy('name').toArray(), [], [])
  const products = useLiveQuery(() => db.products.toArray(), [], [])
  const categories = useLiveQuery(() => db.categories.orderBy('sort').toArray(), [], [])

  const supplierMatches = useMemo(() => {
    const s = supplierQ.trim()
    if (!s) return suppliers
    return suppliers.filter((x) => x.name.includes(s) || String(x.phone || '').includes(s))
  }, [suppliers, supplierQ])

  const matches = useMemo(() => {
    const s = q.trim().toLowerCase()
    if (!s) return []
    return products.filter((p) => (p.name_ku || '').includes(q.trim()) ||
      (p.name_en || '').toLowerCase().includes(s) ||
      String(p.sku).toLowerCase().includes(s) || String(p.barcode).includes(s)).slice(0, 8)
  }, [products, q])

  const addLine = (p) => {
    // Buying happens in the big unit: a coil, a roll, a 6 m length, a piece.
    setLines((prev) => [...prev, {
      key: `${p.id}:${Date.now()}`,
      product_id: p.id, sku: p.sku, name_ku: p.name_ku, category: p.category,
      mode: 'base', unit_label_ku: baseUnit(p),
      qty: 1,
      unit_cost: cur === 'IQD'
        ? Math.round((Number(p.last_cost_usd || p.cost_price_usd) || 0) * dayRate)
        : round2(Number(p.last_cost_usd || p.cost_price_usd) || 0),
      new_sell_iqd: '', new_sell2_iqd: '',
    }])
    setQ('')
  }

  const patch = (key, up) => setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...up } : l)))
  const drop = (key) => setLines((prev) => prev.filter((l) => l.key !== key))

  const changeMode = (line, mode) => {
    const p = products.find((x) => x.id === line.product_id)
    if (!p) return
    const ratio = Number(p.ratio) || 1
    patch(line.key, {
      mode,
      unit_label_ku: mode === 'sub' ? subUnit(p) : baseUnit(p),
      // Cost follows the unit: per metre is per roll divided by the ratio.
      unit_cost: mode === 'sub'
        ? round2(line.unit_cost / ratio)
        : round2(line.unit_cost * ratio),
    })
  }

  /** Per line: what this delivery does to the average cost and the shelf price. */
  const computed = useMemo(() => lines.map((l) => {
    const p = products.find((x) => x.id === l.product_id)
    if (!p) return { ...l, missing: true }
    const ratio = Number(p.ratio) || 1
    const qtyBase = l.mode === 'sub' ? round2(Number(l.qty) / ratio) : Number(l.qty)
    const costBase = l.mode === 'sub' ? round2(Number(l.unit_cost) * ratio) : round2(Number(l.unit_cost))
    const costBaseUsd = cur === 'IQD' ? round2(costBase / dayRate) : costBase
    const avg = averageCost(p.stock_qty, p.cost_price_usd, qtyBase, costBaseUsd)
    const oldCostIqd = costIqd(p)
    // The new middle cost in dinars at TODAY's rate — what the shelf must clear.
    const newCostIqd = Math.round(avg * rate)
    return {
      ...l, product: p, ratio, qtyBase, costBase, costBaseUsd, avg, oldCostIqd, newCostIqd,
      suggest1: repriceIqd(oldCostIqd, tierPriceIqd(p, 1), newCostIqd),
      suggest2: repriceIqd(oldCostIqd, tierPriceIqd(p, 2), newCostIqd),
      line_total: cur === 'IQD' ? Math.round(qtyBase * costBase) : round2(qtyBase * costBase),
      direction: costBaseUsd > Number(p.cost_price_usd) + 0.004 ? 'up'
        : costBaseUsd < Number(p.cost_price_usd) - 0.004 ? 'down' : 'same',
    }
  }), [lines, products, cur, dayRate])

  const money = (v) => (cur === 'IQD' ? fmtIQD(v, { suffix: false }) : fmtUSD(v))
  const linesTotal = cur === 'IQD'
    ? Math.round(computed.reduce((s, l) => s + (l.line_total || 0), 0))
    : round2(computed.reduce((s, l) => s + (l.line_total || 0), 0))
  const declaredTotal = declared === '' ? linesTotal
    : (cur === 'IQD' ? Math.round(Number(declared) || 0) : round2(Number(declared) || 0))
  const adjustment = cur === 'IQD'
    ? Math.round(declaredTotal - linesTotal) : round2(declaredTotal - linesTotal)
  // Cash handed over may be the other currency; convert at the bill's own rate.
  const paidInBillCur = paidCurrency === cur ? Number(paidNow) || 0
    : cur === 'USD' ? round2((Number(paidNow) || 0) / dayRate)
      : Math.round((Number(paidNow) || 0) * dayRate)
  const owed = cur === 'IQD'
    ? Math.round(declaredTotal - paidInBillCur) : round2(declaredTotal - paidInBillCur)

  const submit = async () => {
    setBusy(true)
    try {
      const payload = computed.map((l) => ({
        product_id: l.product_id, sku: l.sku, name_ku: l.name_ku, category: l.category,
        qty_base: l.qtyBase, qty_entered: Number(l.qty), mode: l.mode,
        unit_label_ku: l.unit_label_ku, unit_cost: l.costBase,
        // A blank price box means "leave the shelf price alone".
        new_sell_iqd: l.new_sell_iqd === '' ? null : Math.round(Number(l.new_sell_iqd)),
        new_sell2_iqd: l.new_sell2_iqd === '' ? null : Math.round(Number(l.new_sell2_iqd)),
      }))
      const res = await postPurchaseBill({
        supplier, lines: payload, rate: dayRate, paid_now: Number(paidNow) || 0,
        paid_currency: paidCurrency, note, supplier_ref: ref, user,
        declared_total: declared === '' ? null : declaredTotal,
        bill_date: billDate ? new Date(billDate).getTime() : null,
        due_date: due ? new Date(due).getTime() : null,
      })
      notify(`${t('billPosted')} #${res.bill_no}`, 'ok')
      onClose()
    } catch (e) {
      notify(e.message === 'OVERPAID' ? t('overpaid') : String(e.message || e), 'error')
    } finally { setBusy(false) }
  }

  const index = STEPS.indexOf(step)
  const tol = cur === 'IQD' ? 1 : 0.005
  const canNext = {
    supplier: Boolean(supplier),
    money: Number(billRate) > 0 && Boolean(billDate),
    total: true,
    paid: paidInBillCur <= declaredTotal + tol || declared === '',
    items: lines.length > 0 && !busy && paidInBillCur <= declaredTotal + tol,
  }[step]

  const Steps = () => (
    <div className="mb-5 flex items-center gap-1.5">
      {STEPS.map((k, i) => (
        <button key={k} onClick={() => i < index && setStep(k)} disabled={i > index}
          className={`flex flex-1 items-center gap-2 rounded-xl border-2 px-3 py-2 text-start transition-colors ${
            i === index ? 'border-accent bg-accent/10'
            : i < index ? 'border-cash/40 bg-cash/5 cursor-pointer' : 'border-grid bg-canvas/40 opacity-50'}`}>
          <span className={`num grid h-7 w-7 shrink-0 place-items-center rounded-lg text-sm font-extrabold ${
            i === index ? 'bg-accent text-slate-900' : i < index ? 'bg-cash text-slate-900' : 'bg-grid text-slate-400'}`}>
            {i < index ? <Check size={15} /> : i + 1}
          </span>
          <span className="truncate text-sm font-bold text-slate-200">
            {t(['stepSupplier', 'stepMoney', 'stepTotal', 'stepPaid', 'stepItems'][i])}
          </span>
        </button>
      ))}
    </div>
  )

  return (
    <>
      <Modal open onClose={onClose} icon={FileText} title={t('newBill')}
        subtitle={`${supplier ? `${supplier.name} · ` : ''}${t('rateToday')} 1$ = ${Math.round(rate).toLocaleString('en-US')}`}
        width={step === 'items' ? 'max-w-6xl' : 'max-w-2xl'}>
        <Steps />

        {/* ---------------------------------------------- 1. which company */}
        {step === 'supplier' && (
          <div className="space-y-3">
            <div className="relative">
              <Search size={19} className="pointer-events-none absolute top-1/2 -translate-y-1/2 text-slate-500 start-3" />
              <input data-autofocus value={supplierQ} onChange={(e) => setSupplierQ(e.target.value)}
                placeholder={t('selectSupplier')} className="input h-12 w-full ps-11" />
            </div>
            <div className="max-h-[44vh] space-y-2 overflow-y-auto pe-1">
              {supplierMatches.map((x) => (
                <button key={x.id} onClick={() => { setSupplier(x); setStep('total') }}
                  className={`flex w-full items-center gap-3 rounded-xl border-2 p-3 text-start transition-all active:scale-[0.99] ${
                    supplier?.id === x.id ? 'border-accent bg-grid/40' : 'border-grid bg-canvas/60 hover:border-accent'}`}>
                  <div className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-grid/50 text-slate-300">
                    <Building2 size={22} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-base font-bold text-slate-100">{x.name}</div>
                    <div className="num truncate text-sm text-slate-500">{x.phone}{x.company ? ` · ${x.company}` : ''}</div>
                  </div>
                  <div className="text-end">
                    <div className="num text-lg font-extrabold text-debt">
                      {x.currency === 'IQD'
                        ? fmtIQD(x.balance || 0, { suffix: false }) : fmtUSD(x.balance || 0)}
                    </div>
                    <div className="num text-[11px] text-slate-500">{x.currency}</div>
                  </div>
                </button>
              ))}
              {!supplierMatches.length && <Empty icon={Building2}>{t('noResults')}</Empty>}
            </div>
          </div>
        )}

        {/* ------------------------------ 2. what the bill is in, and at what rate */}
        {step === 'money' && (
          <div className="space-y-4">
            <div className="rounded-xl border-2 border-grid bg-canvas/60 px-4 py-3">
              <div className="text-sm font-bold text-slate-400">{t('companyCurrency')}</div>
              <div className="num mt-1 text-2xl font-extrabold text-accent">
                {cur} — {cur === 'IQD' ? t('worksInIqd') : t('worksInUsd')}
              </div>
              <p className="mt-1 text-xs text-slate-500">{supplier?.name}</p>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <Field label={t('billDate')}>
                <input type="date" className="num input-lg w-full" value={billDate}
                  onChange={(e) => setBillDate(e.target.value)} />
              </Field>
              <Field label={`${t('rateAtBill')}`} hint={t('rateHint')}>
                <input data-autofocus className="num input-lg w-full text-center" inputMode="numeric"
                  value={billRate}
                  onChange={(e) => setBillRate(e.target.value.replace(/[^0-9]/g, ''))} />
              </Field>
            </div>

            <p className="num text-center text-base text-slate-400">
              1$ = {Number(billRate || 0).toLocaleString('en-US')} IQD
              {Math.round(rate) !== Number(billRate) && (
                <span className="ms-2 text-xs text-slate-600">
                  ({t('rateToday')} {Math.round(rate).toLocaleString('en-US')})
                </span>
              )}
            </p>
          </div>
        )}

        {/* ------------------------------------------- 3. the paper's total */}
        {step === 'total' && (
          <div className="space-y-4">
            <Field label={`${t('declaredTotal')} (${cur})`} hint={t('stepTotal')}>
              <input data-autofocus className="num input-lg w-full py-4 text-center text-3xl"
                inputMode="decimal" value={declared}
                onChange={(e) => setDeclared(e.target.value.replace(cur === 'IQD' ? /[^0-9]/g : /[^0-9.]/g, ''))} />
            </Field>
            {declared !== '' && (
              <p className="num text-center text-base text-slate-400">
                = {cur === 'IQD' ? fmtUSD(round2(declaredTotal / dayRate)) : fmtIQD(usdToIqd(declaredTotal, dayRate))}
              </p>
            )}
            <div className="grid grid-cols-3 gap-3">
              <Field label={t('supplierRef')}>
                <input className="num input w-full" value={ref} onChange={(e) => setRef(e.target.value)} />
              </Field>
              <Field label={t('dueDate')}>
                <input type="date" className="num input w-full" value={due}
                  onChange={(e) => setDue(e.target.value)} />
              </Field>
              <Field label={t('note')}>
                <input className="input w-full" value={note} onChange={(e) => setNote(e.target.value)} />
              </Field>
            </div>
          </div>
        )}

        {/* ------------------------------------------------ 3. what we paid */}
        {step === 'paid' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between rounded-xl border-2 border-grid bg-canvas/60 px-4 py-3">
              <span className="text-base font-bold text-slate-400">{t('declaredTotal')}</span>
              <span className="num text-2xl font-extrabold text-accent">{money(declaredTotal)}</span>
            </div>
            <Field label={t('payCurrency')}>
              <div className="grid grid-cols-2 gap-2">
                {['USD', 'IQD'].map((c) => (
                  <button key={c} onClick={() => setPaidCurrency(c)}
                    className={`num btn h-14 text-xl ${paidCurrency === c ? 'bg-accent text-slate-900' : 'bg-grid/50 text-slate-200'}`}>
                    {c}
                  </button>
                ))}
              </div>
            </Field>
            <Field label={t('stepPaid')}
              hint={paidNow ? (paidCurrency === 'USD'
                ? fmtIQD(usdToIqd(paidNow, dayRate)) : fmtUSD(round2(Number(paidNow) / dayRate))) : ''}>
              <input data-autofocus className="num input-lg w-full py-4 text-center text-3xl"
                inputMode="decimal" value={paidNow}
                onChange={(e) => setPaidNow(e.target.value.replace(/[^0-9.]/g, ''))} />
            </Field>
            <div className={`flex items-center justify-between rounded-xl border-2 px-4 py-3 ${
              owed > tol ? 'border-debt/40 bg-debt/10' : 'border-cash/40 bg-cash/10'}`}>
              <span className="text-base font-bold text-slate-400">{t('remaining')}</span>
              <span className={`num text-2xl font-extrabold ${owed > tol ? 'text-debt' : 'text-cash'}`}>
                {money(owed)}
              </span>
            </div>
            {paidInBillCur > declaredTotal + tol && (
              <p className="flex items-center gap-2 text-sm font-bold text-debt">
                <TriangleAlert size={16} /> {t('overpaid')}
              </p>
            )}
          </div>
        )}

        {/* ------------------------------------------------- 4. the items */}
        {step === 'items' && (
          <div className="space-y-4">
            <div className="relative">
              <Search size={19} className="pointer-events-none absolute top-1/2 -translate-y-1/2 text-slate-500 start-3" />
              <input data-autofocus value={q} onChange={(e) => setQ(e.target.value)}
                placeholder={t('addItem')} className="input h-12 w-full ps-11" />
              {matches.length > 0 && (
                <div className="absolute z-30 mt-1.5 w-full overflow-hidden rounded-xl border-2 border-grid bg-surface shadow-2xl">
                  {matches.map((p) => {
                    const c = findCategory(categories, p.category)
                    const I = getIcon(c.icon)
                    return (
                      <button key={p.id} onClick={() => addLine(p)}
                        className="flex w-full items-center gap-2.5 px-3 py-2.5 text-start hover:bg-grid">
                        <div className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ${getColor(c.color).soft} border`}>
                          <I size={17} />
                        </div>
                        <span className="min-w-0 flex-1 truncate text-base font-bold text-slate-100">{pname(p)}</span>
                        {p.last_supplier_name && (
                          <span className="truncate text-xs text-slate-500">{p.last_supplier_name}</span>
                        )}
                        <span className="num shrink-0 text-xs text-slate-500">{baseUnit(p)}</span>
                      </button>
                    )
                  })}
                </div>
              )}
            </div>

            <div className="overflow-hidden rounded-xl border-2 border-grid">
              <table className="w-full">
                <thead className="bg-canvas/60">
                  <tr>
                    <th className="th text-start">{t('item')}</th>
                    <th className="th w-28 text-start">{t('unit')}</th>
                    <th className="th w-36 text-center">{t('purchaseQty')}</th>
                    <th className="th w-28 text-end">{t('purchaseCost')}</th>
                    <th className="th w-28 text-end">{t('lineTotal')}</th>
                    <th className="th w-32 text-end">{t('avgCost')}</th>
                    <th className="th w-32 text-end">{t('price1')}</th>
                    <th className="th w-32 text-end">{t('price2')}</th>
                    <th className="th w-10" />
                  </tr>
                </thead>
                <tbody>
                  {computed.map((l) => {
                    if (l.missing) return null
                    const opts = unitOptions(l.product)
                    return (
                      <tr key={l.key} className="border-t border-grid/50">
                        <td className="td py-2">
                          <div className="truncate text-base font-bold text-slate-100">{l.name_ku}</div>
                          <div className="num text-[11px] text-slate-500">
                            {t('fixedAt')} {Math.round(l.product.price_rate).toLocaleString('en-US')}
                          </div>
                        </td>
                        <td className="td">
                          {opts.length > 1 ? (
                            <div className="flex gap-1 rounded-lg bg-canvas/70 p-1">
                              {opts.map((o) => (
                                <button key={o.mode} onClick={() => changeMode(l, o.mode)}
                                  className={`rounded px-2 py-1 text-xs font-bold ${
                                    l.mode === o.mode ? 'bg-accent text-slate-900' : 'text-slate-400'}`}>
                                  {o.label}
                                </button>
                              ))}
                            </div>
                          ) : <span className="text-xs text-slate-400">{l.unit_label_ku}</span>}
                        </td>
                        <td className="td">
                          <div className="flex items-center justify-center gap-1">
                            <button onClick={() => patch(l.key, { qty: Math.max(0, round2(l.qty - 1)) })}
                              className="tap h-9 w-9 text-slate-300"><Minus size={16} /></button>
                            <button onClick={() => setPad({ field: 'qty', key: l.key })}
                              className="num tap h-9 w-16 text-base font-extrabold text-slate-100">{l.qty}</button>
                            <button onClick={() => patch(l.key, { qty: round2(l.qty + 1) })}
                              className="tap h-9 w-9 text-slate-300"><Plus size={16} /></button>
                          </div>
                        </td>
                        <td className="td">
                          <button onClick={() => setPad({ field: 'cost', key: l.key })}
                            className="num w-full text-end text-base font-bold text-slate-200 hover:text-accent">
                            {money(l.unit_cost)}
                          </button>
                        </td>
                        <td className="num td text-end text-base font-extrabold text-slate-100">
                          {money(l.line_total)}
                        </td>
                        <td className="td text-end">
                          <div className="num flex items-center justify-end gap-1 text-sm font-bold text-accent">
                            {l.direction === 'up' && <TrendingUp size={14} className="text-debt" />}
                            {l.direction === 'down' && <TrendingDown size={14} className="text-cash" />}
                            {fmtUSD(l.avg)}
                          </div>
                          <div className="num text-[11px] text-slate-500">
                            {fmtIQD(l.newCostIqd, { suffix: false })}
                          </div>
                        </td>
                        <td className="td">
                          <input className="num input w-full py-1 text-end text-sm" inputMode="numeric"
                            placeholder={String(l.suggest1)} value={l.new_sell_iqd}
                            onChange={(e) => patch(l.key, { new_sell_iqd: e.target.value.replace(/[^0-9]/g, '') })} />
                          <div className="num mt-0.5 text-[11px] text-slate-500">
                            {fmtIQD(tierPriceIqd(l.product, 1), { suffix: false })}
                          </div>
                        </td>
                        <td className="td">
                          <input className="num input w-full py-1 text-end text-sm" inputMode="numeric"
                            placeholder={String(l.suggest2)} value={l.new_sell2_iqd}
                            onChange={(e) => patch(l.key, { new_sell2_iqd: e.target.value.replace(/[^0-9]/g, '') })} />
                          <div className="num mt-0.5 text-[11px] text-slate-500">
                            {fmtIQD(tierPriceIqd(l.product, 2), { suffix: false })}
                          </div>
                        </td>
                        <td className="td">
                          <button onClick={() => drop(l.key)}
                            className="btn-icon h-9 w-9 hover:text-debt"><Trash2 size={17} /></button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              {!lines.length && <Empty icon={FileText}>{t('addItem')}</Empty>}
            </div>

            {lines.length > 0 && (
              <button className="btn-ghost h-10 px-3 text-sm"
                onClick={() => setLines((prev) => prev.map((l) => {
                  const c = computed.find((x) => x.key === l.key)
                  return c ? { ...l, new_sell_iqd: String(c.suggest1), new_sell2_iqd: String(c.suggest2) } : l
                }))}>
                <Check size={17} /> {t('suggested')} — {t('keepMargin')}
              </button>
            )}

            <div className="grid grid-cols-4 gap-3 border-t border-grid pt-4">
              {[
                [t('declaredTotal'), money(declaredTotal), 'text-accent'],
                [t('linesTotal'), money(linesTotal), 'text-slate-200'],
                [t('adjustment'), money(adjustment), Math.abs(adjustment) > tol ? 'text-accent' : 'text-slate-500'],
                [t('remaining'), money(owed), owed > tol ? 'text-debt' : 'text-cash'],
              ].map(([label, value, tone]) => (
                <div key={label} className="rounded-xl border-2 border-grid bg-canvas/60 px-3 py-2">
                  <div className="text-xs font-bold text-slate-500">{label}</div>
                  <div className={`num text-xl font-extrabold ${tone}`}>{value}</div>
                </div>
              ))}
            </div>

            {Math.abs(adjustment) > tol && lines.length > 0 && (
              <p className="flex items-center gap-2 text-sm font-bold text-accent">
                <TriangleAlert size={16} /> {t('mismatchWarn')}
              </p>
            )}
          </div>
        )}

        {/* ------------------------------------------------------ footer */}
        <div className="mt-5 grid grid-cols-[auto_1fr] gap-2 border-t border-grid pt-4">
          <button className="btn-ghost h-14 px-6"
            onClick={() => (index === 0 ? onClose() : setStep(STEPS[index - 1]))}>
            {index === 0 ? t('cancel') : t('back')}
          </button>
          {step === 'items' ? (
            <button className="btn-green h-14 text-lg" disabled={!canNext} onClick={submit}>
              <Check size={22} /> {t('postBill')}
            </button>
          ) : (
            <button className="btn-amber h-14 text-lg" disabled={!canNext}
              onClick={() => setStep(STEPS[index + 1])}>
              {t('next')} <ArrowRight size={22} className="rotate-180" />
            </button>
          )}
        </div>
      </Modal>

      <NumPad
        open={Boolean(pad)}
        title={pad ? lines.find((l) => l.key === pad.key)?.name_ku : ''}
        subtitle={pad?.field === 'qty' ? t('purchaseQty') : t('purchaseCost')}
        suffix={pad?.field === 'qty' ? lines.find((l) => l.key === pad.key)?.unit_label_ku : cur}
        allowDecimal={pad?.field === 'qty' || cur === 'USD'}
        initial={pad ? lines.find((l) => l.key === pad.key)?.[pad.field === 'qty' ? 'qty' : 'unit_cost'] : ''}
        onClose={() => setPad(null)}
        onDone={(v) => {
          patch(pad.key, pad.field === 'qty' ? { qty: v }
            : { unit_cost: cur === 'IQD' ? Math.round(v) : round2(v) })
          setPad(null)
        }}
      />
    </>
  )
}
