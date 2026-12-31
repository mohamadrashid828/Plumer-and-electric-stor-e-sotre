import { useMemo } from 'react'
import { ClipboardList, PackageCheck, Printer } from 'lucide-react'
import { useApp } from '../state/AppContext'
import { findCategory, getColor, getIcon } from '../lib/catalog'
import { pname, t } from '../lib/i18n'
import { fmtUSD, round2 } from '../lib/money'
import { baseUnit, stockStatus } from '../lib/units'
import { Empty, Modal } from './ui'

/**
 * What to buy, and how much of it.
 *
 * The suggestion refills to twice the alert level, which is the rule of thumb a
 * counter shop uses: enough to clear the warning and still have a buffer.
 */
export function buyList(products) {
  return products
    .filter((p) => stockStatus(p) !== 'ok')
    .map((p) => {
      const min = Number(p.alert_min_stock) || 0
      const have = Number(p.stock_qty) || 0
      const target = min > 0 ? min * 2 : Math.max(1, Math.ceil(have + 1))
      const need = round2(Math.max(0, target - have))
      return { ...p, need, est: round2(need * Number(p.cost_price_usd || 0)) }
    })
    .filter((p) => p.need > 0)
    .sort((a, b) => (stockStatus(a) === 'low' ? 0 : 1) - (stockStatus(b) === 'low' ? 0 : 1) || b.est - a.est)
}

export default function BuyListModal({ open, onClose, products }) {
  const { categories, setPrintJob, can } = useApp()
  const rows = useMemo(() => buyList(products), [products])
  const total = round2(rows.reduce((s, r) => s + r.est, 0))

  return (
    <Modal open={open} onClose={onClose} icon={ClipboardList} title={t('buyList')}
      subtitle={rows.length ? `${rows.length} ${t('totalItems')}` : ''} width="max-w-4xl">
      {!rows.length ? (
        <Empty icon={PackageCheck}>{t('nothingToBuy')}</Empty>
      ) : (
        <>
          <div className="space-y-2">
            {rows.map((p) => {
              const c = findCategory(categories, p.category)
              const col = getColor(c.color)
              const Icon = getIcon(c.icon)
              const out = stockStatus(p) === 'low'
              return (
                <div key={p.id} className={`flex items-center gap-3 rounded-xl border-2 p-3 ${
                  out ? 'border-debt/40 bg-debt/5' : 'border-accent/30 bg-accent/5'}`}>
                  <div className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl ${col.soft} border`}>
                    <Icon size={20} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-base font-bold text-slate-100">{pname(p)}</div>
                    <div className="num text-xs text-slate-500">
                      {t('currentStock')} {round2(p.stock_qty)} · {t('minStock')} {p.alert_min_stock} {baseUnit(p)}
                    </div>
                  </div>
                  <div className="text-center">
                    <div className="text-[11px] font-bold text-slate-500">{t('suggestedQty')}</div>
                    <div className="num text-2xl font-extrabold text-accent">{p.need}</div>
                    <div className="text-[11px] text-slate-500">{baseUnit(p)}</div>
                  </div>
                  {can('costs') && (
                    <div className="w-24 text-end">
                      <div className="text-[11px] font-bold text-slate-500">{t('estCost')}</div>
                      <div className="num text-base font-extrabold text-slate-200">{fmtUSD(p.est)}</div>
                    </div>
                  )}
                </div>
              )
            })}
          </div>

          <div className="mt-4 flex items-center justify-between gap-3 border-t border-grid pt-4">
            {can('costs') && (
              <div>
                <span className="text-sm font-bold text-slate-400">{t('totalEst')}</span>
                <div className="num text-2xl font-extrabold text-accent">{fmtUSD(total)}</div>
              </div>
            )}
            <button className="btn-amber ms-auto h-14 px-6"
              onClick={() => setPrintJob({ kind: 'buylist', data: { rows, total, categories, showCost: can('costs') } })}>
              <Printer size={20} /> {t('print')}
            </button>
          </div>
        </>
      )}
    </Modal>
  )
}
