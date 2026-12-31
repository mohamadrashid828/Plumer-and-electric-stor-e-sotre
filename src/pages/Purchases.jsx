import { useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  Building2, Check, FileText, HandCoins, Pencil, Plus, Printer, Search, TriangleAlert,
} from 'lucide-react'
import { db } from '../db/db'
import { useApp } from '../state/AppContext'
import { t } from '../lib/i18n'
import { fmtDate, fmtDateTime, fmtIQD, fmtUSD, round2, usdToIqd } from '../lib/money'
import { balanceIqd, billBalance, paySupplier, supplierItems } from '../lib/service'
import { findCategory, getColor, getIcon } from '../lib/catalog'
import PurchaseBillModal from '../components/PurchaseBillModal'
import { Empty, Field, Modal, NumPad } from '../components/ui'

const LEDGER_TX = {
  bill:    { label: 'bill',      cls: 'bg-debt/15 text-debt' },
  payment: { label: 'txPayment', cls: 'bg-cash/15 text-cash' },
  opening: { label: 'txOpening', cls: 'bg-slate-500/15 text-slate-300' },
}

const STATUS = {
  paid:    'bg-cash/15 text-cash border border-cash/30',
  partial: 'bg-accent/15 text-accent border border-accent/30',
  unpaid:  'bg-debt/15 text-debt border border-debt/30',
}

const DAY = 24 * 60 * 60 * 1000

export default function Purchases() {
  const { rate, notify, user, setPrintJob, categories } = useApp()
  const [sel, setSel] = useState(null)
  const [q, setQ] = useState('')
  const [view, setView] = useState('bills')      // bills | ledger
  const [billOpen, setBillOpen] = useState(false)
  const [pay, setPay] = useState(null)           // { currency, note, bill_id }
  const [payPad, setPayPad] = useState(false)
  const [edit, setEdit] = useState(null)
  const [detail, setDetail] = useState(null)

  const suppliers = useLiveQuery(() => db.suppliers.orderBy('name').toArray(), [], [])
  const bills = useLiveQuery(
    () => (sel ? db.purchase_bills.where('supplier_id').equals(sel).reverse().sortBy('datetime') : []),
    [sel], [])
  const ledger = useLiveQuery(
    () => (sel ? db.supplier_ledger.where('supplier_id').equals(sel).sortBy('datetime') : []),
    [sel], [])

  // What this company has actually supplied, rolled up across all its bills.
  const [items, setItems] = useState([])
  useEffect(() => {
    let alive = true
    if (!sel) { setItems([]); return }
    supplierItems(sel).then((r) => { if (alive) setItems(r) })
    return () => { alive = false }
  }, [sel, bills])

  /** Each company is shown in its own currency; the shop total is in dinars. */
  const money = (v, c) => (c === 'IQD' ? fmtIQD(v || 0, { suffix: false }) : fmtUSD(v || 0))

  const filtered = useMemo(() => {
    const s = q.trim()
    if (!s) return suppliers
    return suppliers.filter((x) => x.name.includes(s) || String(x.phone || '').includes(s) ||
      String(x.company || '').includes(s))
  }, [suppliers, q])

  const current = suppliers.find((x) => x.id === sel) || null
  const totalOwedIqd = suppliers.reduce((s, x) => s + balanceIqd(x, rate), 0)
  const openBills = bills.filter((b) => b.status !== 'paid')

  const submitPayment = async (amount) => {
    try {
      const res = await paySupplier({
        supplier: current, amount, currency: pay.currency, rate,
        note: pay.note, bill_id: pay.bill_id, user,
      })
      setPayPad(false); setPay(null)
      notify(`${money(res.applied, res.currency)} · ${t('weOwe')} ${money(res.new_balance, res.currency)}`, 'ok')
    } catch (e) { notify(String(e.message || e), 'error') }
  }

  const saveSupplier = async () => {
    if (!edit.name.trim()) { notify(t('required'), 'error'); return }
    const row = {
      name: edit.name.trim(), phone: (edit.phone || '').trim(),
      company: (edit.company || '').trim(), note: (edit.note || '').trim(),
      currency: edit.currency === 'IQD' ? 'IQD' : 'USD',
    }
    if (edit.id) await db.suppliers.update(edit.id, row)
    else {
      const id = await db.suppliers.add({ ...row, balance: 0, created_at: Date.now() })
      setSel(id)
    }
    setEdit(null)
    notify(t('done'), 'ok')
  }

  return (
    <div className="screen-only grid h-[calc(100vh-124px)] grid-cols-[minmax(330px,32fr)_68fr] gap-3 p-3">
      {/* ------------------------------------------------- companies */}
      <section className="panel flex min-h-0 flex-col">
        <div className="space-y-2.5 border-b border-grid p-3">
          <div className="relative">
            <Search size={20} className="pointer-events-none absolute top-1/2 -translate-y-1/2 text-slate-500 start-3" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('search')}
              className="input h-12 w-full ps-11" />
          </div>
          <div className="flex items-center justify-between gap-2">
            <div className="rounded-xl border-2 border-debt/30 bg-debt/10 px-3 py-2">
              <span className="text-xs font-bold text-slate-400">{t('totalOwed')}</span>
              <div className="num text-lg font-extrabold text-debt">
                {fmtIQD(totalOwedIqd, { suffix: false })}
              </div>
              <div className="num text-[11px] text-slate-500">
                {fmtUSD(round2(totalOwedIqd / rate))}
              </div>
            </div>
            <button className="btn-amber h-12 px-4"
              onClick={() => setEdit({ name: '', phone: '', company: '', note: '', currency: 'USD' })}>
              <Plus size={20} /> {t('newSupplier')}
            </button>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-2.5">
          {filtered.map((x) => {
            const owing = Number(x.balance || 0) > 0
            return (
              <button key={x.id} onClick={() => setSel(x.id)}
                className={`mb-2 flex w-full items-center gap-3 rounded-xl border-2 p-3 text-start transition-all active:scale-[0.99] ${
                  sel === x.id ? 'border-accent bg-grid/40' : 'border-grid bg-canvas/60 hover:border-slate-500'}`}>
                <div className={`grid h-12 w-12 shrink-0 place-items-center rounded-xl ${
                  owing ? 'bg-debt/15 text-debt' : 'bg-cash/15 text-cash'}`}>
                  <Building2 size={23} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-base font-bold text-slate-100">{x.name}</div>
                  <div className="num truncate text-sm text-slate-500">{x.phone}</div>
                  {x.company && <div className="truncate text-xs text-slate-500">{x.company}</div>}
                </div>
                <div className="text-end">
                  <div className={`num text-lg font-extrabold ${owing ? 'text-debt' : 'text-cash'}`}>
                    {money(x.balance, x.currency)}
                  </div>
                  <div className="num text-[11px] text-slate-500">{x.currency}</div>
                </div>
              </button>
            )
          })}
          {!filtered.length && <Empty icon={Building2}>{t('noResults')}</Empty>}
        </div>
      </section>

      {/* -------------------------------------------------- statement */}
      <section className="panel flex min-h-0 flex-col">
        {!current ? (
          <Empty icon={Building2}>{t('selectSupplier')}</Empty>
        ) : (
          <>
            <div className="flex items-center gap-3 border-b border-grid p-3">
              <div className="min-w-0 flex-1">
                <h2 className="truncate text-xl font-extrabold text-slate-100">{current.name}</h2>
                <p className="num truncate text-sm text-slate-500">
                  {current.phone}{current.company ? ` · ${current.company}` : ''}
                  {` · ${current.currency === 'IQD' ? t('worksInIqd') : t('worksInUsd')}`}
                  {openBills.length ? ` · ${openBills.length} ${t('openBills')}` : ''}
                </p>
              </div>
              <div className={`rounded-xl border-2 px-4 py-2 text-end ${
                current.balance > 0 ? 'border-debt/30 bg-debt/10' : 'border-cash/30 bg-cash/10'}`}>
                <div className="text-xs font-bold text-slate-400">{t('weOwe')}</div>
                <div className={`num text-3xl font-extrabold leading-tight ${
                  current.balance > 0 ? 'text-debt' : 'text-cash'}`}>
                  {money(current.balance, current.currency)}
                </div>
                <div className="num text-sm text-slate-400">
                  {current.currency === 'IQD'
                    ? fmtUSD(round2((current.balance || 0) / rate))
                    : fmtIQD(usdToIqd(current.balance || 0, rate))}
                </div>
              </div>
              <div className="flex flex-col gap-2">
                <button className="btn-amber h-12 px-4" onClick={() => setBillOpen(true)}>
                  <Plus size={20} /> {t('newBill')}
                </button>
                <div className="flex gap-2">
                  <button className="btn-green h-11 flex-1"
                    onClick={() => setPay({ currency: 'USD', note: '', bill_id: null })}>
                    <HandCoins size={19} /> {t('payCompany')}
                  </button>
                  <button className="btn-icon h-11 w-11 border-2 border-grid"
                    onClick={() => setPrintJob({ kind: 'supplier', data: { supplier: current, ledger, bills, rate } })}>
                    <Printer size={18} />
                  </button>
                  <button className="btn-icon h-11 w-11 border-2 border-grid"
                    onClick={() => setEdit({ ...current })}>
                    <Pencil size={18} />
                  </button>
                </div>
              </div>
            </div>

            <div className="flex gap-1.5 border-b border-grid px-3 py-2">
              {[['bills', t('bills')], ['items', t('itemsFrom')], ['ledger', t('supplierStatement')]].map(([k, label]) => (
                <button key={k} onClick={() => setView(k)}
                  className={`btn h-10 px-4 text-sm ${view === k ? 'bg-grid text-slate-100' : 'text-slate-400 hover:bg-grid/40'}`}>
                  {label}
                </button>
              ))}
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto p-3">
              {view === 'items' ? (
                <div className="overflow-hidden rounded-xl border-2 border-grid">
                  <table className="w-full">
                    <thead className="bg-canvas/60">
                      <tr>
                        <th className="th text-start">{t('item')}</th>
                        <th className="th w-32 text-end">{t('totalBought')}</th>
                        <th className="th w-32 text-end">{t('lastPrice')}</th>
                        <th className="th w-32 text-end">{t('billTotal')}</th>
                        <th className="th w-32 text-end">{t('lastBought')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {items.map((r) => {
                        const c = findCategory(categories, r.category)
                        const Icon = getIcon(c.icon)
                        return (
                          <tr key={r.sku} className="h-14 border-t border-grid/50">
                            <td className="td">
                              <div className="flex items-center gap-2">
                                <div className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ${getColor(c.color).soft} border`}>
                                  <Icon size={17} />
                                </div>
                                <span className="truncate text-base font-bold text-slate-100">{r.name_ku}</span>
                              </div>
                            </td>
                            <td className="num td text-end text-base text-slate-200">
                              {r.qty} <span className="text-xs text-slate-500">{r.unit_label_ku}</span>
                            </td>
                            <td className="num td text-end text-slate-300">{fmtUSD(r.last_cost_usd)}</td>
                            <td className="num td text-end text-base font-extrabold text-slate-100">
                              {fmtUSD(r.total_usd)}
                            </td>
                            <td className="num td text-end text-xs text-slate-500">{fmtDate(r.last_at)}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                  {!items.length && <Empty icon={FileText}>{t('notBought')}</Empty>}
                </div>
              ) : view === 'bills' ? (
                <div className="space-y-2">
                  {bills.map((b) => {
                    const left = billBalance(b)
                    const late = b.due_date && left > 0 && b.due_date < Date.now()
                    return (
                      <div key={b.id} className={`rounded-xl border-2 p-3 ${
                        late ? 'border-debt/50 bg-debt/5' : 'border-grid bg-canvas/60'}`}>
                        <div className="flex items-center gap-3">
                          <button onClick={() => setDetail(b)}
                            className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-grid/50 text-slate-300 hover:text-accent">
                            <FileText size={20} />
                          </button>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="num text-base font-extrabold text-slate-100">#{b.bill_no}</span>
                              <span className={`badge ${STATUS[b.status]}`}>{t(b.status)}</span>
                              {late && (
                                <span className="badge bg-debt/20 text-debt">
                                  <TriangleAlert size={12} /> {t('overdue')}
                                </span>
                              )}
                            </div>
                            <div className="num text-xs text-slate-500">
                              {fmtDate(b.datetime)}
                              {b.supplier_ref ? ` · ${b.supplier_ref}` : ''}
                              {b.due_date ? ` · ${t('dueDate')} ${fmtDate(b.due_date)}` : ''}
                              {` · ${b.lines.length} ${t('items')}`}
                            </div>
                          </div>
                          <div className="text-end">
                            <div className="num text-lg font-extrabold text-slate-100">
                              {money(b.total, b.currency)}
                            </div>
                            {left > 0 && (
                              <div className="num text-sm font-bold text-debt">
                                {t('remaining')} {money(left, b.currency)}
                              </div>
                            )}
                          </div>
                          {left > 0 && (
                            <button className="btn-green h-11 px-3 text-sm"
                              onClick={() => setPay({ currency: b.currency, note: `#${b.bill_no}`, bill_id: b.id })}>
                              <HandCoins size={18} />
                            </button>
                          )}
                        </div>
                      </div>
                    )
                  })}
                  {!bills.length && <Empty icon={FileText}>{t('noBills')}</Empty>}
                </div>
              ) : (
                <table className="w-full">
                  <thead className="sticky top-0 bg-surface">
                    <tr className="border-b border-grid">
                      <th className="th text-start">{t('date')}</th>
                      <th className="th text-start">{t('type')}</th>
                      <th className="th text-start">{t('ref')}</th>
                      <th className="th text-start">{t('note')}</th>
                      <th className="th text-end">{t('amount')}</th>
                      <th className="th text-end">{t('balance')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ledger.map((e) => {
                      const meta = LEDGER_TX[e.type] || LEDGER_TX.opening
                      return (
                        <tr key={e.id} className="h-14 border-b border-grid/50">
                          <td className="num td text-sm text-slate-400">{fmtDateTime(e.datetime)}</td>
                          <td className="td"><span className={`badge ${meta.cls}`}>{t(meta.label)}</span></td>
                          <td className="num td text-sm text-slate-400">{e.ref_id ? `#${e.ref_id}` : '—'}</td>
                          <td className="td truncate text-sm text-slate-400">{e.note || '—'}</td>
                          <td className={`num td text-end text-base font-bold ${e.amount > 0 ? 'text-debt' : 'text-cash'}`}>
                            {e.amount > 0 ? '+' : ''}{money(e.amount, e.currency)}
                          </td>
                          <td className="num td text-end text-base font-extrabold text-slate-100">
                            {money(e.balance_after, e.currency)}
                          </td>
                        </tr>
                      )
                    })}
                    {!ledger.length && (
                      <tr><td colSpan={6}><Empty icon={FileText}>{t('noResults')}</Empty></td></tr>
                    )}
                  </tbody>
                </table>
              )}
            </div>
          </>
        )}
      </section>

      {/* ---------------------------------------------------- overlays */}
      {billOpen && current && (
        <PurchaseBillModal supplier={current} onClose={() => setBillOpen(false)} />
      )}

      <Modal open={Boolean(pay) && !payPad} onClose={() => setPay(null)} icon={HandCoins}
        title={pay?.bill_id ? t('payThisBill') : t('payCompany')}
        subtitle={current ? `${t('weOwe')} ${money(current.balance, current.currency)}` : ''} width="max-w-md">
        {pay && (
          <div className="space-y-4">
            <Field label={t('payCurrency')}>
              <div className="grid grid-cols-2 gap-2">
                {['USD', 'IQD'].map((c) => (
                  <button key={c} onClick={() => setPay({ ...pay, currency: c })}
                    className={`num btn h-16 text-xl ${pay.currency === c ? 'bg-accent text-slate-900' : 'bg-grid/50 text-slate-200'}`}>
                    {c}
                  </button>
                ))}
              </div>
            </Field>
            <Field label={t('note')}>
              <input className="input w-full" value={pay.note}
                onChange={(e) => setPay({ ...pay, note: e.target.value })} />
            </Field>
            <button className="btn-green h-16 w-full text-xl" onClick={() => setPayPad(true)}>
              <HandCoins size={24} /> {t('payAmount')}
            </button>
          </div>
        )}
      </Modal>

      <NumPad open={payPad} title={t('payCompany')} subtitle={current?.name}
        suffix={pay?.currency} allowDecimal={pay?.currency === 'USD'}
        onClose={() => setPayPad(false)} onDone={submitPayment} />

      <Modal open={Boolean(edit)} onClose={() => setEdit(null)} icon={Building2}
        title={edit?.id ? edit.name : t('newSupplier')} width="max-w-lg">
        {edit && (
          <div className="grid grid-cols-2 gap-4">
            <Field label={`${t('supplierName')} *`}>
              <input data-autofocus className="input-lg w-full" value={edit.name}
                onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
            </Field>
            <Field label={t('phone')}>
              <input className="num input-lg w-full" value={edit.phone || ''}
                onChange={(e) => setEdit({ ...edit, phone: e.target.value })} />
            </Field>
            <Field label={t('supplierCity')}>
              <input className="input w-full" value={edit.company || ''}
                onChange={(e) => setEdit({ ...edit, company: e.target.value })} />
            </Field>
            <Field label={t('note')}>
              <input className="input w-full" value={edit.note || ''}
                onChange={(e) => setEdit({ ...edit, note: e.target.value })} />
            </Field>
            <Field label={t('companyCurrency')}>
              <div className="grid grid-cols-2 gap-2">
                {['USD', 'IQD'].map((c) => (
                  <button key={c} onClick={() => setEdit({ ...edit, currency: c })}
                    className={`num btn h-12 ${(edit.currency || 'USD') === c
                      ? 'bg-accent text-slate-900' : 'bg-grid/50 text-slate-200'}`}>
                    {c}
                  </button>
                ))}
              </div>
            </Field>
            <div className="col-span-2 flex justify-end gap-2">
              <button className="btn-ghost h-14 px-6" onClick={() => setEdit(null)}>{t('cancel')}</button>
              <button className="btn-amber h-14 px-8" onClick={saveSupplier}>
                <Check size={22} /> {t('save')}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* bill detail */}
      <Modal open={Boolean(detail)} onClose={() => setDetail(null)} icon={FileText}
        title={`${t('bill')} #${detail?.bill_no || ''}`}
        subtitle={detail ? fmtDateTime(detail.datetime) : ''} width="max-w-3xl">
        {detail && (
          <div className="space-y-4">
            <div className="grid grid-cols-4 gap-2 text-sm">
              {[
                [t('supplier'), detail.supplier_name],
                [t('supplierRef'), detail.supplier_ref || '—'],
                [t('rateAtBill'), `1$ = ${Math.round(detail.rate_at_bill).toLocaleString('en-US')}`],
                [t('dueDate'), detail.due_date ? fmtDate(detail.due_date) : '—'],
              ].map(([k, v]) => (
                <div key={k} className="rounded-xl border-2 border-grid bg-canvas/60 px-3 py-2">
                  <div className="text-xs font-bold text-slate-500">{k}</div>
                  <div className="num truncate font-bold text-slate-100">{v}</div>
                </div>
              ))}
            </div>

            <div className="overflow-hidden rounded-xl border-2 border-grid">
              <table className="w-full">
                <thead className="bg-canvas/60">
                  <tr>
                    <th className="th text-start">{t('item')}</th>
                    <th className="th w-28 text-center">{t('qty')}</th>
                    <th className="th w-28 text-end">{t('purchaseCost')}</th>
                    <th className="th w-28 text-end">{t('lineTotal')}</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.lines.map((l, i) => (
                    <tr key={i} className="border-t border-grid/50">
                      <td className="td py-2 text-base font-bold text-slate-100">{l.name_ku}</td>
                      <td className="num td text-center text-base text-slate-200">
                        {l.qty_entered} <span className="text-xs text-slate-500">{l.unit_label_ku}</span>
                      </td>
                      <td className="num td text-end text-slate-300">
                        {money(l.unit_cost ?? l.unit_cost_usd, detail.currency)}
                      </td>
                      <td className="num td text-end text-base font-extrabold text-slate-100">
                        {money(l.line_total ?? l.line_total_usd, detail.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {[
                [t('billTotal'), money(detail.total, detail.currency), 'text-slate-100'],
                [t('paid'), money(detail.paid, detail.currency), 'text-cash'],
                [t('remaining'), money(billBalance(detail), detail.currency), 'text-debt'],
              ].map(([k, v, cls]) => (
                <div key={k} className="rounded-xl border-2 border-grid bg-canvas/60 px-4 py-3">
                  <div className="text-xs font-bold text-slate-500">{k}</div>
                  <div className={`num text-xl font-extrabold ${cls}`}>{v}</div>
                </div>
              ))}
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}
