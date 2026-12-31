import { fmtDate, fmtDateTime, fmtIQD, fmtUSD, usdToIqd } from '../lib/money'
import { t } from '../lib/i18n'
import { billBalance } from '../lib/service'

const TX_LABEL = { bill: 'bill', payment: 'txPayment', opening: 'txOpening' }

/** What the shop owes one company, and every paper behind it. */
export default function SupplierStatementA4({ doc, store }) {
  if (!doc) return null
  const { supplier, ledger, bills = [], rate } = doc
  const cur = supplier.currency === 'IQD' ? 'IQD' : 'USD'
  const money = (v) => (cur === 'IQD' ? fmtIQD(v || 0, { suffix: false }) : fmtUSD(v || 0))
  const balance = supplier.balance || 0
  const open = bills.filter((b) => billBalance(b) > 0)

  return (
    <div className="sheet-a4">
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
        <div>
          <div style={{ fontSize: 16, fontWeight: 700 }}>{store.name}</div>
          <div className="num">{store.phone}</div>
        </div>
        <div>
          <div style={{ fontSize: 15, fontWeight: 700 }}>{t('supplierStatement')}</div>
          <div className="num">{fmtDate(Date.now())}</div>
          <div className="num">1$ = {Math.round(rate).toLocaleString('en-US')} IQD</div>
        </div>
      </div>

      <table style={{ marginBottom: 10 }}>
        <tbody>
          <tr>
            <th style={{ width: '16%' }}>{t('supplierName')}</th><td>{supplier.name}</td>
            <th style={{ width: '14%' }}>{t('phone')}</th><td className="num">{supplier.phone || '—'}</td>
          </tr>
          <tr>
            <th>{t('supplierCity')}</th><td>{supplier.company || '—'}</td>
            <th>{t('weOwe')}</th>
            <td className="num" style={{ fontWeight: 700 }}>{money(balance)} {cur}</td>
          </tr>
        </tbody>
      </table>

      <table>
        <thead>
          <tr>
            <th style={{ width: '16%' }}>{t('date')}</th>
            <th style={{ width: '12%' }}>{t('type')}</th>
            <th style={{ width: '10%' }}>{t('ref')}</th>
            <th>{t('note')}</th>
            <th style={{ width: '14%' }}>{t('amount')}</th>
            <th style={{ width: '16%' }}>{t('balance')}</th>
          </tr>
        </thead>
        <tbody>
          {ledger.map((e) => (
            <tr key={e.id}>
              <td className="num">{fmtDateTime(e.datetime)}</td>
              <td>{t(TX_LABEL[e.type] || 'type')}</td>
              <td className="num">{e.ref_id ? `#${e.ref_id}` : '—'}</td>
              <td>{e.note || ''}</td>
              <td className="num" style={{ textAlign: 'end' }}>
                {e.amount > 0 ? '+' : ''}{money(e.amount)}
              </td>
              <td className="num" style={{ textAlign: 'end', fontWeight: 700 }}>
                {money(e.balance_after)}
              </td>
            </tr>
          ))}
          <tr>
            <td colSpan={4} style={{ textAlign: 'start', fontWeight: 700 }}>{t('weOwe')}</td>
            <td className="num" style={{ textAlign: 'end', fontWeight: 700 }}>{money(balance)}</td>
            <td className="num" style={{ textAlign: 'end', fontWeight: 700 }}>
              {cur === 'IQD' ? fmtUSD(balance / rate) : fmtIQD(usdToIqd(balance, rate), { suffix: false })}
            </td>
          </tr>
        </tbody>
      </table>

      {open.length > 0 && (
        <>
          <div style={{ marginTop: 14, fontWeight: 700 }}>{t('openBills')}</div>
          <table style={{ marginTop: 4 }}>
            <thead>
              <tr>
                <th style={{ width: '12%' }}>{t('billNo')}</th>
                <th style={{ width: '16%' }}>{t('billDate')}</th>
                <th style={{ width: '16%' }}>{t('dueDate')}</th>
                <th>{t('supplierRef')}</th>
                <th style={{ width: '14%' }}>{t('billTotal')}</th>
                <th style={{ width: '14%' }}>{t('remaining')}</th>
              </tr>
            </thead>
            <tbody>
              {open.map((b) => (
                <tr key={b.id}>
                  <td className="num">#{b.bill_no}</td>
                  <td className="num">{fmtDate(b.datetime)}</td>
                  <td className="num">{b.due_date ? fmtDate(b.due_date) : '—'}</td>
                  <td className="num">{b.supplier_ref || ''}</td>
                  <td className="num" style={{ textAlign: 'end' }}>{money(b.total)}</td>
                  <td className="num" style={{ textAlign: 'end', fontWeight: 700 }}>
                    {money(billBalance(b))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 36 }}>
        <div style={{ width: '40%', borderTop: '1px solid #000', paddingTop: 4 }}>{t('signStore')}</div>
        <div style={{ width: '40%', borderTop: '1px solid #000', paddingTop: 4 }}>{t('supplier')}</div>
      </div>
    </div>
  )
}
