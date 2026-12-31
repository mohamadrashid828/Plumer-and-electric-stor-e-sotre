import { useState } from 'react'
import { ShieldAlert } from 'lucide-react'
import { db } from '../db/db'
import { ROLES, verifyPin } from '../lib/auth'
import { t } from '../lib/i18n'
import { fmtIQD } from '../lib/money'
import { Modal, Field } from './ui'

/**
 * Counter staff may not sell below cost on their own.
 *
 * There is no shared override PIN: the cashier hands the keyboard to someone
 * whose own role carries `price_override`, and that person's PIN unlocks it,
 * so the approval is attributable.
 */
export default function OverrideModal({ open, onClose, onApprove, request }) {
  const [pin, setPin] = useState('')
  const [err, setErr] = useState('')

  const reset = () => { setPin(''); setErr('') }

  const check = async () => {
    const candidates = (await db.users.toArray())
      .filter((u) => u.active !== 0 && ROLES[u.role]?.perms.includes('price_override'))
    for (const u of candidates) {
      if (await verifyPin(u, pin)) { reset(); onApprove(u); return }
    }
    setErr(t('wrongPin'))
  }

  return (
    <Modal open={open} onClose={() => { reset(); onClose() }} icon={ShieldAlert}
      title={t('overrideTitle')} width="max-w-md">
      <div className="mb-4 rounded-xl border-2 border-debt/30 bg-debt/10 p-4">
        <p className="text-base text-slate-200">{t('overrideBody')}</p>
        {request && (
          <p className="num mt-2 text-sm text-slate-400">
            {t('cost')} {fmtIQD(request.cost)} → {fmtIQD(request.price)}
          </p>
        )}
      </div>
      <Field label={t('pin')} error={err}>
        <input data-autofocus type="password" inputMode="numeric" value={pin}
          onChange={(e) => { setPin(e.target.value); setErr('') }}
          onKeyDown={(e) => e.key === 'Enter' && check()}
          className="num input w-full py-4 text-center text-3xl tracking-[0.5em]" />
      </Field>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <button className="btn-ghost h-14" onClick={() => { reset(); onClose() }}>{t('cancel')}</button>
        <button className="btn-amber h-14" onClick={check}>{t('approve')}</button>
      </div>
    </Modal>
  )
}
