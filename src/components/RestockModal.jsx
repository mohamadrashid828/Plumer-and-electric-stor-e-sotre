import { useMemo, useState } from 'react'
import { ArrowLeft, Check, PackagePlus, TrendingDown, TrendingUp } from 'lucide-react'
import { useApp } from '../state/AppContext'
import { pname, t } from '../lib/i18n'
import { fmtIQD, fmtUSD, round2 } from '../lib/money'
import { averageCost, receiveStock } from '../lib/service'
import {
  baseUnit, costIqd, hasSubUnit, repriceIqd, stockLabel, subUnit, tierPriceIqd,
} from '../lib/units'
import { Field, Modal, NumPad } from './ui'

/**
 * Adding stock for a single item, without a supplier bill — a stock correction,
 * opening stock, or goods bought for cash over the counter.
 *
 *   1. how many arrived            2. what it cost this time (in dollars)
 *   3. the new middle cost, and what the dinar shelf price should become.
 *
 * A real delivery from a company should go through کڕین → فاتورەی نوێ instead,
 * so the unpaid part lands in the payables book.
 */
export default function RestockModal({ product, onClose }) {
  const { notify, user, can, rate } = useApp()
  const [step, setStep] = useState('qty')
  const [mode, setMode] = useState('base')
  const [qty, setQty] = useState(0)
  const [cost, setCost] = useState('')
  const [sell1, setSell1] = useState('')
  const [sell2, setSell2] = useState('')

  const ratio = Number(product?.ratio) || 1
  const qtyBase = mode === 'sub' ? round2(qty / ratio) : qty

  // Cost is entered per unit bought; the file keeps everything per base unit.
  const costBase = useMemo(() => {
    const c = Number(cost) || 0
    return mode === 'sub' ? round2(c * ratio) : round2(c)
  }, [cost, mode, ratio])

  const oldCostUsd = Number(product?.cost_price_usd) || 0
  const newAvg = useMemo(
    () => averageCost(product?.stock_qty, oldCostUsd, qtyBase, costBase),
    [product, oldCostUsd, qtyBase, costBase])

  // Dinars at TODAY's rate: the shelf price is re-pinned to the day of purchase.
  const newCostIqd = Math.round(newAvg * rate)
  const oldCostIqd = product ? costIqd(product) : 0
  const direction = costBase > oldCostUsd + 0.004 ? 'up' : costBase < oldCostUsd - 0.004 ? 'down' : 'same'

  const openReview = () => {
    setSell1(String(repriceIqd(oldCostIqd, tierPriceIqd(product, 1), Math.round(newAvg * rate))))
    setSell2(String(repriceIqd(oldCostIqd, tierPriceIqd(product, 2), Math.round(newAvg * rate))))
    setStep('review')
  }

  const submit = async () => {
    try {
      await receiveStock({
        productId: product.id, qtyBase, unitCostUsd: costBase, rate, user,
        newSell1Iqd: sell1, newSell2Iqd: sell2,
      })
      notify(`${pname(product)} +${qty}`, 'ok')
      onClose()
    } catch (e) { notify(String(e.message || e), 'error') }
  }

  if (!product) return null
  const unitWord = mode === 'sub' ? subUnit(product) : baseUnit(product)

  // Steps 1 and 2 are number pads, so nothing has to be typed on a keyboard.
  if (step === 'qty') {
    return (
      <>
        {hasSubUnit(product) && (
          <div className="screen-only fixed inset-x-0 top-28 z-[56] flex justify-center">
            <div className="flex gap-1 rounded-xl border-2 border-grid bg-surface p-1.5 shadow-xl">
              {['base', 'sub'].map((m) => (
                <button key={m} onClick={() => setMode(m)}
                  className={`rounded-lg px-4 py-2 text-base font-bold ${
                    mode === m ? 'bg-accent text-slate-900' : 'text-slate-300'}`}>
                  {m === 'base' ? baseUnit(product) : subUnit(product)}
                </button>
              ))}
            </div>
          </div>
        )}
        <NumPad open title={pname(product)} subtitle={t('purchaseQty')} suffix={unitWord}
          onClose={onClose}
          onDone={(v) => {
            if (!(v > 0)) return onClose()
            setQty(v)
            // Without cost visibility there is nothing to review: just receive.
            if (!can('costs')) {
              receiveStock({ productId: product.id, qtyBase: mode === 'sub' ? v / ratio : v,
                unitCostUsd: null, rate, user })
                .then(() => { notify(`${pname(product)} +${v}`, 'ok'); onClose() })
              return
            }
            setStep('cost')
          }} />
      </>
    )
  }

  if (step === 'cost') {
    return (
      <NumPad open title={pname(product)} subtitle={`${t('newCost')} / ${unitWord}`} suffix="$"
        initial={mode === 'sub' ? round2(oldCostUsd / ratio) : oldCostUsd}
        onClose={onClose} onDone={(v) => { setCost(String(v)); openReview() }} />
    )
  }

  const Row = ({ label, value, tone = 'text-slate-200' }) => (
    <div className="flex items-center justify-between border-b border-grid/50 py-2 last:border-0">
      <span className="text-sm font-bold text-slate-400">{label}</span>
      <span className={`num text-base font-extrabold ${tone}`}>{value}</span>
    </div>
  )

  const margin = (sell) => (newCostIqd > 0 && Number(sell) > 0
    ? `${Math.round(((Number(sell) - newCostIqd) / newCostIqd) * 100)}%` : '—')

  return (
    <Modal open onClose={onClose} icon={PackagePlus} title={pname(product)}
      subtitle={t('updatePrices')} width="max-w-xl">
      <div className="space-y-4">
        <div className="rounded-xl border-2 border-grid bg-canvas/60 px-4 py-2">
          <Row label={t('currentStock')} value={stockLabel(product)} />
          <Row label={t('purchaseQty')} value={`+${qty} ${unitWord}`} tone="text-cash" />
        </div>

        <div className={`rounded-xl border-2 px-4 py-2 ${
          direction === 'up' ? 'border-debt/40 bg-debt/5'
          : direction === 'down' ? 'border-cash/40 bg-cash/5' : 'border-grid bg-canvas/60'}`}>
          <div className="flex items-center gap-2 pb-1 pt-1">
            {direction === 'up' ? <TrendingUp size={18} className="text-debt" />
              : direction === 'down' ? <TrendingDown size={18} className="text-cash" /> : null}
            <span className="text-sm font-extrabold text-slate-300">
              {direction === 'up' ? t('priceUp') : direction === 'down' ? t('priceDown') : t('priceSame')}
            </span>
          </div>
          <Row label={t('oldCost')} value={fmtUSD(oldCostUsd)} />
          <Row label={t('newCost')} value={fmtUSD(costBase)}
            tone={direction === 'up' ? 'text-debt' : direction === 'down' ? 'text-cash' : 'text-slate-200'} />
          <Row label={t('avgCost')} value={`${fmtUSD(newAvg)} · ${fmtIQD(newCostIqd, { suffix: false })}`}
            tone="text-accent" />
          <Row label={t('rateToday')} value={`1$ = ${Math.round(rate).toLocaleString('en-US')}`} />
        </div>

        <div className="grid grid-cols-2 gap-4">
          <Field label={`${t('price1')} (IQD)`} hint={`${t('margin')} ${margin(sell1)}`}>
            <input className="num input-lg w-full" inputMode="numeric" value={sell1}
              onChange={(e) => setSell1(e.target.value.replace(/[^0-9]/g, ''))} />
          </Field>
          <Field label={`${t('price2')} (IQD)`} hint={`${t('margin')} ${margin(sell2)}`}>
            <input className="num input-lg w-full" inputMode="numeric" value={sell2}
              onChange={(e) => setSell2(e.target.value.replace(/[^0-9]/g, ''))} />
          </Field>
          <p className="col-span-2 -mt-2 text-xs text-slate-500">
            {t('suggested')} · {t('keepMargin')} — {fmtIQD(tierPriceIqd(product, 1), { suffix: false })}
            {' / '}{fmtIQD(tierPriceIqd(product, 2), { suffix: false })}
          </p>
        </div>

        <div className="grid grid-cols-[auto_1fr] gap-2">
          <button className="btn-ghost h-14 px-5" onClick={() => setStep('cost')}>
            <ArrowLeft size={20} />
          </button>
          <button className="btn-green h-14 text-lg" onClick={submit}>
            <Check size={22} /> {t('save')}
          </button>
        </div>
      </div>
    </Modal>
  )
}
