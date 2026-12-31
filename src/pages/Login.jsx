import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Check, Delete, User, Wallet, X } from 'lucide-react'
import { db } from '../db/db'
import { useApp } from '../state/AppContext'
import { ROLES, roleName, verifyPin } from '../lib/auth'
import { getColor } from '../lib/catalog'
import { t } from '../lib/i18n'

const KEYS = ['7', '8', '9', '4', '5', '6', '1', '2', '3', 'clear', '0', 'del']

/**
 * Pick a face, tap four digits. No usernames to type and nothing to read
 * beyond your own name.
 */
export default function Login() {
  const { login } = useApp()
  const [picked, setPicked] = useState(null)
  const [pin, setPin] = useState('')
  const [err, setErr] = useState('')

  const users = useLiveQuery(
    () => db.users.filter((u) => u.active !== 0).toArray(), [], [])

  useEffect(() => { setPin(''); setErr('') }, [picked])

  const submit = async (value) => {
    if (await verifyPin(picked, value)) login(picked)
    else { setErr(t('wrongUser')); setPin('') }
  }

  const press = (k) => {
    if (k === 'del') return setPin((v) => v.slice(0, -1))
    if (k === 'clear') return setPin('')
    setPin((v) => {
      const next = (v + k).slice(0, 6)
      if (next.length === 4) setTimeout(() => submit(next), 60)
      return next
    })
  }

  useEffect(() => {
    if (!picked) return
    const onKey = (e) => {
      if (/^[0-9]$/.test(e.key)) { e.preventDefault(); press(e.key) }
      else if (e.key === 'Backspace') { e.preventDefault(); press('del') }
      else if (e.key === 'Enter') { e.preventDefault(); submit(pin) }
      else if (e.key === 'Escape') setPicked(null)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [picked, pin])

  return (
    <div className="screen-only grid min-h-screen place-items-center p-6">
      <div className="w-full max-w-3xl">
        <div className="mb-8 flex items-center justify-center gap-3">
          <div className="grid h-14 w-14 place-items-center rounded-2xl bg-accent text-slate-900 shadow-lg shadow-amber-500/25">
            <Wallet size={28} />
          </div>
          <h1 className="text-3xl font-extrabold text-slate-100">{t('appName')}</h1>
        </div>

        {!picked ? (
          <div className="panel p-6">
            <h2 className="mb-5 text-center text-xl font-bold text-slate-300">{t('pickUser')}</h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {users.map((u) => {
                const col = getColor(ROLES[u.role]?.color || 'slate')
                return (
                  <button key={u.id} onClick={() => setPicked(u)}
                    className={`tap h-32 flex-col gap-2 ${col.soft} ${col.ring}`}>
                    <div className={`grid h-14 w-14 place-items-center rounded-2xl ${col.solid}`}>
                      <User size={28} />
                    </div>
                    <span className="text-base font-extrabold text-slate-100">{u.name}</span>
                    <span className="text-xs font-bold opacity-80">{roleName(u.role)}</span>
                  </button>
                )
              })}
            </div>
            {!users.length && <p className="py-8 text-center text-slate-500">…</p>}
          </div>
        ) : (
          <div className="panel mx-auto max-w-sm p-5">
            <div className="mb-4 flex items-center gap-3">
              <button onClick={() => setPicked(null)} className="btn-icon h-11 w-11 border-2 border-grid">
                <X size={20} />
              </button>
              <div>
                <div className="text-lg font-extrabold text-slate-100">{picked.name}</div>
                <div className="text-sm text-slate-500">{roleName(picked.role)}</div>
              </div>
            </div>

            <div className="mb-2 text-center text-sm font-bold text-slate-400">{t('enterPin')}</div>
            <div className={`mb-4 flex h-16 items-center justify-center gap-3 rounded-xl border-2 ${
              err ? 'border-debt bg-debt/10' : 'border-accent/40 bg-canvas'}`}>
              {[0, 1, 2, 3].map((i) => (
                <span key={i} className={`h-4 w-4 rounded-full ${
                  pin.length > i ? (err ? 'bg-debt' : 'bg-accent') : 'bg-grid'}`} />
              ))}
            </div>
            {err && <p className="mb-3 text-center text-sm font-bold text-debt">{err}</p>}

            <div className="grid grid-cols-3 gap-2">
              {KEYS.map((k) => (
                <button key={k} onClick={() => press(k)}
                  className="tap num h-16 text-2xl font-bold text-slate-100">
                  {k === 'del' ? <Delete size={24} /> : k === 'clear' ? <X size={22} /> : k}
                </button>
              ))}
            </div>
            <button onClick={() => submit(pin)} className="btn-green mt-3 h-14 w-full text-lg">
              <Check size={22} /> {t('login')}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
