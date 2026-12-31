import { useEffect, useMemo, useState } from 'react'
import {
  BarChart3, Boxes, Building2, Coins, HandCoins, Percent, Printer, Receipt,
  TrendingDown, TrendingUp, Wallet,
} from 'lucide-react'
import { useApp } from '../state/AppContext'
import { t } from '../lib/i18n'
import { fmtDate, fmtIQD, fmtUSD, round2 } from '../lib/money'
import { PRESETS, rangeFor, toInputDate } from '../lib/period'
import { ownerPosition, periodReport } from '../lib/service'
import OwnerDraws from '../components/OwnerDraws'
import { findCategory, getColor, getIcon } from '../lib/catalog'
import { Empty, Field } from '../components/ui'

function Stat({ label, value, sub, tone = 'text-slate-100', icon: Icon, big = false }) {
  return (
    <div className="panel p-4">
      <div className="flex items-center gap-2 text-sm font-bold text-slate-400">
        {Icon && <Icon size={16} className="opacity-70" />}{label}
      </div>
      <div className={`num mt-1 font-extrabold leading-tight ${big ? 'text-3xl' : 'text-2xl'} ${tone}`}>
        {value}
      </div>
      {sub && <div className="num mt-0.5 text-xs text-slate-500">{sub}</div>}
    </div>
  )
}

/** A bar per day, sized against the busiest day in the range. */
function DailyBars({ daily }) {
  const max = Math.max(1, ...daily.map((d) => Math.abs(d.sales_iqd)))
  return (
    <div className="space-y-1.5">
      {daily.map((d) => {
        const loss = d.profit_iqd < 0
        return (
          <div key={d.day} className="flex items-center gap-2">
            <span className="num w-24 shrink-0 text-xs text-slate-500">{d.day.slice(5)}</span>
            <div className="h-6 flex-1 overflow-hidden rounded-lg bg-canvas/70">
              <div className="h-full rounded-lg bg-accent/70"
                style={{ width: `${Math.max(2, (Math.abs(d.sales_iqd) / max) * 100)}%` }} />
            </div>
            <span className="num w-32 shrink-0 text-end text-xs text-slate-300">
              {fmtIQD(d.sales_iqd, { suffix: false })}
            </span>
            <span className={`num w-28 shrink-0 text-end text-xs font-bold ${loss ? 'text-debt' : 'text-cash'}`}>
              {d.profit_iqd > 0 ? '+' : ''}{fmtIQD(d.profit_iqd, { suffix: false })}
            </span>
          </div>
        )
      })}
    </div>
  )
}

export default function Reports() {
  const { rate, categories, setPrintJob } = useApp()
  const [preset, setPreset] = useState('thisMonth')
  const [from, setFrom] = useState(toInputDate(Date.now()))
  const [to, setTo] = useState(toInputDate(Date.now()))
  const [data, setData] = useState(null)
  const [pos, setPos] = useState(null)
  const [busy, setBusy] = useState(true)

  const range = useMemo(() => rangeFor(preset, Date.now(),
    from ? new Date(from).getTime() : null, to ? new Date(to).getTime() : null), [preset, from, to])

  useEffect(() => {
    let alive = true
    setBusy(true)
    Promise.all([periodReport(range.from, range.to), ownerPosition(rate)])
      .then(([r, p]) => { if (alive) { setData(r); setPos(p); setBusy(false) } })
    return () => { alive = false }
  }, [range.from, range.to, rate])

  const loss = data && data.net_profit_iqd < 0
  /**
   * A quiet period hides the profit block — but not the position or the
   * drawings book: those are where the shop stands, not what it did this week,
   * and an owner still needs to take money out on a slow day.
   */
  const empty = data && data.invoice_count === 0 && data.expenses_iqd === 0

  return (
    <div className="screen-only h-[calc(100vh-124px)] overflow-y-auto p-3">
      {/* ------------------------------------------------ period picker */}
      <div className="panel mb-3 p-3">
        <div className="flex flex-wrap items-end gap-2">
          <div className="flex flex-wrap gap-1.5">
            {PRESETS.map((k) => (
              <button key={k} onClick={() => setPreset(k)}
                className={`btn h-11 px-4 text-sm ${
                  preset === k ? 'bg-accent text-slate-900' : 'bg-grid/50 text-slate-200 hover:bg-grid'}`}>
                {t(k)}
              </button>
            ))}
          </div>
          {preset === 'custom' && (
            <div className="flex items-end gap-2">
              <Field label={t('from')}>
                <input type="date" className="num input h-11" value={from}
                  onChange={(e) => setFrom(e.target.value)} />
              </Field>
              <Field label={t('to')}>
                <input type="date" className="num input h-11" value={to}
                  onChange={(e) => setTo(e.target.value)} />
              </Field>
            </div>
          )}
          <div className="num ms-auto flex items-center gap-3 text-sm text-slate-400">
            {fmtDate(range.from)} — {fmtDate(range.to)}
          </div>
          <button className="btn-ghost h-11 px-4" disabled={!data}
            onClick={() => setPrintJob({ kind: 'report', data: { ...data, rate, categories, position: pos } })}>
            <Printer size={18} /> {t('print')}
          </button>
        </div>
      </div>

      {busy || !data ? (
        <Empty icon={BarChart3}>…</Empty>
      ) : (
        <div className="space-y-3">
          {/* ------------------------- the one number the owner came for */}
          {empty ? (
            <div className="panel p-6">
              <Empty icon={BarChart3}>{t('noData')}</Empty>
            </div>
          ) : (
          <div className={`panel flex flex-wrap items-center justify-between gap-6 p-6 ${
            loss ? 'border-debt/40' : 'border-cash/40'}`}>
            <div>
              <div className="flex items-center gap-2 text-base font-bold text-slate-400">
                <Percent size={19} className={loss ? 'text-debt' : 'text-cash'} /> {t('exactIncome')}
              </div>
              <div className={`num mt-1 text-5xl font-extrabold leading-none ${
                loss ? 'text-debt' : 'text-cash'}`}>
                {fmtIQD(data.net_profit_iqd, { suffix: false })}
              </div>
              <div className="num mt-2 text-base text-slate-400">
                {fmtUSD(round2(data.net_profit_iqd / rate))}
              </div>
            </div>
            <div className="num flex flex-wrap gap-x-8 gap-y-2 text-sm">
              {[
                [t('netSales'), fmtIQD(data.net_sales_iqd, { suffix: false }), 'text-accent'],
                [t('costOfGoods'), `− ${fmtIQD(data.cogs_iqd, { suffix: false })}`, 'text-slate-300'],
                [t('pettyExpenses'), `− ${fmtIQD(data.expenses_iqd, { suffix: false })}`, 'text-debt'],
                [t('marginPct'), `${data.margin_pct}%`, 'text-slate-300'],
                [t('invoiceCount'), String(data.invoice_count), 'text-slate-300'],
              ].map(([k, v, tone]) => (
                <div key={k}>
                  <div className="text-xs font-bold text-slate-500">{k}</div>
                  <div className={`text-lg font-extrabold ${tone}`}>{v}</div>
                </div>
              ))}
            </div>
          </div>
          )}

          {/* ------------------- what the shop holds, and what it still owes */}
          {pos && (
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
              <Stat label={t('cashOnHand')} icon={Wallet} tone="text-cash"
                value={fmtIQD(pos.cash_iqd, { suffix: false })}
                sub={`${fmtIQD(pos.cash_native.iqd, { suffix: false })} + ${fmtUSD(pos.cash_native.usd)}`} />
              <Stat label={t('stockValue')} icon={Boxes} tone="text-sky-300"
                value={fmtIQD(pos.stock_iqd, { suffix: false })}
                sub={fmtUSD(round2(pos.stock_iqd / rate))} />
              <Stat label={t('receivable')} icon={HandCoins} tone="text-accent"
                value={fmtIQD(pos.receivable_iqd, { suffix: false })}
                sub={`${pos.debtor_count} ${t('contractors')}`} />
              <Stat label={t('payable')} icon={Building2} tone="text-debt"
                value={fmtIQD(pos.payable_iqd, { suffix: false })}
                sub={`${fmtUSD(pos.payable_usd)} + ${fmtIQD(pos.payable_iqd_native, { suffix: false })}`} />
              <Stat label={t('netWorth')} icon={TrendingUp} big
                tone={pos.net_worth_iqd < 0 ? 'text-debt' : 'text-cash'}
                value={fmtIQD(pos.net_worth_iqd, { suffix: false })}
                sub={t('netWorthHint')} />
            </div>
          )}

          {!empty && (
          <div className="grid grid-cols-1 gap-3 xl:grid-cols-[1fr_1fr]">
            {/* ---------------------------------------------- breakdown */}
            <div className="panel p-4">
              <h3 className="mb-3 text-base font-extrabold text-slate-100">{t('income')}</h3>
              {[
                [t('cash'), data.cash_sales_iqd, `${data.cash_count} ${t('invoiceCount')}`, 'text-cash'],
                [t('credit'), data.credit_sales_iqd, `${data.credit_count} ${t('invoiceCount')}`, 'text-debt'],
                [t('totalSales'), data.sales_iqd, '', 'text-slate-100'],
                [t('returns'), -data.returns_iqd, '', 'text-debt'],
                [t('netSales'), data.net_sales_iqd, '', 'text-accent'],
                [t('costOfGoods'), -data.cogs_iqd, '', 'text-slate-300'],
                [t('grossProfit'), data.gross_profit_iqd, '', 'text-cash'],
                [t('pettyExpenses'), -data.expenses_iqd, '', 'text-debt'],
                [t('netProfit'), data.net_profit_iqd, '', loss ? 'text-debt' : 'text-cash'],
              ].map(([label, value, note, tone], i, arr) => (
                <div key={label}
                  className={`flex items-center justify-between py-2 ${
                    i === arr.length - 1 ? 'mt-1 border-t-2 border-grid pt-3' : 'border-b border-grid/50'}`}>
                  <span className="text-sm font-bold text-slate-400">
                    {label}{note && <span className="num ms-2 text-xs text-slate-600">{note}</span>}
                  </span>
                  <span className={`num text-base font-extrabold ${tone}`}>
                    {fmtIQD(value, { suffix: false })}
                  </span>
                </div>
              ))}
              <p className="mt-2 text-xs text-slate-600">{t('profitNote')}</p>
            </div>

            {/* ------------------------------------------- cash + buying */}
            <div className="space-y-3">
              <div className="panel p-4">
                <h3 className="mb-3 flex items-center gap-2 text-base font-extrabold text-slate-100">
                  <Wallet size={17} className="text-cash" /> {t('cashFlow')}
                </h3>
                <div className="grid grid-cols-3 gap-3">
                  {[
                    [t('moneyIn'), data.cash_in_iqd, data.cash_in_usd, 'text-cash'],
                    [t('moneyOut'), data.cash_out_iqd, data.cash_out_usd, 'text-debt'],
                    [t('difference'), data.cash_net_iqd, data.cash_net_usd,
                      data.cash_net_iqd < 0 ? 'text-debt' : 'text-accent'],
                  ].map(([label, iqd, usd, tone]) => (
                    <div key={label} className="rounded-xl border-2 border-grid bg-canvas/60 px-3 py-2">
                      <div className="text-xs font-bold text-slate-500">{label}</div>
                      <div className={`num text-lg font-extrabold ${tone}`}>
                        {fmtIQD(iqd, { suffix: false })}
                      </div>
                      <div className="num text-xs text-slate-500">{fmtUSD(usd)}</div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="panel p-4">
                <h3 className="mb-3 flex items-center gap-2 text-base font-extrabold text-slate-100">
                  <Receipt size={17} className="text-indigo-400" /> {t('purchasesInPeriod')}
                </h3>
                <div className="grid grid-cols-3 gap-3">
                  {[
                    [t('billTotal'), fmtUSD(data.purchases_usd), `${data.purchase_count} ${t('bills')}`],
                    [t('payCompany'), fmtUSD(data.supplier_paid_usd), ''],
                    [t('debtCollected'), fmtIQD(data.collected_iqd, { suffix: false }), fmtUSD(data.collected_usd)],
                  ].map(([label, value, note]) => (
                    <div key={label} className="rounded-xl border-2 border-grid bg-canvas/60 px-3 py-2">
                      <div className="text-xs font-bold text-slate-500">{label}</div>
                      <div className="num text-lg font-extrabold text-slate-200">{value}</div>
                      {note && <div className="num text-xs text-slate-500">{note}</div>}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
          )}

          {/* -------------------------------------------- owner drawings */}
          <OwnerDraws report={data} />

          {/* ---------------------------------------------------- daily */}
          {data.daily.length > 0 && (
            <div className="panel p-4">
              <h3 className="mb-3 text-base font-extrabold text-slate-100">{t('perDay')}</h3>
              <DailyBars daily={data.daily} />
            </div>
          )}

          {/* ---------------------------------------------------- items */}
          {data.items.length > 0 && (
            <div className="panel p-4">
              <h3 className="mb-3 text-base font-extrabold text-slate-100">{t('bestItems')}</h3>
              <table className="w-full">
                <thead>
                  <tr className="border-b border-grid">
                    <th className="th text-start">{t('item')}</th>
                    <th className="th w-24 text-end">{t('qty')}</th>
                    <th className="th w-36 text-end">{t('totalSales')}</th>
                    <th className="th w-36 text-end">{t('costOfGoods')}</th>
                    <th className="th w-36 text-end">{t('grossProfit')}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.slice(0, 15).map((r) => {
                    const c = findCategory(categories, r.category)
                    const Icon = getIcon(c.icon)
                    return (
                      <tr key={r.sku} className="h-12 border-b border-grid/50">
                        <td className="td">
                          <div className="flex items-center gap-2">
                            <div className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${getColor(c.color).soft} border`}>
                              <Icon size={15} />
                            </div>
                            <span className="truncate text-sm font-bold text-slate-100">{r.name_ku}</span>
                          </div>
                        </td>
                        <td className="num td text-end text-sm text-slate-300">{r.qty}</td>
                        <td className="num td text-end text-sm text-slate-300">
                          {fmtIQD(r.sales_iqd, { suffix: false })}
                        </td>
                        <td className="num td text-end text-sm text-slate-500">
                          {fmtIQD(r.cogs_iqd, { suffix: false })}
                        </td>
                        <td className={`num td text-end text-sm font-extrabold ${
                          r.profit_iqd < 0 ? 'text-debt' : 'text-cash'}`}>
                          {fmtIQD(r.profit_iqd, { suffix: false })}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
