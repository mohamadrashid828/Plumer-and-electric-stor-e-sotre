import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  Banknote, Check, HandCoins, Minus, PackageCheck, Plus, RotateCcw, Search, Trash2, User, X,
} from 'lucide-react'
import { db } from '../db/db'
import { useApp } from '../state/AppContext'
import { pname, t } from '../lib/i18n'
import { fmtDateTime, fmtIQD, fmtUSD, round2, roundIQD } from '../lib/money'
import { findCategory, getColor, getIcon } from '../lib/catalog'
import { defaultMode, priceRate, unitLabel, unitOptions, unitPriceIqd } from '../lib/units'
import { processReturn } from '../lib/service'
import { Empty, Field, NumPad } from '../components/ui'

export default function Returns() {
  const { rate, notify, categories, user } = useApp()
  const [customerId, setCustomerId] = useState('')
  const [lines, setLines] = useState([])
  const [q, setQ] = useState('')
  const [settlement, setSettlement] = useState('credit')
  const [refundCurrency, setRefundCurrency] = useState('IQD')
  const [pad, setPad] = useState(null)
  const [busy, setBusy] = useState(false)

  const products = useLiveQuery(() => db.products.toArray(), [], [])
  const customers = useLiveQuery(() => db.customers.orderBy('name').toArray(), [], [])
  const recent = useLiveQuery(() => db.returns.orderBy('datetime').reverse().limit(12).toArray(), [], [])

  const customer = customers.find((c) => c.id === Number(customerId)) || null

  const matches = useMemo(() => {
    const s = q.trim().toLowerCase()
    if (!s) return []
    return products.filter((p) => (p.name_ku || '').includes(q.trim()) ||
      (p.name_en || '').toLowerCase().includes(s) ||
      String(p.sku).toLowerCase().includes(s) || String(p.barcode).includes(s)).slice(0, 8)
  }, [products, q])

  const addLine = (p) => {
    const m = defaultMode(p)
    setLines((prev) => [...prev, {
      key: `${p.id}:${m}:${Date.now()}`,
      product_id: p.id, sku: p.sku, category: p.category,
      name_ku: p.name_ku, name_en: p.name_en,
      mode: m, ratio: Number(p.ratio) || 1,
      unit_label_ku: unitLabel(p, m), unit_label_en: m === 'sub' ? p.sub_unit_en : p.base_unit_en,
      qty: 1, unit_price_iqd: unitPriceIqd(p, m, Number(customer?.price_tier || 1)),
      price_rate: priceRate(p, rate),
    }])
    setQ('')
  }

  const patch = (key, p) => setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...p } : l)))

  const changeMode = (line, mode) => {
    const p = products.find((x) => x.id === line.product_id)
    if (!p) return
    patch(line.key, {
      mode,
      unit_price_iqd: unitPriceIqd(p, mode, Number(customer?.price_tier || 1)),
      unit_label_ku: unitLabel(p, mode),
      unit_label_en: mode === 'sub' ? p.sub_unit_en : p.base_unit_en,
    })
  }

  const total = roundIQD(lines.reduce((s, l) => s + Number(l.qty) * Number(l.unit_price_iqd), 0))
  const canSubmit = lines.length > 0 && (settlement === 'cash' || customer) && !busy

  const submit = async () => {
    setBusy(true)
    try {
      const res = await processReturn({ lines, customer, settlement, rate, refund_currency: refundCurrency, user })
      setLines([])
      notify(`${t('returnDone')} · ${fmtIQD(res.total_iqd)}`, 'ok')
    } catch (e) { notify(String(e.message || e), 'error') } finally { setBusy(false) }
  }

  return (
    <div className="screen-only grid h-[calc(100vh-124px)] grid-cols-[64fr_36fr] gap-3 p-3">
      <section className="panel flex min-h-0 flex-col">
        <div className="grid grid-cols-2 gap-3 border-b border-grid p-3">
          <Field label={t('customer')}>
            <div className="flex items-center gap-2">
              <div className={`grid h-12 w-12 shrink-0 place-items-center rounded-xl ${
                customer ? 'bg-debt/15 text-debt' : 'bg-slate-500/15 text-slate-400'}`}>
                <User size={23} />
              </div>
              <select className="input h-12 flex-1 text-base font-bold" value={customerId}
                onChange={(e) => setCustomerId(e.target.value)}>
                <option value="">{t('walkIn')}</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}{c.current_debt_iqd > 0 ? ` — ${t('debtLabel')} ${fmtIQD(c.current_debt_iqd)}` : ''}
                  </option>
                ))}
              </select>
            </div>
          </Field>
          <Field label={t('item')}>
            <div className="relative">
              <Search size={20} className="pointer-events-none absolute top-1/2 -translate-y-1/2 text-slate-500 start-3" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('search')}
                className="input h-12 w-full ps-11" />
              {matches.length > 0 && (
                <div className="absolute z-20 mt-1.5 w-full overflow-hidden rounded-xl border-2 border-grid bg-surface shadow-2xl">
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
                        <span className="num shrink-0 font-bold text-accent">{fmtUSD(p.sell_price_usd)}</span>
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          </Field>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {lines.map((l) => {
            const p = products.find((x) => x.id === l.product_id)
            const opts = p ? unitOptions(p) : []
            const c = findCategory(categories, l.category)
            const I = getIcon(c.icon)
            return (
              <div key={l.key} className="flex items-center gap-2.5 border-b border-grid/50 px-3 py-2.5">
                <div className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl ${getColor(c.color).soft} border`}>
                  <I size={20} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-base font-bold text-slate-100">{pname(l)}</div>
                  <button onClick={() => setPad({ field: 'price', line: l })}
                    className="num text-sm text-slate-400 hover:text-accent">
                    {fmtIQD(l.unit_price_iqd, { suffix: false })} / {l.unit_label_ku}
                  </button>
                </div>
                {opts.length > 1 && (
                  <div className="flex shrink-0 gap-1 rounded-xl bg-canvas/70 p-1">
                    {opts.map((o) => (
                      <button key={o.mode} onClick={() => changeMode(l, o.mode)}
                        className={`rounded-lg px-2.5 py-1.5 text-sm font-bold ${
                          l.mode === o.mode ? 'bg-accent text-slate-900' : 'text-slate-400'}`}>
                        {o.label}
                      </button>
                    ))}
                  </div>
                )}
                <div className="flex shrink-0 items-center gap-1">
                  <button onClick={() => patch(l.key, { qty: Math.max(0, round2(l.qty - 1)) })}
                    className="tap h-11 w-11 text-slate-200"><Minus size={20} /></button>
                  <button onClick={() => setPad({ field: 'qty', line: l })}
                    className="num tap h-11 w-[72px] text-lg font-extrabold text-slate-100">{l.qty}</button>
                  <button onClick={() => patch(l.key, { qty: round2(l.qty + 1) })}
                    className="tap h-11 w-11 text-slate-200"><Plus size={20} /></button>
                </div>
                <div className="num w-28 shrink-0 text-end text-lg font-extrabold text-cash">
                  {fmtIQD(Math.round(l.qty * l.unit_price_iqd), { suffix: false })}
                </div>
                <button onClick={() => setLines((prev) => prev.filter((x) => x.key !== l.key))}
                  className="btn-icon h-11 w-11 shrink-0 hover:bg-debt/20 hover:text-debt"><Trash2 size={20} /></button>
              </div>
            )
          })}
          {!lines.length && <Empty icon={PackageCheck} hint={t('emptyCartHint')}>{t('returnTitle')}</Empty>}
        </div>

        <div className="border-t border-grid p-3">
          <div className="mb-3 flex items-center justify-between rounded-2xl border-2 border-cash/25 bg-cash/5 px-5 py-3.5">
            <span className="text-base font-bold text-slate-400">{t('subtotal')}</span>
            <div className="text-end">
              <div className="num text-4xl font-extrabold leading-none text-cash">{fmtIQD(total)}</div>
              <div className="num mt-1.5 text-base font-bold text-slate-400">
                {fmtUSD(round2(total / rate))}
              </div>
            </div>
          </div>

          <div className="mb-3 grid grid-cols-2 gap-2">
            <button onClick={() => setSettlement('credit')}
              className={`btn h-16 text-lg ${settlement === 'credit' ? 'bg-accent text-slate-900' : 'bg-grid/50 text-slate-200'}`}>
              <HandCoins size={24} /> {t('creditDeduct')}
            </button>
            <button onClick={() => setSettlement('cash')}
              className={`btn h-16 text-lg ${settlement === 'cash' ? 'bg-accent text-slate-900' : 'bg-grid/50 text-slate-200'}`}>
              <Banknote size={24} /> {t('cashRefund')}
            </button>
          </div>

          {settlement === 'cash' && (
            <div className="mb-3 flex items-center gap-2">
              <span className="text-sm font-bold text-slate-400">{t('payCurrency')}</span>
              {['IQD', 'USD'].map((c) => (
                <button key={c} onClick={() => setRefundCurrency(c)}
                  className={`num btn px-4 py-1.5 ${refundCurrency === c ? 'bg-cash text-slate-900' : 'bg-grid/50 text-slate-200'}`}>
                  {c}
                </button>
              ))}
            </div>
          )}
          {settlement === 'credit' && !customer && (
            <p className="mb-2 flex items-center gap-2 text-sm font-bold text-debt">
              <X size={16} /> {t('noContractor')}
            </p>
          )}

          <button className="btn-green h-16 w-full text-xl" disabled={!canSubmit} onClick={submit}>
            <Check size={26} /> {t('processReturn')}
          </button>
        </div>
      </section>

      <section className="panel flex min-h-0 flex-col">
        <div className="border-b border-grid p-3 text-base font-extrabold text-slate-100">{t('lastReturns')}</div>
        <div className="min-h-0 flex-1 overflow-y-auto p-2.5">
          {recent.map((r) => (
            <div key={r.id} className="mb-2 rounded-xl border-2 border-grid bg-canvas/60 p-3">
              <div className="flex items-center justify-between">
                <span className="truncate text-base font-bold text-slate-100">
                  {r.customer_name || t('walkIn')}
                </span>
                <span className="num text-lg font-extrabold text-cash">{fmtIQD(r.total_iqd)}</span>
              </div>
              <div className="mt-1 flex items-center justify-between">
                <span className="num text-xs text-slate-500">{fmtDateTime(r.datetime)}</span>
                <span className={`badge ${r.settlement === 'cash' ? 'bg-cash/15 text-cash' : 'bg-accent/15 text-accent'}`}>
                  {r.settlement === 'cash' ? t('cashRefund') : t('creditDeduct')}
                </span>
              </div>
              <div className="mt-1.5 text-xs text-slate-500">
                {r.lines.map((l) => `${l.name_ku || l.name_en} ×${l.qty}`).join(' · ')}
              </div>
            </div>
          ))}
          {!recent.length && <Empty icon={RotateCcw}>{t('noResults')}</Empty>}
        </div>
      </section>

      <NumPad
        open={Boolean(pad)}
        title={pad ? pname(pad.line) : ''}
        subtitle={pad?.field === 'qty' ? t('qty') : t('price')}
        suffix={pad?.field === 'qty' ? pad.line.unit_label_ku : 'IQD'}
        initial={pad ? (pad.field === 'qty' ? pad.line.qty : pad.line.unit_price_iqd) : ''}
        allowDecimal={pad?.field === 'qty'}
        onClose={() => setPad(null)}
        onDone={(v) => {
          patch(pad.line.key, pad.field === 'qty' ? { qty: v } : { unit_price_iqd: Math.round(v) })
          setPad(null)
        }}
      />
    </div>
  )
}
