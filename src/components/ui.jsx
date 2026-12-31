import { useEffect, useRef, useState } from 'react'
import { Check, Delete, X } from 'lucide-react'
import { t } from '../lib/i18n'
import { popOverlay, pushOverlay } from '../lib/overlay'

export function Modal({ open, onClose, title, subtitle, icon: Icon, children, width = 'max-w-2xl', closable = true }) {
  const ref = useRef(null)
  useOverlay(open)
  useEffect(() => {
    if (!open) return
    const onKey = (e) => { if (e.key === 'Escape' && closable) { e.stopPropagation(); onClose?.() } }
    window.addEventListener('keydown', onKey, true)
    const timer = setTimeout(() => {
      ref.current?.querySelector('[data-autofocus],input,select')?.focus()
    }, 30)
    return () => { window.removeEventListener('keydown', onKey, true); clearTimeout(timer) }
  }, [open, onClose, closable])

  if (!open) return null
  return (
    <div className="screen-only fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div ref={ref} className={`panel w-full ${width} bg-surface shadow-2xl shadow-black/70`}>
        <div className="flex items-start justify-between gap-3 border-b border-grid px-5 py-4">
          <div className="flex items-start gap-3">
            {Icon && (
              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-accent/15 text-accent">
                <Icon size={20} />
              </div>
            )}
            <div>
              <h2 className="text-lg font-extrabold text-slate-100">{title}</h2>
              {subtitle && <p className="mt-0.5 text-sm text-slate-400">{subtitle}</p>}
            </div>
          </div>
          {closable && (
            <button onClick={onClose} className="btn-icon h-10 w-10"><X size={22} /></button>
          )}
        </div>
        <div className="max-h-[75vh] overflow-y-auto p-5">{children}</div>
      </div>
    </div>
  )
}

/** Marks the keyboard as owned for as long as `open` stays true. */
export function useOverlay(open) {
  useEffect(() => {
    if (!open) return
    pushOverlay()
    return popOverlay
  }, [open])
}

export function Toast({ toast }) {
  if (!toast) return null
  const tone = {
    ok: 'bg-cash text-slate-900',
    error: 'bg-debt text-white',
    warn: 'bg-accent text-slate-900',
  }[toast.tone] || 'bg-grid text-slate-100'
  return (
    <div className="screen-only pointer-events-none fixed bottom-6 left-1/2 z-[60] -translate-x-1/2">
      <div className={`flex items-center gap-2 rounded-2xl px-5 py-3 text-base font-extrabold shadow-2xl shadow-black/60 ${tone}`}>
        {toast.tone === 'ok' && <Check size={20} />}
        {toast.tone === 'error' && <X size={20} />}
        {toast.message}
      </div>
    </div>
  )
}

export function StatusBadge({ status }) {
  const map = {
    ok:   ['bg-cash/15 text-cash border border-cash/30', t('stockOk')],
    warn: ['bg-accent/15 text-accent border border-accent/30', t('stockWarn')],
    low:  ['bg-debt/15 text-debt border border-debt/30', t('stockLow')],
  }
  const [cls, label] = map[status]
  return <span className={`badge ${cls}`}><Dot status={status} />{label}</span>
}

export function Dot({ status }) {
  const c = { ok: 'bg-cash', warn: 'bg-accent', low: 'bg-debt' }[status]
  return <span className={`inline-block h-2 w-2 rounded-full ${c}`} />
}

export function Field({ label, children, hint, error }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-bold text-slate-400">{label}</span>
      {children}
      {error ? <span className="mt-1 block text-sm font-semibold text-debt">{error}</span>
             : hint ? <span className="num mt-1 block text-xs text-slate-500">{hint}</span> : null}
    </label>
  )
}

export function Empty({ icon: Icon, children, hint }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-14 text-slate-500">
      {Icon && <Icon size={44} className="opacity-30" />}
      <p className="text-base font-bold">{children}</p>
      {hint && <p className="text-sm text-slate-600">{hint}</p>}
    </div>
  )
}

/**
 * Big yes/no. A cashier who cannot read still reads a green tick and a red cross,
 * so both are icon-first and colour-coded.
 */
export function Confirm({ open, title, body, onYes, onNo, danger = true }) {
  useOverlay(open)
  if (!open) return null
  return (
    <div className="screen-only fixed inset-0 z-[55] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="panel w-full max-w-md bg-surface p-6 text-center shadow-2xl shadow-black/70">
        <h2 className="text-xl font-extrabold text-slate-100">{title}</h2>
        {body && <p className="mt-2 text-base text-slate-400">{body}</p>}
        <div className="mt-6 grid grid-cols-2 gap-3">
          <button onClick={onNo} className="btn-ghost h-16 flex-col gap-1 text-lg">
            <X size={26} /> {t('no')}
          </button>
          <button onClick={onYes} className={`${danger ? 'btn-red' : 'btn-green'} h-16 flex-col gap-1 text-lg`}>
            <Check size={26} /> {t('yes')}
          </button>
        </div>
      </div>
    </div>
  )
}

const KEYS = ['7', '8', '9', '4', '5', '6', '1', '2', '3', '.', '0', 'del']

/**
 * On-screen number pad. The counter PC may have no usable keyboard, and typing
 * is the one thing a non-technical cashier reliably gets wrong.
 */
export function NumPad({ open, title, subtitle, initial = '', suffix, onDone, onClose, allowDecimal = true }) {
  const [val, setVal] = useState(String(initial ?? ''))
  useOverlay(open)
  useEffect(() => { if (open) setVal(String(initial ?? '')) }, [open, initial])

  const press = (k) => {
    if (k === 'del') return setVal((v) => v.slice(0, -1))
    if (k === '.') {
      if (!allowDecimal || val.includes('.')) return
      return setVal((v) => (v === '' ? '0.' : v + '.'))
    }
    setVal((v) => (v === '0' ? k : v + k))
  }

  useEffect(() => {
    if (!open) return
    const onKey = (e) => {
      if (/^[0-9]$/.test(e.key)) { e.preventDefault(); press(e.key) }
      else if (e.key === '.' || e.key === ',') { e.preventDefault(); press('.') }
      else if (e.key === 'Backspace') { e.preventDefault(); press('del') }
      else if (e.key === 'Enter') { e.preventDefault(); onDone(Number(val) || 0) }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open, val, onDone])

  if (!open) return null
  return (
    <div className="screen-only fixed inset-0 z-[55] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="panel w-full max-w-sm bg-surface p-5 shadow-2xl shadow-black/70">
        <div className="mb-1 text-center text-base font-bold text-slate-300">{title}</div>
        {subtitle && <div className="mb-3 text-center text-sm text-slate-500">{subtitle}</div>}
        <div className="mb-4 flex items-baseline justify-center gap-2 rounded-xl border-2 border-accent/40 bg-canvas px-4 py-3">
          <span className="num text-3xl font-extrabold text-accent">{val || '0'}</span>
          {suffix && <span className="text-base text-slate-400">{suffix}</span>}
        </div>
        <div className="grid grid-cols-3 gap-2">
          {KEYS.map((k) => (
            <button key={k} onClick={() => press(k)}
              className="tap num h-16 text-2xl font-bold text-slate-100">
              {k === 'del' ? <Delete size={24} /> : k}
            </button>
          ))}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button onClick={onClose} className="btn-ghost h-14 text-lg"><X size={22} /> {t('cancel')}</button>
          <button onClick={() => onDone(Number(val) || 0)} className="btn-green h-14 text-lg">
            <Check size={22} /> {t('done')}
          </button>
        </div>
      </div>
    </div>
  )
}
