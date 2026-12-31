import { fmtDate, fmtIQD, fmtUSD, round2 } from '../lib/money'
import { t } from '../lib/i18n'

/** The period sheet the owner keeps or hands to an accountant. */
export default function ReportA4({ doc, store }) {
  if (!doc) return null
  const pos = doc.position
  const rows = [
    [t('cash'), doc.cash_sales_iqd],
    [t('credit'), doc.credit_sales_iqd],
    [t('totalSales'), doc.sales_iqd],
    [t('returns'), -doc.returns_iqd],
    [t('netSales'), doc.net_sales_iqd],
    [t('costOfGoods'), -doc.cogs_iqd],
    [t('grossProfit'), doc.gross_profit_iqd],
    [t('pettyExpenses'), -doc.expenses_iqd],
    [t('netProfit'), doc.net_profit_iqd],
  ]

  return (
    <div className="sheet-a4">
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
        <div>
          <div style={{ fontSize: 16, fontWeight: 700 }}>{store.name}</div>
          <div className="num">{store.phone}</div>
        </div>
        <div>
          <div style={{ fontSize: 15, fontWeight: 700 }}>{t('reports')}</div>
          <div className="num">{fmtDate(doc.from)} — {fmtDate(doc.to)}</div>
          <div className="num">1$ = {Math.round(doc.rate).toLocaleString('en-US')} IQD</div>
        </div>
      </div>

      <table style={{ marginBottom: 12 }}>
        <thead>
          <tr><th>{t('period')}</th><th style={{ width: '25%' }}>IQD</th><th style={{ width: '20%' }}>USD</th></tr>
        </thead>
        <tbody>
          {rows.map(([label, value], i) => (
            <tr key={label}>
              <td style={{ fontWeight: i === rows.length - 1 ? 700 : 400 }}>{label}</td>
              <td className="num" style={{ textAlign: 'end', fontWeight: i === rows.length - 1 ? 700 : 400 }}>
                {fmtIQD(value, { suffix: false })}
              </td>
              <td className="num" style={{ textAlign: 'end' }}>{fmtUSD(round2(value / doc.rate))}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <table style={{ marginBottom: 12 }}>
        <thead>
          <tr>
            <th>{t('cashFlow')}</th>
            <th style={{ width: '25%' }}>IQD</th>
            <th style={{ width: '20%' }}>USD</th>
          </tr>
        </thead>
        <tbody>
          <tr><td>{t('moneyIn')}</td>
            <td className="num" style={{ textAlign: 'end' }}>{fmtIQD(doc.cash_in_iqd, { suffix: false })}</td>
            <td className="num" style={{ textAlign: 'end' }}>{fmtUSD(doc.cash_in_usd)}</td></tr>
          <tr><td>{t('moneyOut')}</td>
            <td className="num" style={{ textAlign: 'end' }}>{fmtIQD(doc.cash_out_iqd, { suffix: false })}</td>
            <td className="num" style={{ textAlign: 'end' }}>{fmtUSD(doc.cash_out_usd)}</td></tr>
          <tr><td style={{ fontWeight: 700 }}>{t('difference')}</td>
            <td className="num" style={{ textAlign: 'end', fontWeight: 700 }}>
              {fmtIQD(doc.cash_net_iqd, { suffix: false })}
            </td>
            <td className="num" style={{ textAlign: 'end', fontWeight: 700 }}>{fmtUSD(doc.cash_net_usd)}</td></tr>
          <tr><td>{t('purchasesInPeriod')}</td>
            <td className="num" style={{ textAlign: 'end' }}>—</td>
            <td className="num" style={{ textAlign: 'end' }}>{fmtUSD(doc.purchases_usd)}</td></tr>
        </tbody>
      </table>

      {doc.draw_count > 0 && (
        <>
          <div style={{ marginTop: 4, fontWeight: 700 }}>{t('draws')}</div>
          <table style={{ marginBottom: 12, marginTop: 4 }}>
            <thead>
              <tr>
                <th>{t('drawnBy')}</th>
                <th style={{ width: '18%' }}>{t('drawnAt')}</th>
                <th style={{ width: '22%' }}>{t('totalDrawn')}</th>
              </tr>
            </thead>
            <tbody>
              {doc.by_owner.map((o) => (
                <tr key={o.owner_id}>
                  <td>{o.owner_name}</td>
                  <td className="num">{fmtDate(o.last_at)}</td>
                  <td className="num" style={{ textAlign: 'end' }}>
                    {fmtIQD(o.total_iqd, { suffix: false })}
                  </td>
                </tr>
              ))}
              <tr>
                <td colSpan={2} style={{ fontWeight: 700 }}>{t('retained')}</td>
                <td className="num" style={{ textAlign: 'end', fontWeight: 700 }}>
                  {fmtIQD(doc.retained_iqd, { suffix: false })}
                </td>
              </tr>
            </tbody>
          </table>
        </>
      )}

      {pos && (
        <table style={{ marginBottom: 12 }}>
          <thead>
            <tr><th>{t('position')}</th><th style={{ width: '25%' }}>IQD</th><th style={{ width: '20%' }}>USD</th></tr>
          </thead>
          <tbody>
            {[
              [t('cashOnHand'), pos.cash_iqd],
              [t('stockValue'), pos.stock_iqd],
              [t('receivable'), pos.receivable_iqd],
              [t('payable'), -pos.payable_iqd],
              [t('netWorth'), pos.net_worth_iqd],
            ].map(([label, value], i, arr) => (
              <tr key={label}>
                <td style={{ fontWeight: i === arr.length - 1 ? 700 : 400 }}>{label}</td>
                <td className="num" style={{ textAlign: 'end', fontWeight: i === arr.length - 1 ? 700 : 400 }}>
                  {fmtIQD(value, { suffix: false })}
                </td>
                <td className="num" style={{ textAlign: 'end' }}>{fmtUSD(round2(value / doc.rate))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {doc.daily.length > 0 && (
        <table>
          <thead>
            <tr>
              <th style={{ width: '18%' }}>{t('date')}</th>
              <th style={{ width: '14%' }}>{t('invoiceCount')}</th>
              <th>{t('totalSales')}</th>
              <th style={{ width: '22%' }}>{t('costOfGoods')}</th>
              <th style={{ width: '22%' }}>{t('netProfit')}</th>
            </tr>
          </thead>
          <tbody>
            {doc.daily.map((d) => (
              <tr key={d.day}>
                <td className="num">{d.day}</td>
                <td className="num" style={{ textAlign: 'center' }}>{d.count}</td>
                <td className="num" style={{ textAlign: 'end' }}>{fmtIQD(d.sales_iqd, { suffix: false })}</td>
                <td className="num" style={{ textAlign: 'end' }}>{fmtIQD(d.cogs_iqd, { suffix: false })}</td>
                <td className="num" style={{ textAlign: 'end', fontWeight: 700 }}>
                  {fmtIQD(d.profit_iqd, { suffix: false })}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <div style={{ marginTop: 36, width: '40%', borderTop: '1px solid #000', paddingTop: 4 }}>
        {t('signStore')}
      </div>
    </div>
  )
}
