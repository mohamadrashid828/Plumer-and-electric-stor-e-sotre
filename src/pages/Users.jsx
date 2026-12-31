import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Check, KeyRound, Pencil, Plus, Power, Shield, User } from 'lucide-react'
import { db } from '../db/db'
import { useApp } from '../state/AppContext'
import { ROLES, ROLE_KEYS, hashPin, permLabel, roleName } from '../lib/auth'
import { getColor } from '../lib/catalog'
import { t } from '../lib/i18n'
import { Confirm, Empty, Field, Modal, NumPad } from '../components/ui'

const BLANK = { name: '', username: '', role: 'cashier', active: 1 }

export default function Users() {
  const { notify, user: me } = useApp()
  const [edit, setEdit] = useState(null)
  const [pinFor, setPinFor] = useState(null)
  const [askToggle, setAskToggle] = useState(null)

  const users = useLiveQuery(() => db.users.toArray(), [], [])
  const admins = users.filter((u) => u.role === 'admin' && u.active !== 0)

  const save = async () => {
    const name = edit.name.trim()
    const username = edit.username.trim().toLowerCase()
    if (!name || !username) { notify(t('required'), 'error'); return }
    const clash = users.find((u) => u.username === username && u.id !== edit.id)
    if (clash) { notify(t('userExists'), 'error'); return }
    // The shop must never lock itself out of its own till.
    if (edit.id && edit.role !== 'admin' && admins.length === 1 && admins[0].id === edit.id) {
      notify(t('lastAdmin'), 'error'); return
    }

    if (edit.id) {
      await db.users.update(edit.id, { name, username, role: edit.role })
    } else {
      if (!/^\d{4}$/.test(String(edit.pin || ''))) { notify(t('pinLength'), 'error'); return }
      await db.users.add({
        name, username, role: edit.role, active: 1,
        pin_hash: await hashPin(edit.pin), created_at: Date.now(),
      })
    }
    setEdit(null)
    notify(t('done'), 'ok')
  }

  const setPin = async (value) => {
    const pin = String(value)
    if (!/^\d{4}$/.test(pin)) { notify(t('pinLength'), 'error'); return }
    await db.users.update(pinFor.id, { pin_hash: await hashPin(pin) })
    setPinFor(null)
    notify(t('done'), 'ok')
  }

  const toggleActive = async (u) => {
    if (u.active !== 0 && u.role === 'admin' && admins.length === 1) {
      setAskToggle(null); notify(t('lastAdmin'), 'error'); return
    }
    await db.users.update(u.id, { active: u.active === 0 ? 1 : 0 })
    setAskToggle(null)
    notify(t('done'), 'ok')
  }

  return (
    <div className="screen-only p-3">
      <div className="panel p-3">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-lg font-extrabold text-slate-100">
            <Shield size={21} className="text-accent" /> {t('users')}
          </h2>
          <button className="btn-amber h-12 px-4" onClick={() => setEdit({ ...BLANK, pin: '' })}>
            <Plus size={20} /> {t('newUser')}
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-3">
          {users.map((u) => {
            const col = getColor(ROLES[u.role]?.color || 'slate')
            const off = u.active === 0
            return (
              <div key={u.id} className={`panel flex items-center gap-3 p-3 ${off ? 'opacity-50' : ''}`}>
                <div className={`grid h-14 w-14 shrink-0 place-items-center rounded-2xl ${col.solid}`}>
                  <User size={26} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-base font-extrabold text-slate-100">
                    {u.name}{me?.id === u.id ? ' ·' : ''}
                  </div>
                  <div className="num truncate text-sm text-slate-500">{u.username}</div>
                  <span className={`badge mt-1 ${col.soft} border`}>{roleName(u.role)}</span>
                </div>
                <div className="flex flex-col gap-1.5">
                  <button onClick={() => setEdit({ ...u })} className="btn-icon h-10 w-10 border-2 border-grid">
                    <Pencil size={17} />
                  </button>
                  <button onClick={() => setPinFor(u)} className="btn-icon h-10 w-10 border-2 border-grid"
                    title={t('changePin')}>
                    <KeyRound size={17} />
                  </button>
                  <button onClick={() => setAskToggle(u)} disabled={me?.id === u.id}
                    className={`btn-icon h-10 w-10 border-2 border-grid ${off ? 'text-cash' : 'hover:text-debt'}`}>
                    <Power size={17} />
                  </button>
                </div>
              </div>
            )
          })}
        </div>
        {!users.length && <Empty icon={Shield}>{t('noResults')}</Empty>}

        <div className="mt-4 grid gap-2 sm:grid-cols-3">
          {ROLE_KEYS.map((k) => (
            <div key={k} className={`rounded-xl border-2 p-3 ${getColor(ROLES[k].color).soft}`}>
              <div className="text-base font-extrabold">{ROLES[k].name}</div>
              <div className="mt-1 text-xs leading-relaxed opacity-80">
                {ROLES[k].perms.map(permLabel).join(' · ')}
              </div>
            </div>
          ))}
        </div>
      </div>

      <Modal open={Boolean(edit)} onClose={() => setEdit(null)} icon={User}
        title={edit?.id ? edit.name : t('newUser')} width="max-w-xl">
        {edit && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <Field label={t('userName')}>
                <input data-autofocus className="input-lg w-full" value={edit.name}
                  onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
              </Field>
              <Field label={t('username')}>
                <input className="num input-lg w-full" value={edit.username}
                  onChange={(e) => setEdit({ ...edit, username: e.target.value })} />
              </Field>
            </div>

            <Field label={t('role')}>
              <div className="grid grid-cols-3 gap-2">
                {ROLE_KEYS.map((k) => {
                  const col = getColor(ROLES[k].color)
                  const on = edit.role === k
                  return (
                    <button key={k} onClick={() => setEdit({ ...edit, role: k })}
                      className={`tap h-14 ${on ? `${col.solid} border-transparent` : col.soft}`}>
                      <span className="text-base font-extrabold">{ROLES[k].name}</span>
                    </button>
                  )
                })}
              </div>
            </Field>

            {!edit.id && (
              <Field label={t('newPin')} hint={t('pinLength')}>
                <input className="num input-lg w-full text-center tracking-[0.4em]" inputMode="numeric"
                  maxLength={4} value={edit.pin}
                  onChange={(e) => setEdit({ ...edit, pin: e.target.value.replace(/[^0-9]/g, '') })} />
              </Field>
            )}

            <div className="flex justify-end gap-2">
              <button className="btn-ghost h-14 px-6" onClick={() => setEdit(null)}>{t('cancel')}</button>
              <button className="btn-amber h-14 px-8" onClick={save}><Check size={22} /> {t('save')}</button>
            </div>
          </div>
        )}
      </Modal>

      <NumPad open={Boolean(pinFor)} title={t('changePin')} subtitle={pinFor?.name}
        allowDecimal={false} onClose={() => setPinFor(null)} onDone={setPin} />

      <Confirm open={Boolean(askToggle)} danger={askToggle?.active !== 0}
        title={askToggle?.name || ''}
        body={askToggle?.active === 0 ? t('active') : t('inactive')}
        onNo={() => setAskToggle(null)} onYes={() => toggleActive(askToggle)} />
    </div>
  )
}
