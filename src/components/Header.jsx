import { useRef, useState } from 'react'
import {
  Banknote, Download, Upload, Wallet, ShoppingCart, Boxes, HandCoins, RotateCcw, Calculator,
  Shield, LogOut, User, Building2, Monitor, Tablet, BarChart3,
} from 'lucide-react'
import { useApp } from '../state/AppContext'
import { fmtIQD, fmtUSD } from '../lib/money'
import { exportBackup, importBackup } from '../lib/backup'
import { t } from '../lib/i18n'
import { ROLES, roleName } from '../lib/auth'
import { getColor } from '../lib/catalog'
import { Confirm, NumPad } from './ui'

const TAB_META = {
  pos: { icon: ShoppingCart, color: 'text-accent' },
  inventory: { icon: Boxes, color: 'text-sky-400' },
  ledger: { icon: HandCoins, color: 'text-debt' },
  returns: { icon: RotateCcw, color: 'text-violet-400' },
  purchases: { icon: Building2, color: 'text-indigo-400' },
  reports: { icon: BarChart3, color: 'text-lime-400' },
  shift: { icon: Calculator, color: 'text-cash' },
  users: { icon: Shield, color: 'text-amber-400' },
}

export default function Header({ tab, setTab, tabs }) {
  const { rate, setRate, drawer, notify, reloadDB, user, logout, can, density, setDensity } = useApp()
  const [askLogout, setAskLogout] = useState(false)
  const [ratePad, setRatePad] = useState(false)
  const [pendingFile, setPendingFile] = useState(null)
  const fileRef = useRef(null)

  const doBackup = async () => {
    try {
      const { file, rows } = await exportBackup()
      notify(`${t('done')} · ${rows}`, 'ok')
    } catch (e) { notify(String(e.message || e), 'error') }
  }

  const doRestore = async () => {
    try {
      const { rows } = await importBackup(pendingFile)
      setPendingFile(null)
      reloadDB()
      notify(`${t('done')} · ${rows}`, 'ok')
    } catch (err) {
      setPendingFile(null)
      notify(err.message === 'BAD_FORMAT' ? t('badFile') : String(err.message || err), 'error')
    }
  }

  return (
    <header className="screen-only sticky top-0 z-40 border-b border-grid/80 bg-surface/90 backdrop-blur-lg">
      <div className="flex items-center gap-3 px-3 py-2.5">
        <div className="flex items-center gap-2.5">
          <div className="grid h-11 w-11 place-items-center rounded-xl bg-accent text-slate-900 shadow-lg shadow-amber-500/25">
            <Wallet size={22} />
          </div>
          <div className="text-base font-extrabold leading-tight text-slate-100">{t('appName')}</div>
        </div>

        {/* Exchange rate — one tap opens a number pad, no keyboard needed. */}
        <button onClick={() => setRatePad(true)}
          className="flex items-center gap-2.5 rounded-xl border-2 border-grid bg-canvas/70 px-3.5 py-2 transition-colors hover:border-accent/60">
          <Banknote size={20} className="text-accent" />
          <span className="text-sm font-bold text-slate-400">{t('marketRate')}</span>
          <span className="num text-base font-bold text-slate-300">100$</span>
          <span className="num text-lg font-extrabold text-accent">
            {Math.round(rate * 100).toLocaleString('en-US')}
          </span>
        </button>

        {/* Live drawer */}
        <div className="flex items-center gap-2.5 rounded-xl border-2 border-cash/30 bg-cash/10 px-3.5 py-2">
          <span className="text-sm font-bold text-cash">{t('drawer')}</span>
          <span className="num text-base font-extrabold text-cash">
            {fmtIQD(drawer?.expected_iqd || 0, { suffix: false })}
          </span>
          <span className="text-slate-600">·</span>
          <span className="num text-base font-extrabold text-cash">{fmtUSD(drawer?.expected_usd || 0)}</span>
        </div>

        <div className="ms-auto flex items-center gap-2">
          {/* Counter screen vs desk PC — the whole interface rescales. */}
          <div className="flex gap-1 rounded-xl border-2 border-grid bg-canvas/60 p-1">
            {[['pos', Tablet], ['pc', Monitor]].map(([k, Icon]) => (
              <button key={k} onClick={() => setDensity(k)} title={k === 'pc' ? 'PC' : 'POS'}
                className={`grid h-9 w-9 place-items-center rounded-lg transition-colors ${
                  density === k ? 'bg-accent text-slate-900' : 'text-slate-400 hover:text-slate-200'}`}>
                <Icon size={18} />
              </button>
            ))}
          </div>

          {can('backup') && (
            <>
              <button onClick={doBackup} className="btn-ghost h-11 px-3.5" title={t('backup')}>
                <Download size={19} /> {t('backup')}
              </button>
              <button onClick={() => fileRef.current?.click()} className="btn-icon h-11 w-11 border-2 border-grid"
                title={t('restore')}>
                <Upload size={19} />
              </button>
              <input ref={fileRef} type="file" accept="application/json,.json" className="hidden"
                onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) setPendingFile(f) }} />
            </>
          )}

          <div className={`flex items-center gap-2.5 rounded-xl border-2 px-3 py-1.5 ${
            getColor(ROLES[user.role]?.color || 'slate').soft}`}>
            <User size={19} />
            <div className="leading-tight">
              <div className="text-sm font-extrabold text-slate-100">{user.name}</div>
              <div className="text-[11px] opacity-80">{roleName(user.role)}</div>
            </div>
          </div>
          <button onClick={() => setAskLogout(true)} className="btn-icon h-11 w-11 border-2 border-grid hover:text-debt"
            title={t('logout')}>
            <LogOut size={19} />
          </button>
        </div>
      </div>

      <nav className="flex gap-1.5 px-3 pb-2">
        {tabs.map((id) => {
          const { icon: Icon, color } = TAB_META[id]
          const on = tab === id
          return (
            <button key={id} onClick={() => setTab(id)}
              className={`flex h-12 flex-1 items-center justify-center gap-2 rounded-xl border-2 text-base font-extrabold transition-all active:scale-[0.98] ${
                on ? 'border-transparent bg-grid text-slate-50 shadow-lg' : 'border-grid/60 bg-canvas/40 text-slate-400 hover:bg-grid/40'}`}>
              <Icon size={21} className={on ? color : ''} />
              {t(id)}
            </button>
          )
        })}
      </nav>

      <NumPad open={ratePad} title={t('marketRate')} subtitle="100 $" suffix="IQD"
        initial={Math.round(rate * 100)} allowDecimal={false}
        onClose={() => setRatePad(false)}
        onDone={(v) => { if (v > 0) setRate(v / 100); setRatePad(false) }} />

      <Confirm open={Boolean(pendingFile)} title={t('restore')} body={t('restoreAsk')}
        onNo={() => setPendingFile(null)} onYes={doRestore} />

      <Confirm open={askLogout} title={t('logout')} body={user.name}
        onNo={() => setAskLogout(false)} onYes={() => { setAskLogout(false); logout() }} />
    </header>
  )
}
