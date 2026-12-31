import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Check, Pencil, Plus, User, Users, Wallet } from 'lucide-react'
import { db } from '../db/db'
import { useApp } from '../state/AppContext'
import { t } from '../lib/i18n'
import { fmtDateTime, fmtIQD, fmtUSD } from '../lib/money'
import { recordOwnerDraw } from '../lib/service'
import { Empty, Field, Modal, NumPad } from './ui'

/**
 * Partners drawing money out of the shop.
 *
 * Deliberately kept apart from expenses: a drawing is the owners sharing the
 * profit, not a cost of running the shop. It reduces the cash in the drawer and
 * the profit still to be shared, never the profit figure itself.
 */
export default function OwnerDraws({ report }) {
  const { rate, notify, user } = useApp()
  const [manage, setManage] = useState(false)
  const [edit, setEdit] = useState(null)
  const [draw, setDraw] = useState(null)     // { owner, currency, note }
  const [pad, setPad] = useState(false)

  const owners = useLiveQuery(() => db.owners.toArray(), [], [])
  const recent = useLiveQuery(
    () => db.owner_draws.orderBy('datetime').reverse().limit(25).toArray(), [], [])

  const saveOwner = async () => {
    if (!edit.name.trim()) { notify(t('required'), 'error'); return }
    const row = {
      name: edit.name.trim(), phone: (edit.phone || '').trim(),
      share_pct: Number(edit.share_pct) || 0, note: (edit.note || '').trim(),
    }
    if (edit.id) await db.owners.update(edit.id, row)
    else await db.owners.add({ ...row, active: 1, created_at: Date.now() })
    setEdit(null)
    notify(t('done'), 'ok')
  }

  const submitDraw = async (amount) => {
    try {
      await recordOwnerDraw({ owner: draw.owner, amount, currency: draw.currency, rate, note: draw.note, user })
      setPad(false); setDraw(null)
      notify(t('done'), 'ok')
    } catch (e) { notify(String(e.message || e), 'error') }
  }

  return (
    <div className="panel p-4">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="flex items-center gap-2 text-base font-extrabold text-slate-100">
          <Wallet size={17} className="text-violet-400" /> {t('draws')}
        </h3>
        <div className="flex gap-2">
          <button className="btn-ghost h-10 px-3" onClick={() => setManage(true)}>
            <Users size={17} /> {t('owners')}
          </button>
          <button className="btn-amber h-10 px-3"
            onClick={() => setDraw({ owner: owners[0] || null, currency: 'IQD', note: '' })}>
            <Plus size={17} /> {t('newDraw')}
          </button>
        </div>
      </div>

      {/* per-owner totals for the chosen period */}
      {report?.by_owner?.length > 0 && (
        <div className="mb-3 grid grid-cols-2 gap-2 lg:grid-cols-3">
          {report.by_owner.map((o) => (
            <div key={o.owner_id} className="rounded-xl border-2 border-violet-500/30 bg-violet-500/10 px-3 py-2">
              <div className="truncate text-sm font-bold text-slate-200">{o.owner_name}</div>
              <div className="num text-xl font-extrabold text-violet-300">
                {fmtIQD(o.total_iqd, { suffix: false })}
              </div>
              <div className="num text-[11px] text-slate-500">
                {o.count} × · {fmtDateTime(o.last_at)}
              </div>
            </div>
          ))}
          <div className="rounded-xl border-2 border-grid bg-canvas/60 px-3 py-2">
            <div className="text-sm font-bold text-slate-400">{t('retained')}</div>
            <div className={`num text-xl font-extrabold ${
              report.retained_iqd < 0 ? 'text-debt' : 'text-cash'}`}>
              {fmtIQD(report.retained_iqd, { suffix: false })}
            </div>
            <div className="text-[11px] text-slate-500">{t('retainedHint')}</div>
          </div>
        </div>
      )}

      <div className="max-h-56 overflow-y-auto">
        <table className="w-full">
          <thead className="sticky top-0 bg-surface">
            <tr className="border-b border-grid">
              <th className="th text-start">{t('drawnBy')}</th>
              <th className="th text-start">{t('drawnAt')}</th>
              <th className="th text-start">{t('note')}</th>
              <th className="th w-36 text-end">{t('amount')}</th>
            </tr>
          </thead>
          <tbody>
            {recent.map((d) => (
              <tr key={d.id} className="h-12 border-b border-grid/50">
                <td className="td text-sm font-bold text-slate-100">{d.owner_name}</td>
                <td className="num td text-xs text-slate-500">{fmtDateTime(d.datetime)}</td>
                <td className="td truncate text-xs text-slate-400">{d.note || '—'}</td>
                <td className="num td text-end text-base font-extrabold text-violet-300">
                  {d.currency === 'USD' ? fmtUSD(d.amount_usd) : fmtIQD(d.amount_iqd, { suffix: false })}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!recent.length && <Empty icon={Wallet}>{t('noDraws')}</Empty>}
      </div>

      <p className="mt-2 text-xs text-slate-600">{t('drawNote')}</p>

      {/* --------------------------------------------------- owners list */}
      <Modal open={manage} onClose={() => setManage(false)} icon={Users} title={t('owners')} width="max-w-2xl">
        <div className="space-y-2">
          {owners.map((o) => (
            <div key={o.id} className="flex items-center gap-3 rounded-xl border-2 border-grid bg-canvas/60 p-3">
              <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-violet-500/15 text-violet-300">
                <User size={21} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-base font-bold text-slate-100">{o.name}</div>
                <div className="num text-xs text-slate-500">
                  {o.share_pct ? `${o.share_pct}%` : '—'}{o.phone ? ` · ${o.phone}` : ''}
                </div>
              </div>
              <button onClick={() => setEdit({ ...o })} className="btn-icon h-10 w-10 border-2 border-grid">
                <Pencil size={17} />
              </button>
            </div>
          ))}
          <button onClick={() => setEdit({ name: '', phone: '', share_pct: '', note: '' })}
            className="tap h-14 w-full gap-2 border-dashed border-accent/50 text-accent">
            <Plus size={20} /> <span className="text-base font-bold">{t('newOwner')}</span>
          </button>
        </div>
      </Modal>

      <Modal open={Boolean(edit)} onClose={() => setEdit(null)} icon={User}
        title={edit?.id ? edit.name : t('newOwner')} width="max-w-lg">
        {edit && (
          <div className="grid grid-cols-2 gap-4">
            <Field label={`${t('userName')} *`}>
              <input data-autofocus className="input-lg w-full" value={edit.name}
                onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
            </Field>
            <Field label={t('phone')}>
              <input className="num input-lg w-full" value={edit.phone || ''}
                onChange={(e) => setEdit({ ...edit, phone: e.target.value })} />
            </Field>
            <Field label={t('sharePct')}>
              <input className="num input w-full" inputMode="numeric" value={edit.share_pct ?? ''}
                onChange={(e) => setEdit({ ...edit, share_pct: e.target.value.replace(/[^0-9]/g, '') })} />
            </Field>
            <Field label={t('note')}>
              <input className="input w-full" value={edit.note || ''}
                onChange={(e) => setEdit({ ...edit, note: e.target.value })} />
            </Field>
            <div className="col-span-2 flex justify-end gap-2">
              <button className="btn-ghost h-14 px-6" onClick={() => setEdit(null)}>{t('cancel')}</button>
              <button className="btn-amber h-14 px-8" onClick={saveOwner}>
                <Check size={22} /> {t('save')}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* ---------------------------------------------------- new draw */}
      <Modal open={Boolean(draw) && !pad} onClose={() => setDraw(null)} icon={Wallet}
        title={t('newDraw')} width="max-w-md">
        {draw && (
          <div className="space-y-4">
            <Field label={t('owner')}>
              <div className="grid grid-cols-2 gap-2">
                {owners.map((o) => (
                  <button key={o.id} onClick={() => setDraw({ ...draw, owner: o })}
                    className={`btn h-14 text-base ${draw.owner?.id === o.id
                      ? 'bg-accent text-slate-900' : 'bg-grid/50 text-slate-200'}`}>
                    {o.name}
                  </button>
                ))}
              </div>
            </Field>
            <Field label={t('payCurrency')}>
              <div className="grid grid-cols-2 gap-2">
                {['IQD', 'USD'].map((c) => (
                  <button key={c} onClick={() => setDraw({ ...draw, currency: c })}
                    className={`num btn h-14 text-lg ${draw.currency === c
                      ? 'bg-accent text-slate-900' : 'bg-grid/50 text-slate-200'}`}>
                    {c}
                  </button>
                ))}
              </div>
            </Field>
            <Field label={t('note')}>
              <input className="input w-full" value={draw.note}
                onChange={(e) => setDraw({ ...draw, note: e.target.value })} />
            </Field>
            <button className="btn-amber h-16 w-full text-xl" disabled={!draw.owner}
              onClick={() => setPad(true)}>
              <Wallet size={24} /> {t('amount')}
            </button>
          </div>
        )}
      </Modal>

      <NumPad open={pad} title={t('newDraw')} subtitle={draw?.owner?.name}
        suffix={draw?.currency} allowDecimal={draw?.currency === 'USD'}
        onClose={() => setPad(false)} onDone={submitDraw} />
    </div>
  )
}
