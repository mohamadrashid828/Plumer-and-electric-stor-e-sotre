import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  Check, FileText, HandCoins, Pencil, Plus, Printer, Search, User, Users,
} from 'lucide-react'
import { db } from '../db/db'
import { useApp } from '../state/AppContext'
import { pname, t } from '../lib/i18n'
import { fmtDateTime, fmtIQD, fmtUSD, round2 } from '../lib/money'
import { recordPayment } from '../lib/service'
import { findCategory, getColor, getIcon } from '../lib/catalog'
import { Empty, Field, Modal, NumPad } from '../components/ui'

const TX = {
  invoice: { label: 'txInvoice', cls: 'bg-debt/15 text-debt' },
  return:  { label: 'txReturn',  cls: 'bg-cash/15 text-cash' },
  payment: { label: 'txPayment', cls: 'bg-cash/15 text-cash' },
  opening: { label: 'txOpening', cls: 'bg-slate-500/15 text-slate-300' },
}

export default function Ledger() {
  const { rate, notify, setPrintJob, user, categories } = useApp()
  const [sel, setSel] = useState(null)
  const [q, setQ] = useState('')
  const [pay, setPay] = useState(null)      // { currency, note }
  const [payPad, setPayPad] = useState(false)
  const [edit, setEdit] = useState(null)
  const [invoice, setInvoice] = useState(null)
  const [detailed, setDetailed] = useState(true)

  const customers = useLiveQuery(() => db.customers.orderBy('name').toArray(), [], [])
  const ledger = useLiveQuery(
    () => (sel ? db.debt_ledger.where('customer_id').equals(sel).sortBy('datetime') : []),
    [sel], [],
  )

  const filtered = useMemo(() => {
    const s = q.trim()
    if (!s) return customers
    return customers.filter((c) => c.name.includes(s) || String(c.phone || '').includes(s) ||
      String(c.project_tag || '').includes(s))
  }, [customers, q])

  const current = customers.find((c) => c.id === sel) || null

  // Loaded alongside the ledger so a printed statement can carry its line items.
  const invoicesByNo = useLiveQuery(async () => {
    if (!sel) return {}
    const list = await db.invoices.where('customer_id').equals(sel).toArray()
    return Object.fromEntries(list.map((i) => [i.invoice_no, i]))
  }, [sel], {})
  const totalDebt = customers.reduce((s, c) => s + Number(c.current_debt_iqd || 0), 0)

  const submitPayment = async (amount) => {
    try {
      const res = await recordPayment({
        customer: current, amount, currency: pay.currency, rate, note: pay.note, user,
      })
      setPayPad(false)
      setPay(null)
      notify(`${fmtIQD(res.iqd)} · ${t('balance')} ${fmtIQD(res.new_balance)}`, 'ok')
    } catch (e) { notify(String(e.message || e), 'error') }
  }

  const saveCustomer = async () => {
    if (!edit.name.trim() || !edit.phone.trim()) { notify(t('required'), 'error'); return }
    const row = {
      name: edit.name.trim(), phone: edit.phone.trim(), project_tag: edit.project_tag.trim(),
      credit_limit_iqd: Number(edit.credit_limit_iqd) || 0,
      price_tier: Number(edit.price_tier) || 1,
    }
    if (edit.id) await db.customers.update(edit.id, row)
    else await db.customers.add({ ...row, current_debt_iqd: 0, created_at: Date.now() })
    setEdit(null)
    notify(t('done'), 'ok')
  }

  /** A debt line is only useful if you can see what was actually bought. */
  const openInvoice = async (invoiceNo) => {
    const inv = await db.invoices.where('invoice_no').equals(invoiceNo).first()
    if (inv) setInvoice(inv)
    else notify(t('noResults'), 'error')
  }

  return (
    <div className="screen-only grid h-[calc(100vh-124px)] grid-cols-[minmax(340px,34fr)_66fr] gap-3 p-3">
      {/* ------------------------------------------------ contractors */}
      <section className="panel flex min-h-0 flex-col">
        <div className="space-y-2.5 border-b border-grid p-3">
          <div className="relative">
            <Search size={20} className="pointer-events-none absolute top-1/2 -translate-y-1/2 text-slate-500 start-3" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('search')}
              className="input h-12 w-full ps-11" />
          </div>
          <div className="flex items-center justify-between gap-2">
            <div className="rounded-xl border-2 border-debt/30 bg-debt/10 px-3 py-2">
              <span className="text-xs font-bold text-slate-400">{t('totalDebt')}</span>
              <div className="num text-lg font-extrabold text-debt">{fmtIQD(totalDebt, { suffix: false })}</div>
            </div>
            <button className="btn-amber h-12 px-4"
              onClick={() => setEdit({ name: '', phone: '', project_tag: '', credit_limit_iqd: '1500000' })}>
              <Plus size={20} /> {t('tabCreate')}
            </button>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-2.5">
          {filtered.map((c) => {
            const owing = Number(c.current_debt_iqd || 0) > 0
            return (
              <button key={c.id} onClick={() => setSel(c.id)}
                className={`mb-2 flex w-full items-center gap-3 rounded-xl border-2 p-3 text-start transition-all active:scale-[0.99] ${
                  sel === c.id ? 'border-accent bg-grid/40' : 'border-grid bg-canvas/60 hover:border-slate-500'}`}>
                <div className={`grid h-12 w-12 shrink-0 place-items-center rounded-xl ${
                  owing ? 'bg-debt/15 text-debt' : 'bg-cash/15 text-cash'}`}>
                  <User size={23} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-base font-bold text-slate-100">{c.name}</div>
                  <div className="num truncate text-sm text-slate-500">{c.phone}</div>
                </div>
                <div className="text-end">
                  <div className={`num text-lg font-extrabold ${owing ? 'text-debt' : 'text-cash'}`}>
                    {fmtIQD(c.current_debt_iqd || 0, { suffix: false })}
                  </div>
                  <div className="num text-xs text-slate-500">
                    {fmtUSD(round2((c.current_debt_iqd || 0) / rate))}
                  </div>
                </div>
              </button>
            )
          })}
          {!filtered.length && <Empty icon={Users}>{t('noResults')}</Empty>}
        </div>
      </section>

      {/* -------------------------------------------------- statement */}
      <section className="panel flex min-h-0 flex-col">
        {!current ? (
          <Empty icon={Users}>{t('noContractor')}</Empty>
        ) : (
          <>
            <div className="flex items-center gap-3 border-b border-grid p-3">
              <div className="min-w-0 flex-1">
                <h2 className="truncate text-xl font-extrabold text-slate-100">{current.name}</h2>
                <p className="num truncate text-sm text-slate-500">
                  {current.phone}{current.project_tag ? ` · ${current.project_tag}` : ''}
                  {` · ${t('creditLimit')} ${fmtIQD(current.credit_limit_iqd || 0, { suffix: false })}`}
                </p>
              </div>
              <div className={`rounded-xl border-2 px-4 py-2 text-end ${
                current.current_debt_iqd > 0 ? 'border-debt/30 bg-debt/10' : 'border-cash/30 bg-cash/10'}`}>
                <div className="text-xs font-bold text-slate-400">{t('balance')}</div>
                <div className={`num text-3xl font-extrabold leading-tight ${
                  current.current_debt_iqd > 0 ? 'text-debt' : 'text-cash'}`}>
                  {fmtIQD(current.current_debt_iqd || 0, { suffix: false })}
                </div>
                <div className="num text-sm text-slate-400">
                  {fmtUSD(round2((current.current_debt_iqd || 0) / rate))}
                </div>
              </div>
              <div className="flex flex-col gap-2">
                <button className="btn-green h-12 px-4" onClick={() => setPay({ currency: 'IQD', note: '' })}>
                  <HandCoins size={20} /> {t('takePayment')}
                </button>
                <div className="flex gap-2">
                  <button className="btn-ghost h-11 flex-1"
                    onClick={() => setPrintJob({ kind: 'statement', data: { customer: current, ledger, rate, detailed, invoices: invoicesByNo } })}>
                    <Printer size={19} /> {t('print')}
                  </button>
                  <button onClick={() => setDetailed((d) => !d)} title={t('withDetails')}
                    className={`btn-icon h-11 w-11 border-2 ${
                      detailed ? 'border-accent/50 bg-accent/10 text-accent' : 'border-grid'}`}>
                    <FileText size={18} />
                  </button>
                  <button className="btn-icon h-11 w-11 border-2 border-grid"
                    onClick={() => setEdit({
                      ...current,
                      credit_limit_iqd: String(current.credit_limit_iqd || 0),
                      price_tier: Number(current.price_tier || 1),
                    })}>
                    <Pencil size={18} />
                  </button>
                </div>
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto">
              <table className="w-full">
                <thead className="sticky top-0 z-10 bg-surface">
                  <tr className="border-b border-grid">
                    <th className="th text-start">{t('date')}</th>
                    <th className="th text-start">{t('type')}</th>
                    <th className="th text-start">{t('ref')}</th>
                    <th className="th text-start">{t('note')}</th>
                    <th className="th text-end">{t('amount')}</th>
                    <th className="th text-end">{t('running')}</th>
                  </tr>
                </thead>
                <tbody>
                  {ledger.map((e) => {
                    const meta = TX[e.type] || TX.opening
                    const openable = e.type === 'invoice' && e.ref_id
                    return (
                      <tr key={e.id}
                        onClick={() => openable && openInvoice(e.ref_id)}
                        className={`h-14 border-b border-grid/50 ${
                          openable ? 'cursor-pointer hover:bg-canvas/60' : ''}`}>
                        <td className="num td text-sm text-slate-400">{fmtDateTime(e.datetime)}</td>
                        <td className="td"><span className={`badge ${meta.cls}`}>{t(meta.label)}</span></td>
                        <td className="num td text-sm text-slate-400">
                          {e.ref_id ? (
                            <span className={openable ? 'inline-flex items-center gap-1 font-bold text-accent' : ''}>
                              {openable && <FileText size={14} />}#{e.ref_id}
                            </span>
                          ) : '—'}
                        </td>
                        <td className="td truncate text-sm text-slate-400">{e.note || '—'}</td>
                        <td className={`num td text-end text-base font-bold ${e.amount_iqd > 0 ? 'text-debt' : 'text-cash'}`}>
                          {e.amount_iqd > 0 ? '+' : ''}{fmtIQD(e.amount_iqd, { suffix: false })}
                        </td>
                        <td className="num td text-end text-base font-extrabold text-slate-100">
                          {fmtIQD(e.balance_after_iqd, { suffix: false })}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              {!ledger.length && <Empty icon={Users}>{t('noDebt')}</Empty>}
            </div>
          </>
        )}
      </section>

      {/* --------------------------------------------------- payment */}
      <Modal open={Boolean(pay) && !payPad} onClose={() => setPay(null)} icon={HandCoins}
        title={t('paymentTitle')}
        subtitle={current ? `${t('balance')} ${fmtIQD(current.current_debt_iqd || 0)}` : ''} width="max-w-md">
        {pay && (
          <div className="space-y-4">
            <Field label={t('payCurrency')}>
              <div className="grid grid-cols-2 gap-2">
                {['IQD', 'USD'].map((c) => (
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

      <NumPad open={payPad} title={t('payAmount')} subtitle={current?.name}
        suffix={pay?.currency} allowDecimal={pay?.currency === 'USD'}
        onClose={() => setPayPad(false)} onDone={submitPayment} />

      {/* ------------------------------------------------- contractor */}
      <Modal open={Boolean(edit)} onClose={() => setEdit(null)} icon={User}
        title={edit?.id ? t('contractors') : t('tabCreate')} width="max-w-lg">
        {edit && (
          <div className="grid grid-cols-2 gap-4">
            <Field label={`${t('fullName')} *`}>
              <input data-autofocus className="input-lg w-full" value={edit.name}
                onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
            </Field>
            <Field label={`${t('phone')} *`}>
              <input className="num input-lg w-full" value={edit.phone}
                onChange={(e) => setEdit({ ...edit, phone: e.target.value })} />
            </Field>
            <Field label={t('projectTag')}>
              <input className="input w-full" value={edit.project_tag}
                onChange={(e) => setEdit({ ...edit, project_tag: e.target.value })} />
            </Field>
            <Field label={`${t('creditLimit')} (IQD)`}>
              <input className="num input w-full" inputMode="numeric" value={edit.credit_limit_iqd}
                onChange={(e) => setEdit({ ...edit, credit_limit_iqd: e.target.value })} />
            </Field>
            <Field label={t('priceTier')} hint={t('tierHint')}>
              <div className="grid grid-cols-2 gap-2">
                {[1, 2].map((n) => (
                  <button key={n} onClick={() => setEdit({ ...edit, price_tier: n })}
                    className={`num btn h-11 ${Number(edit.price_tier || 1) === n
                      ? 'bg-accent text-slate-900' : 'bg-grid/50 text-slate-200'}`}>
                    {n}
                  </button>
                ))}
              </div>
            </Field>
            <div className="col-span-2 flex justify-end gap-2">
              <button className="btn-ghost h-14 px-6" onClick={() => setEdit(null)}>{t('cancel')}</button>
              <button className="btn-amber h-14 px-8" onClick={saveCustomer}><Check size={22} /> {t('save')}</button>
            </div>
          </div>
        )}
      </Modal>
      {/* --------------------------------------------- invoice detail */}
      <Modal open={Boolean(invoice)} onClose={() => setInvoice(null)} icon={FileText}
        title={`${t('invoiceDetail')} #${invoice?.invoice_no || ''}`}
        subtitle={invoice ? fmtDateTime(invoice.datetime) : ''} width="max-w-3xl">
        {invoice && (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-2 text-sm">
              <div className="rounded-xl border-2 border-grid bg-canvas/60 px-3 py-2">
                <div className="text-xs font-bold text-slate-500">{t('customer')}</div>
                <div className="font-bold text-slate-100">{invoice.customer_name || t('walkIn')}</div>
              </div>
              <div className="rounded-xl border-2 border-grid bg-canvas/60 px-3 py-2">
                <div className="text-xs font-bold text-slate-500">{t('cashier')}</div>
                <div className="font-bold text-slate-100">{invoice.cashier || '—'}</div>
              </div>
              <div className="rounded-xl border-2 border-grid bg-canvas/60 px-3 py-2">
                <div className="text-xs font-bold text-slate-500">{t('rate')}</div>
                <div className="num font-bold text-slate-100">
                  1$ = {Math.round(invoice.rate_at_sale).toLocaleString('en-US')}
                </div>
              </div>
            </div>

            <div className="overflow-hidden rounded-xl border-2 border-grid">
              <table className="w-full">
                <thead className="bg-canvas/60">
                  <tr>
                    <th className="th text-start">{t('item')}</th>
                    <th className="th w-24 text-center">{t('qty')}</th>
                    <th className="th w-28 text-end">{t('price')}</th>
                    <th className="th w-28 text-end">{t('lineTotal')}</th>
                  </tr>
                </thead>
                <tbody>
                  {invoice.lines.map((l, i) => {
                    const c = findCategory(categories, l.category)
                    const Icon = getIcon(c.icon)
                    return (
                      <tr key={i} className="border-t border-grid/50">
                        <td className="td py-2">
                          <div className="flex items-center gap-2">
                            <div className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ${getColor(c.color).soft} border`}>
                              <Icon size={17} />
                            </div>
                            <span className="text-base font-bold text-slate-100">{pname(l)}</span>
                          </div>
                        </td>
                        <td className="num td text-center text-base font-bold text-slate-200">
                          {l.qty} <span className="text-xs text-slate-500">{l.unit_label_ku}</span>
                        </td>
                        <td className="num td text-end text-slate-300">
                          {fmtIQD(l.unit_price_iqd, { suffix: false })}
                        </td>
                        <td className="num td text-end text-base font-extrabold text-slate-100">
                          {fmtIQD(l.line_total_iqd, { suffix: false })}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            <div className="flex items-center justify-between rounded-xl border-2 border-accent/30 bg-accent/5 px-4 py-3">
              <span className="text-base font-bold text-slate-400">{t('subtotal')}</span>
              <div className="text-end">
                <div className="num text-2xl font-extrabold text-accent">{fmtIQD(invoice.total_iqd)}</div>
                <div className="num text-base text-slate-400">{fmtUSD(invoice.total_usd)}</div>
              </div>
            </div>

            <button className="btn-ghost h-12 w-full"
              onClick={() => setPrintJob({ kind: 'receipt', data: {
                ...invoice, type: invoice.type, rate: invoice.rate_at_sale,
                customer: invoice.customer_name ? { name: invoice.customer_name } : null,
              } })}>
              <Printer size={19} /> {t('print')}
            </button>
          </div>
        )}
      </Modal>
    </div>
  )
}
