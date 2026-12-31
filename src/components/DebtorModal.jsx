import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Check, CreditCard, Search, UserPlus, Users } from 'lucide-react'
import { db } from '../db/db'
import { t } from '../lib/i18n'
import { fmtIQD } from '../lib/money'
import { Modal, Field } from './ui'

/**
 * The Locked Credit Rule: a credit sale cannot proceed anonymously. This modal
 * is the only exit from [F3] when no contractor is attached to the cart.
 */
export default function DebtorModal({ open, onClose, onAssign, pendingTotalIqd, canSetTier = false }) {
  const [tab, setTab] = useState('select')
  const [q, setQ] = useState('')
  const [form, setForm] = useState({ name: '', phone: '', project_tag: '', credit_limit_iqd: '1500000', price_tier: 1 })
  const [err, setErr] = useState('')

  const customers = useLiveQuery(() => db.customers.orderBy('name').toArray(), [], [])
  const filtered = useMemo(() => {
    const s = q.trim()
    if (!s) return customers
    return customers.filter((c) => c.name.includes(s) || String(c.phone || '').includes(s) ||
      String(c.project_tag || '').includes(s))
  }, [customers, q])

  const overLimit = (c) => {
    const limit = Number(c.credit_limit_iqd || 0)
    if (!limit) return false
    return Math.round((c.current_debt_iqd || 0) + pendingTotalIqd) > limit
  }

  const createAndAssign = async () => {
    if (!form.name.trim() || !form.phone.trim()) { setErr(t('required')); return }
    const id = await db.customers.add({
      name: form.name.trim(), phone: form.phone.trim(), project_tag: form.project_tag.trim(),
      credit_limit_iqd: Number(form.credit_limit_iqd) || 0,
      price_tier: Number(form.price_tier) || 1,
      current_debt_usd: 0, created_at: Date.now(),
    })
    const created = await db.customers.get(id)
    setForm({ name: '', phone: '', project_tag: '', credit_limit_iqd: '1500000', price_tier: 1 })
    setErr('')
    onAssign(created)
  }

  return (
    <Modal open={open} onClose={onClose} icon={CreditCard} title={t('debtorTitle')}
      subtitle={`${t('subtotal')} ${fmtIQD(pendingTotalIqd)}`} width="max-w-3xl">
      <div className="mb-4 grid grid-cols-2 gap-2 rounded-xl bg-canvas/70 p-1.5">
        <button onClick={() => setTab('select')}
          className={`btn h-14 text-base ${tab === 'select' ? 'bg-accent text-slate-900' : 'text-slate-300 hover:bg-grid'}`}>
          <Users size={22} /> {t('tabSelect')}
        </button>
        <button onClick={() => setTab('create')}
          className={`btn h-14 text-base ${tab === 'create' ? 'bg-accent text-slate-900' : 'text-slate-300 hover:bg-grid'}`}>
          <UserPlus size={22} /> {t('tabCreate')}
        </button>
      </div>

      {tab === 'select' ? (
        <>
          <div className="relative mb-3">
            <Search size={19} className="pointer-events-none absolute top-1/2 -translate-y-1/2 text-slate-500 start-3" />
            <input data-autofocus value={q} onChange={(e) => setQ(e.target.value)}
              placeholder={t('debtorHint')} className="input h-12 w-full ps-11" />
          </div>
          <div className="max-h-[46vh] space-y-2 overflow-y-auto pe-1">
            {filtered.map((c) => {
              const blocked = overLimit(c)
              return (
                <button key={c.id} onClick={() => !blocked && onAssign(c)} disabled={blocked}
                  className={`flex w-full items-center gap-3 rounded-xl border-2 p-3 text-start transition-all active:scale-[0.99] ${
                    blocked ? 'cursor-not-allowed border-debt/40 bg-debt/5 opacity-70'
                            : 'border-grid bg-canvas/70 hover:border-accent'}`}>
                  <div className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-grid/60 text-slate-300">
                    <Users size={22} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-base font-bold text-slate-100">{c.name}</div>
                    <div className="num truncate text-sm text-slate-500">
                      {c.phone}{c.project_tag ? ` · ${c.project_tag}` : ''}
                    </div>
                  </div>
                  <div className="text-end">
                    <div className={`num text-lg font-extrabold ${c.current_debt_iqd > 0 ? 'text-debt' : 'text-cash'}`}>
                      {fmtIQD(c.current_debt_iqd || 0, { suffix: false })}
                    </div>
                    <div className="num text-xs text-slate-500">
                      / {fmtIQD(c.credit_limit_iqd || 0, { suffix: false })}
                    </div>
                  </div>
                  {blocked && <span className="badge bg-debt/20 text-debt">{t('limitExceeded')}</span>}
                </button>
              )
            })}
            {!filtered.length && <p className="py-8 text-center text-base text-slate-500">{t('noResults')}</p>}
          </div>
        </>
      ) : (
        <div className="grid grid-cols-2 gap-4">
          <Field label={`${t('fullName')} *`}>
            <input data-autofocus className="input-lg w-full" value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </Field>
          <Field label={`${t('phone')} *`}>
            <input className="num input-lg w-full" value={form.phone} inputMode="tel"
              onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          </Field>
          <Field label={t('projectTag')}>
            <input className="input w-full" value={form.project_tag}
              onChange={(e) => setForm({ ...form, project_tag: e.target.value })} />
          </Field>
          <Field label={`${t('creditLimit')} (IQD)`}>
            <input className="num input w-full" value={form.credit_limit_iqd} inputMode="numeric"
              onChange={(e) => setForm({ ...form, credit_limit_iqd: e.target.value })} />
          </Field>
          {canSetTier && (
            <Field label={t('priceTier')} hint={t('tierHint')}>
              <div className="grid grid-cols-2 gap-2">
                {[1, 2].map((n) => (
                  <button key={n} onClick={() => setForm({ ...form, price_tier: n })}
                    className={`num btn h-11 ${form.price_tier === n
                      ? 'bg-accent text-slate-900' : 'bg-grid/50 text-slate-200'}`}>
                    {n}
                  </button>
                ))}
              </div>
            </Field>
          )}
          {err && <p className="col-span-2 text-base font-bold text-debt">{err}</p>}
          <div className="col-span-2 flex justify-end gap-2 pt-1">
            <button className="btn-ghost h-14 px-6" onClick={onClose}>{t('cancel')}</button>
            <button className="btn-amber h-14 px-6" onClick={createAndAssign}>
              <Check size={22} /> {t('saveAssign')}
            </button>
          </div>
        </div>
      )}
    </Modal>
  )
}
