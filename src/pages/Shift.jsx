import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  Calculator, Check, CircleCheck, Minus, Plus, Printer, Receipt, TrendingDown, TrendingUp,
} from 'lucide-react'
import { db } from '../db/db'
import { useApp } from '../state/AppContext'
import { t } from '../lib/i18n'
import { fmtDateTime, fmtIQD, fmtUSD, round2 } from '../lib/money'
import { addExpense, closeShift, shiftTotals } from '../lib/service'
import { exportBackup } from '../lib/backup'
import { Confirm, Field, Modal, NumPad } from '../components/ui'

const USD_DENOMS = [100, 50, 20, 10, 5, 1]
const IQD_DENOMS = [50000, 25000, 10000, 5000, 1000]

const toneFor = (s) => (s === 'matched' ? 'text-cash' : s === 'shortage' ? 'text-debt' : 'text-accent')

/**
 * Declared at module scope on purpose: defining these inside the page would
 * remount the inputs on every keystroke and steal focus mid-count.
 */
function Line({ label, usd, iqd, tone = 'text-slate-200', icon: Icon }) {
  return (
    <div className="flex items-center justify-between border-b border-grid/50 py-2.5 last:border-0">
      <span className="flex items-center gap-2 text-sm font-bold text-slate-400">
        {Icon && <Icon size={16} className="opacity-70" />}{label}
      </span>
      <span className="flex items-center gap-4">
        <span className={`num w-32 text-end text-base font-bold ${tone}`}>{fmtIQD(iqd, { suffix: false })}</span>
        <span className={`num w-24 text-end text-base font-bold ${tone}`}>{fmtUSD(usd)}</span>
      </span>
    </div>
  )
}

function Counter({ denoms, count, setCount, label, fmt }) {
  return (
    <div>
      <div className="num mb-2 text-sm font-extrabold text-slate-400">{label}</div>
      {denoms.map((d) => {
        const n = Number(count[d]) || 0
        const set = (v) => setCount({ ...count, [d]: String(Math.max(0, v)) })
        return (
          <div key={d} className="mb-1.5 flex items-center gap-1.5">
            <span className="num w-16 text-end text-sm font-bold text-slate-400">{fmt(d)}</span>
            <button onClick={() => set(n - 1)} className="tap h-10 w-10 text-slate-300"><Minus size={17} /></button>
            <input className="num input h-10 w-16 py-1 text-center text-base font-bold" inputMode="numeric"
              value={count[d] ?? ''}
              onChange={(e) => setCount({ ...count, [d]: e.target.value.replace(/[^0-9]/g, '') })} />
            <button onClick={() => set(n + 1)} className="tap h-10 w-10 text-slate-300"><Plus size={17} /></button>
            <span className="num flex-1 text-end text-sm text-slate-400">{(d * n).toLocaleString('en-US')}</span>
          </div>
        )
      })}
    </div>
  )
}

export default function Shift() {
  const { rate, notify, setPrintJob, activeShift, user } = useApp()
  const [usdCount, setUsdCount] = useState({})
  const [iqdCount, setIqdCount] = useState({})
  const [note, setNote] = useState('')
  const [sweep, setSweep] = useState({ usd: '', iqd: '' })
  const [carry, setCarry] = useState({ usd: '', iqd: '' })
  const [cashier, setCashier] = useState(user?.name || '')
  const [expense, setExpense] = useState(null)
  const [expensePad, setExpensePad] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [askBackup, setAskBackup] = useState(false)

  const totals = useLiveQuery(
    () => (activeShift ? shiftTotals(activeShift.id) : null), [activeShift?.id], null)

  const expenses = useLiveQuery(
    () => (activeShift ? db.expenses.where('shift_id').equals(activeShift.id).reverse().toArray() : []),
    [activeShift?.id], [])

  const countedUSD = useMemo(
    () => round2(USD_DENOMS.reduce((s, d) => s + d * (Number(usdCount[d]) || 0), 0)), [usdCount])
  const countedIQD = useMemo(
    () => IQD_DENOMS.reduce((s, d) => s + d * (Number(iqdCount[d]) || 0), 0), [iqdCount])

  const discUSD = totals ? round2(countedUSD - totals.expected_usd) : 0
  const discIQD = totals ? Math.round(countedIQD - totals.expected_iqd) : 0
  const state = (d) => (Math.abs(d) < 0.005 ? 'matched' : d < 0 ? 'shortage' : 'overage')
  const overall = (() => {
    const a = state(discUSD), b = state(discIQD)
    if (a === 'shortage' || b === 'shortage') return 'shortage'
    if (a === 'overage' || b === 'overage') return 'overage'
    return 'matched'
  })()
  const needsNote = overall === 'shortage'

  const submitExpense = async (amount) => {
    try {
      await addExpense({ amount, currency: expense.currency, note: expense.note, rate, user })
      setExpensePad(false)
      setExpense(null)
      notify(t('done'), 'ok')
    } catch (e) { notify(String(e.message || e), 'error') }
  }

  const doClose = async () => {
    if (needsNote && !note.trim()) { notify(t('shortageNote'), 'error'); return }
    const res = await closeShift({
      shiftId: activeShift.id,
      counted_usd: countedUSD, counted_iqd: countedIQD,
      denominations: { usd: usdCount, iqd: iqdCount },
      note,
      sweep_usd: Number(sweep.usd) || 0, sweep_iqd: Number(sweep.iqd) || 0,
      carry_usd: Number(carry.usd) || 0, carry_iqd: Number(carry.iqd) || 0,
      cashier, user,
    })
    setConfirmOpen(false)
    setPrintJob({ kind: 'zreport', data: {
      ...res, closed_at: Date.now(), rate, cashier, note,
      sweep_usd: Number(sweep.usd) || 0, sweep_iqd: Number(sweep.iqd) || 0,
      carry_usd: Number(carry.usd) || 0, carry_iqd: Number(carry.iqd) || 0,
    } })
    setUsdCount({}); setIqdCount({}); setNote('')
    setSweep({ usd: '', iqd: '' }); setCarry({ usd: '', iqd: '' })
    notify(t('shiftClosed'), 'ok')
    // Closing a shift is the natural moment to force a local backup.
    setTimeout(() => setAskBackup(true), 900)
  }

  if (!activeShift || !totals) {
    return <div className="screen-only p-8 text-center text-slate-500">…</div>
  }

  return (
    <div className="screen-only grid h-[calc(100vh-124px)] grid-cols-[44fr_56fr] gap-3 overflow-y-auto p-3">
      {/* ------------------------------------------------- expected */}
      <section className="space-y-3">
        <div className="panel p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-lg font-extrabold text-slate-100">
              <Calculator size={21} className="text-accent" /> {t('shiftTitle')}
            </h2>
            <span className="num text-xs text-slate-500">{t('openedAt')} {fmtDateTime(activeShift.opened_at)}</span>
          </div>
          <div className="flex justify-end gap-4 border-b border-grid pb-1.5 text-xs font-bold text-slate-500">
            <span className="num w-32 text-end">IQD</span><span className="num w-24 text-end">USD</span>
          </div>
          <Line label={t('openingFloat')} usd={activeShift.opening_float_usd || 0} iqd={activeShift.opening_float_iqd || 0} />
          <Line label={`${t('cashInvoices')} (${totals.invoice_count - totals.credit_count})`}
            usd={totals.sales_usd} iqd={totals.sales_iqd} tone="text-cash" icon={Receipt} />
          <Line label={t('debtCollected')} usd={totals.collected_usd} iqd={totals.collected_iqd} tone="text-cash" />
          <Line label={t('cashRefunds')} usd={-totals.refunds_usd} iqd={-totals.refunds_iqd} tone="text-debt" />
          <Line label={t('pettyExpenses')} usd={-totals.expenses_usd} iqd={-totals.expenses_iqd} tone="text-debt" />
          <Line label={t('payCompany')} usd={-totals.supplier_usd} iqd={-totals.supplier_iqd} tone="text-debt" />

          <div className="mt-3 flex items-center justify-between rounded-xl border-2 border-accent/30 bg-accent/10 px-4 py-3">
            <span className="text-base font-extrabold text-accent">{t('expectedCash')}</span>
            <span className="flex items-center gap-4">
              <span className="num w-32 text-end text-lg font-extrabold text-accent">
                {fmtIQD(totals.expected_iqd, { suffix: false })}
              </span>
              <span className="num w-24 text-end text-lg font-extrabold text-accent">
                {fmtUSD(totals.expected_usd)}
              </span>
            </span>
          </div>
          <p className="num mt-2.5 text-xs text-slate-500">
            {t('creditSales')}: {totals.credit_count} · {fmtIQD(totals.credit_total_iqd)}
          </p>
        </div>

        <div className="panel p-4">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-base font-extrabold text-slate-100">{t('pettyExpenses')}</h3>
            <button className="btn-ghost h-11 px-4" onClick={() => setExpense({ currency: 'IQD', note: '' })}>
              <Plus size={19} /> {t('addExpense')}
            </button>
          </div>
          <div className="max-h-40 overflow-y-auto">
            {expenses.map((e) => (
              <div key={e.id} className="flex items-center justify-between border-b border-grid/50 py-2 text-sm last:border-0">
                <span className="truncate text-slate-300">{e.note || '—'}</span>
                <span className="num shrink-0 ps-2 font-bold text-debt">
                  {e.currency === 'USD' ? fmtUSD(e.amount_usd) : fmtIQD(e.amount_iqd)}
                </span>
              </div>
            ))}
            {!expenses.length && <p className="py-4 text-center text-sm text-slate-600">—</p>}
          </div>
        </div>
      </section>

      {/* -------------------------------------------------- counting */}
      <section className="space-y-3">
        <div className="panel p-4">
          <h3 className="mb-3 text-base font-extrabold text-slate-100">{t('denomCounter')}</h3>
          <div className="grid grid-cols-2 gap-5">
            <Counter denoms={IQD_DENOMS} count={iqdCount} setCount={setIqdCount} label="IQD"
              fmt={(d) => `${d / 1000}k`} />
            <Counter denoms={USD_DENOMS} count={usdCount} setCount={setUsdCount} label="USD"
              fmt={(d) => `$${d}`} />
          </div>
          <div className="mt-3 grid grid-cols-2 gap-5 border-t border-grid pt-3">
            <div className="flex justify-between">
              <span className="text-sm font-bold text-slate-400">{t('countedCash')}</span>
              <span className="num text-lg font-extrabold text-slate-100">{fmtIQD(countedIQD, { suffix: false })}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-sm font-bold text-slate-400">{t('countedCash')}</span>
              <span className="num text-lg font-extrabold text-slate-100">{fmtUSD(countedUSD)}</span>
            </div>
          </div>
        </div>

        {/* discrepancy — the one number the owner actually looks at */}
        <div className={`panel border-2 p-4 ${
          overall === 'matched' ? 'border-cash/40' : overall === 'shortage' ? 'border-debt/50' : 'border-accent/50'}`}>
          <div className="flex items-center justify-between">
            <span className="text-base font-extrabold text-slate-100">{t('discrepancy')}</span>
            <span className={`badge px-3 py-1.5 text-sm ${
              overall === 'matched' ? 'bg-cash/15 text-cash'
              : overall === 'shortage' ? 'bg-debt/15 text-debt' : 'bg-accent/15 text-accent'}`}>
              {overall === 'matched' ? <CircleCheck size={17} />
                : overall === 'shortage' ? <TrendingDown size={17} /> : <TrendingUp size={17} />}
              {t(overall)}
            </span>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <div className="rounded-xl border-2 border-grid bg-canvas/60 px-4 py-3">
              <div className="num text-xs font-bold text-slate-500">IQD</div>
              <div className={`num text-2xl font-extrabold ${toneFor(state(discIQD))}`}>
                {discIQD > 0 ? '+' : ''}{fmtIQD(discIQD, { suffix: false })}
              </div>
            </div>
            <div className="rounded-xl border-2 border-grid bg-canvas/60 px-4 py-3">
              <div className="num text-xs font-bold text-slate-500">USD</div>
              <div className={`num text-2xl font-extrabold ${toneFor(state(discUSD))}`}>
                {discUSD > 0 ? '+' : ''}{fmtUSD(discUSD)}
              </div>
            </div>
          </div>
          {needsNote && (
            <div className="mt-3">
              <Field label={t('shortageNote')}>
                <textarea rows={2} className="input w-full" value={note} onChange={(e) => setNote(e.target.value)} />
              </Field>
            </div>
          )}
        </div>

        <div className="panel p-4">
          <div className="grid grid-cols-2 gap-4">
            <Field label={`${t('cashSweep')} · IQD`}>
              <input className="num input w-full" inputMode="numeric" value={sweep.iqd}
                onChange={(e) => setSweep({ ...sweep, iqd: e.target.value })} />
            </Field>
            <Field label={`${t('cashSweep')} · USD`}>
              <input className="num input w-full" inputMode="decimal" value={sweep.usd}
                onChange={(e) => setSweep({ ...sweep, usd: e.target.value })} />
            </Field>
            <Field label={`${t('carryFloat')} · IQD`}>
              <input className="num input w-full" inputMode="numeric" value={carry.iqd}
                onChange={(e) => setCarry({ ...carry, iqd: e.target.value })} />
            </Field>
            <Field label={`${t('carryFloat')} · USD`}>
              <input className="num input w-full" inputMode="decimal" value={carry.usd}
                onChange={(e) => setCarry({ ...carry, usd: e.target.value })} />
            </Field>
            <Field label={t('cashier')}>
              <input className="input w-full" value={cashier} onChange={(e) => setCashier(e.target.value)} />
            </Field>
            <div className="flex items-end">
              <button className="btn-amber h-[46px] w-full text-base" onClick={() => setConfirmOpen(true)}>
                <Printer size={20} /> {t('closeShift')}
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* -------------------------------------------------- overlays */}
      <Modal open={Boolean(expense) && !expensePad} onClose={() => setExpense(null)}
        title={t('addExpense')} width="max-w-md">
        {expense && (
          <div className="space-y-4">
            <Field label={t('payCurrency')}>
              <div className="grid grid-cols-2 gap-2">
                {['IQD', 'USD'].map((c) => (
                  <button key={c} onClick={() => setExpense({ ...expense, currency: c })}
                    className={`num btn h-16 text-xl ${expense.currency === c ? 'bg-accent text-slate-900' : 'bg-grid/50 text-slate-200'}`}>
                    {c}
                  </button>
                ))}
              </div>
            </Field>
            <Field label={t('note')}>
              <input data-autofocus className="input w-full" value={expense.note}
                onChange={(e) => setExpense({ ...expense, note: e.target.value })} />
            </Field>
            <button className="btn-red h-16 w-full text-xl" onClick={() => setExpensePad(true)}>
              {t('amount')}
            </button>
          </div>
        )}
      </Modal>

      <NumPad open={expensePad} title={t('addExpense')} subtitle={expense?.note}
        suffix={expense?.currency} allowDecimal={expense?.currency === 'USD'}
        onClose={() => setExpensePad(false)} onDone={submitExpense} />

      <Confirm open={confirmOpen} danger={false}
        title={t('closeShift')}
        body={`${t('discrepancy')}: ${fmtIQD(discIQD)} · ${fmtUSD(discUSD)}`}
        onNo={() => setConfirmOpen(false)}
        onYes={() => { if (!(needsNote && !note.trim())) doClose(); else notify(t('shortageNote'), 'error') }} />

      <Confirm open={askBackup} danger={false} title={t('backupAsk')}
        onNo={() => setAskBackup(false)}
        onYes={async () => { setAskBackup(false); const r = await exportBackup(); notify(`${t('done')} · ${r.rows}`, 'ok') }} />
    </div>
  )
}
