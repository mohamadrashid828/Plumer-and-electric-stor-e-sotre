import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  Banknote, CreditCard, Minus, Plus, Printer, Search, ShoppingCart, Trash2, User, X,
} from 'lucide-react'
import { db } from '../db/db'
import { useApp } from '../state/AppContext'
import { pname, t } from '../lib/i18n'
import { fmtIQD, fmtUSD, round2, roundIQD } from '../lib/money'
import { findCategory, getColor, getIcon } from '../lib/catalog'
import {
  defaultMode, priceRate, stockShort, stockStatus, unitCostIqd, unitLabel, unitOptions,
  unitPriceIqd, unitPriceUsd,
} from '../lib/units'
import { cartTotalIqd, checkout } from '../lib/service'
import { useBarcodeScanner, useHotkeys } from '../lib/hooks'
import DebtorModal from '../components/DebtorModal'
import OverrideModal from '../components/OverrideModal'
import CategoryBar from '../components/CategoryBar'
import { Confirm, Dot, Empty, NumPad } from '../components/ui'

export default function POS() {
  const { rate, notify, setPrintJob, categories, user, can, dense } = useApp()
  const [cart, setCart] = useState([])
  const [customer, setCustomer] = useState(null)   // null = walk-in cash
  const [q, setQ] = useState('')
  const [cat, setCat] = useState('all')
  const [debtorOpen, setDebtorOpen] = useState(false)
  const [override, setOverride] = useState(null)
  const [pad, setPad] = useState(null)             // { field, line }
  const [askClear, setAskClear] = useState(false)
  const [lastInvoice, setLastInvoice] = useState(null)
  const [busy, setBusy] = useState(false)
  const [manualTier, setManualTier] = useState(null)
  const searchRef = useRef(null)

  /**
   * Price tier. It follows the customer on file, so the cashier does not decide
   * who gets the better price — and nothing about it reaches the receipt or the
   * customer-facing totals. A manual override exists for staff who may use it.
   */
  const tier = manualTier ?? Number(customer?.price_tier || 1)

  const products = useLiveQuery(() => db.products.toArray(), [], [])
  const customers = useLiveQuery(() => db.customers.orderBy('name').toArray(), [], [])

  useEffect(() => { searchRef.current?.focus() }, [])

  /* ------------------------------------------------------------ cart ops */

  const addProduct = useCallback((p, mode) => {
    const m = mode || defaultMode(p)
    setCart((prev) => {
      const key = `${p.id}:${m}`
      const hit = prev.find((l) => l.key === key && !l.overridden)
      if (hit) return prev.map((l) => (l.key === key && !l.overridden ? { ...l, qty: round2(l.qty + 1) } : l))
      return [...prev, {
        key, product_id: p.id, sku: p.sku, category: p.category,
        name_ku: p.name_ku, name_en: p.name_en,
        mode: m, ratio: Number(p.ratio) || 1,
        unit_label_ku: unitLabel(p, m), unit_label_en: m === 'sub' ? p.sub_unit_en : p.base_unit_en,
        qty: 1,
        unit_price_iqd: unitPriceIqd(p, m, tier),
        cost_iqd: unitCostIqd(p, m),
        price_rate: priceRate(p, rate),
        overridden: false,
      }]
    })
  }, [tier])

  // Switching customer silently re-prices the open cart. Hand-typed prices are
  // left alone: someone already decided what those lines cost.
  useEffect(() => {
    setCart((prev) => prev.map((l) => {
      if (l.overridden) return l
      const p = products.find((x) => x.id === l.product_id)
      return p ? { ...l, unit_price_iqd: unitPriceIqd(p, l.mode, tier) } : l
    }))
  }, [tier, products])

  const patchLine = (key, patch) =>
    setCart((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)))

  const removeLine = (key) => setCart((prev) => prev.filter((l) => l.key !== key))

  const bump = (line, step) =>
    patchLine(line.key, { qty: Math.max(0, round2(Number(line.qty) + step)) })

  const changeMode = (line, mode) => {
    const p = products.find((x) => x.id === line.product_id)
    if (!p) return
    patchLine(line.key, {
      mode, key: `${p.id}:${mode}`,
      unit_price_iqd: unitPriceIqd(p, mode, tier), cost_iqd: unitCostIqd(p, mode),
      price_rate: priceRate(p, rate),
      unit_label_ku: unitLabel(p, mode), unit_label_en: mode === 'sub' ? p.sub_unit_en : p.base_unit_en,
      overridden: false,
    })
  }

  /** Price edits below cost are held back until a manager PIN clears them. */
  const commitPrice = (line, priceIqd) => {
    if (!(priceIqd >= 0)) return
    if (priceIqd < line.cost_iqd - 1) {
      setOverride({ lineKey: line.key, price: priceIqd, name: pname(line), cost: line.cost_iqd })
      return
    }
    patchLine(line.key, { unit_price_iqd: Math.round(priceIqd), overridden: false })
  }

  // Dinars are what the customer pays; the till settles on a note it holds.
  const exactIQD = useMemo(() => cartTotalIqd(cart), [cart])
  const totalIQD = useMemo(() => roundIQD(exactIQD), [exactIQD])
  const totalUSD = useMemo(
    () => round2(cart.reduce((s, l) => s + (l.qty * l.unit_price_iqd) / (l.price_rate || rate), 0)),
    [cart, rate])

  /* ------------------------------------------------------------ settle */

  const settle = useCallback(async (type, forCustomer) => {
    if (!cart.length || busy) return
    setBusy(true)
    try {
      const res = await checkout({
        lines: cart, type, rate, user, tier,
        customer: type === 'credit' ? forCustomer : null,
        settle_currency: 'IQD',
      })
      const doc = { ...res, type, lines: cart.map((l) => ({ ...l })), rate,
        customer: type === 'credit' ? forCustomer : null }
      setLastInvoice(doc)
      setPrintJob({ kind: 'receipt', data: doc })      // auto-prints the 80mm ticket
      setCart([])
      setCustomer(null)
      setManualTier(null)
      notify(type === 'cash' ? fmtIQD(res.total_iqd) : `${t('onCredit')} · ${fmtIQD(res.total_iqd)}`,
        type === 'cash' ? 'ok' : 'warn')
      searchRef.current?.focus()
    } catch (e) {
      notify(String(e.message || e), 'error')
    } finally { setBusy(false) }
  }, [cart, busy, rate, notify, setPrintJob, user, tier])

  /** [F3]: the hard stop. Anonymous carts cannot become debt. */
  const onCredit = useCallback(() => {
    if (!cart.length) return
    if (!customer) { setDebtorOpen(true); return }
    settle('credit', customer)
  }, [cart.length, customer, settle])

  useHotkeys({
    F1: () => settle('cash'),
    F2: () => { searchRef.current?.focus(); searchRef.current?.select() },
    F3: onCredit,
    F4: () => { if (lastInvoice) setPrintJob({ kind: 'receipt', data: lastInvoice }) },
  })

  useBarcodeScanner((code) => {
    const p = products.find((x) => String(x.barcode) === String(code) ||
      String(x.sku).toLowerCase() === code.toLowerCase())
    if (p) { addProduct(p); setQ(''); notify(`${pname(p)} ${t('addedToCart')}`, 'ok') }
    else notify(t('noResults'), 'error')
  })

  /* ------------------------------------------------------------ search */

  const counts = useMemo(() => {
    const m = { all: products.length }
    for (const p of products) m[p.category] = (m[p.category] || 0) + 1
    return m
  }, [products])

  const visible = useMemo(() => {
    const s = q.trim().toLowerCase()
    return products
      .filter((p) => cat === 'all' || p.category === cat)
      .filter((p) => !s || (p.name_ku || '').includes(q.trim()) ||
        (p.name_en || '').toLowerCase().includes(s) ||
        String(p.sku).toLowerCase().includes(s) || String(p.barcode).includes(s))
      .sort((a, b) => (b.quick_pick || 0) - (a.quick_pick || 0) ||
        (a.name_ku || '').localeCompare(b.name_ku || '', 'ar'))
  }, [products, q, cat])

  /* ------------------------------------------------------------ render */

  return (
    <div className="screen-only grid h-[calc(100vh-124px)] grid-cols-[58fr_42fr] gap-3 p-3">
      {/* ================================================= LEFT : cart */}
      <section className="panel flex min-h-0 flex-col">
        {/* who is buying */}
        <div className="flex items-center gap-2 border-b border-grid p-3">
          <div className={`grid h-12 w-12 shrink-0 place-items-center rounded-xl ${
            customer ? 'bg-debt/15 text-debt' : 'bg-cash/15 text-cash'}`}>
            <User size={24} />
          </div>
          <select
            value={customer ? customer.id : ''}
            onChange={(e) => {
              const id = Number(e.target.value)
              setManualTier(null)
              setCustomer(id ? customers.find((c) => c.id === id) : null)
            }}
            className={`input h-12 flex-1 text-lg font-bold ${customer ? 'text-debt' : 'text-cash'}`}
          >
            <option value="">{t('walkIn')}</option>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}{c.current_debt_iqd > 0 ? ` — ${t('debtLabel')} ${fmtIQD(c.current_debt_iqd)}` : ''}
              </option>
            ))}
          </select>
          {can('price_tier') && (
            <div className="flex shrink-0 gap-1 rounded-xl bg-canvas/70 p-1" title={t('tierHint')}>
              {[1, 2].map((n) => (
                <button key={n} onClick={() => setManualTier(n)}
                  className={`num h-10 w-10 rounded-lg text-base font-extrabold transition-colors ${
                    tier === n ? 'bg-grid text-slate-100' : 'text-slate-500 hover:text-slate-300'}`}>
                  {n}
                </button>
              ))}
            </div>
          )}
          {customer && (
            <button onClick={() => { setCustomer(null); setManualTier(null) }}
              className="btn-icon h-12 w-12 border-2 border-grid">
              <X size={22} />
            </button>
          )}
        </div>

        {/* lines */}
        <div className="min-h-0 flex-1 overflow-y-auto">
          {cart.map((l) => {
            const p = products.find((x) => x.id === l.product_id)
            const opts = p ? unitOptions(p) : []
            const cc = getColor(findCategory(categories, l.category).color)
            const Icon = getIcon(findCategory(categories, l.category).icon)
            return (
              <div key={l.key} className="flex items-center gap-2.5 border-b border-grid/50 px-3 py-2.5">
                <div className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl ${cc.soft} border`}>
                  <Icon size={20} />
                </div>

                <div className="min-w-0 flex-1">
                  <div className="truncate text-base font-bold text-slate-100">{pname(l)}</div>
                  <button onClick={() => !dense && setPad({ field: 'price', line: l })}
                    className={`num text-sm font-semibold ${l.overridden ? 'text-debt' : 'text-slate-400'} ${
                      dense ? 'cursor-default' : 'hover:text-accent'}`}>
                    {fmtIQD(l.unit_price_iqd, { suffix: false })} / {l.unit_label_ku}
                  </button>
                </div>

                {/* unit switch — chips, not a dropdown */}
                {opts.length > 1 && (
                  <div className="flex shrink-0 gap-1 rounded-xl bg-canvas/70 p-1">
                    {opts.map((o) => (
                      <button key={o.mode} onClick={() => changeMode(l, o.mode)}
                        className={`rounded-lg px-2.5 py-1.5 text-sm font-bold transition-colors ${
                          l.mode === o.mode ? 'bg-accent text-slate-900' : 'text-slate-400 hover:text-slate-200'}`}>
                        {o.label}
                      </button>
                    ))}
                  </div>
                )}

                {/* Quantity: a stepper at the counter, a typed box on a PC. */}
                {dense ? (
                  <div className="flex shrink-0 items-center gap-1">
                    <input
                      className="num input h-10 w-24 py-1 text-center text-base font-extrabold"
                      inputMode="decimal"
                      value={l.qty}
                      onChange={(e) => patchLine(l.key, { qty: e.target.value.replace(/[^0-9.]/g, '') })}
                      onBlur={(e) => patchLine(l.key, { qty: Math.max(0, Number(e.target.value) || 0) })}
                      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                    />
                    <input
                      key={`${l.key}-${l.rev || 0}-${l.unit_price_iqd}`}
                      className={`num input h-10 w-28 py-1 text-center text-base font-bold ${
                        l.overridden ? 'border-debt text-debt' : ''}`}
                      inputMode="numeric"
                      defaultValue={l.unit_price_iqd}
                      onBlur={(e) => commitPrice(l, Number(e.target.value) || 0)}
                      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                    />
                  </div>
                ) : (
                  <div className="flex shrink-0 items-center gap-1">
                    <button onClick={() => bump(l, -1)} className="tap h-11 w-11 text-slate-200"><Minus size={20} /></button>
                    <button onClick={() => setPad({ field: 'qty', line: l })}
                      className="num tap h-11 w-[72px] text-lg font-extrabold text-slate-100">
                      {l.qty}
                    </button>
                    <button onClick={() => bump(l, 1)} className="tap h-11 w-11 text-slate-200"><Plus size={20} /></button>
                  </div>
                )}

                <div className="num w-28 shrink-0 text-end text-lg font-extrabold text-slate-100">
                  {fmtIQD(Math.round(l.qty * l.unit_price_iqd), { suffix: false })}
                </div>

                <button onClick={() => removeLine(l.key)}
                  className="btn-icon h-11 w-11 shrink-0 hover:bg-debt/20 hover:text-debt">
                  <Trash2 size={20} />
                </button>
              </div>
            )
          })}
          {!cart.length && <Empty icon={ShoppingCart} hint={t('emptyCartHint')}>{t('emptyCart')}</Empty>}
        </div>

        {/* totals + actions */}
        <div className="border-t border-grid p-3">
          <div className="mb-3 flex items-center justify-between rounded-2xl border-2 border-accent/25 bg-accent/5 px-5 py-3.5">
            <span className="text-base font-bold text-slate-400">{t('subtotal')}</span>
            <div className="text-end">
              <div className="num text-4xl font-extrabold leading-none text-accent">{fmtIQD(totalIQD)}</div>
              <div className="num mt-1.5 text-base font-bold text-slate-400">
                {fmtUSD(totalUSD)}
                {totalIQD !== exactIQD && (
                  <span className="ms-2 text-xs text-slate-600">
                    {t('rounding')} {totalIQD > exactIQD ? '+' : ''}{totalIQD - exactIQD}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-[1fr_1fr_auto_auto] gap-2">
            <button onClick={() => settle('cash')} disabled={!cart.length || busy}
              className="action-btn btn-green h-[72px] flex-col gap-1 text-xl">
              <Banknote size={28} /> {t('cash')}
            </button>
            <button onClick={onCredit} disabled={!cart.length || busy}
              className="action-btn btn-red h-[72px] flex-col gap-1 text-xl">
              <CreditCard size={28} /> {t('credit')}
            </button>
            <button onClick={() => lastInvoice && setPrintJob({ kind: 'receipt', data: lastInvoice })}
              disabled={!lastInvoice} className="action-sq btn-ghost h-[72px] w-[72px] flex-col gap-1 text-xs">
              <Printer size={24} /> {t('print')}
            </button>
            <button onClick={() => setAskClear(true)} disabled={!cart.length}
              className="action-sq btn-ghost h-[72px] w-[72px] flex-col gap-1 text-xs hover:bg-debt/20 hover:text-debt">
              <Trash2 size={24} />
            </button>
          </div>
        </div>
      </section>

      {/* ================================================ RIGHT : catalog */}
      <section className="panel flex min-h-0 flex-col">
        <div className="space-y-2.5 border-b border-grid p-3">
          <div className="relative">
            <Search size={20} className="pointer-events-none absolute top-1/2 -translate-y-1/2 text-slate-500 start-3" />
            <input ref={searchRef} value={q} onChange={(e) => setQ(e.target.value)}
              placeholder={t('search')} className="input h-12 w-full ps-11 text-base" />
            {q && (
              <button onClick={() => setQ('')} className="btn-icon absolute top-1/2 h-9 w-9 -translate-y-1/2 end-1.5">
                <X size={18} />
              </button>
            )}
          </div>
          <CategoryBar categories={categories} value={cat} onChange={setCat} counts={counts} />
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          <div className="tile-grid grid grid-cols-3 gap-2.5">
            {visible.map((p) => {
              const m = defaultMode(p)
              const c = findCategory(categories, p.category)
              const col = getColor(c.color)
              const Icon = getIcon(c.icon)
              const st = stockStatus(p)
              // Only an empty shelf blocks a sale. `low` is a reorder warning:
              // the last 50 sockets in the bin are still the shop's to sell.
              const empty = Number(p.stock_qty) <= 0
              return (
                <button key={p.id} onClick={() => addProduct(p)} disabled={empty}
                  className={`group flex h-[124px] flex-col rounded-2xl border-2 border-grid bg-canvas/70 p-2.5 text-start transition-all active:scale-[0.97] disabled:opacity-40 ${col.ring}`}>
                  <div className="flex items-start gap-2">
                    <div className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ${col.soft} border`}>
                      <Icon size={18} />
                    </div>
                    <span className="line-clamp-2 text-sm font-bold leading-tight text-slate-100">
                      {pname(p)}
                    </span>
                  </div>
                  <div className="mt-auto">
                    <div className="num text-xl font-extrabold leading-none text-accent">
                      {fmtIQD(unitPriceIqd(p, m, tier), { suffix: false })}
                      <span className="text-[11px] font-normal text-slate-500"> / {unitLabel(p, m)}</span>
                    </div>
                    <div className="num mt-1 text-sm font-bold text-slate-400">
                      {fmtUSD(unitPriceUsd(p, m, tier))}
                    </div>
                    <div className="mt-1 flex items-center gap-1.5">
                      <Dot status={st} />
                      <span className="num text-[11px] text-slate-500">{stockShort(p)}</span>
                    </div>
                  </div>
                </button>
              )
            })}
          </div>
          {!visible.length && <Empty icon={Search}>{t('noResults')}</Empty>}
        </div>
      </section>

      {/* ------------------------------------------------------- overlays */}
      <NumPad
        open={Boolean(pad)}
        title={pad ? pname(pad.line) : ''}
        subtitle={pad?.field === 'qty' ? t('qty') : t('price')}
        suffix={pad?.field === 'qty' ? pad.line.unit_label_ku : 'IQD'}
        initial={pad ? (pad.field === 'qty' ? pad.line.qty : pad.line.unit_price_iqd) : ''}
        allowDecimal={pad?.field === 'qty'}
        onClose={() => setPad(null)}
        onDone={(v) => {
          if (pad.field === 'qty') patchLine(pad.line.key, { qty: v })
          else commitPrice(pad.line, v)
          setPad(null)
        }}
      />

      <DebtorModal
        open={debtorOpen}
        pendingTotalIqd={totalIQD}
        canSetTier={can('price_tier')}
        onClose={() => setDebtorOpen(false)}
        onAssign={(c) => { setDebtorOpen(false); setCustomer(c); settle('credit', c) }}
      />

      <OverrideModal
        open={Boolean(override)}
        request={override}
        onClose={() => setOverride(null)}
        onApprove={(approver) => {
          patchLine(override.lineKey, {
            unit_price_iqd: Math.round(override.price), overridden: true,
            rev: (cart.find((l) => l.key === override.lineKey)?.rev || 0) + 1,
            approved_by: approver ? approver.id : null,
          })
          setOverride(null)
        }}
      />

      <Confirm open={askClear} title={t('clearCartAsk')}
        onNo={() => setAskClear(false)}
        onYes={() => { setCart([]); setCustomer(null); setManualTier(null); setAskClear(false) }} />
    </div>
  )
}
