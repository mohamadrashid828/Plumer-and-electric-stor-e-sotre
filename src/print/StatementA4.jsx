import { fmtDate, fmtDateTime, fmtIQD, fmtUSD, round2 } from '../lib/money'
import { pname, t } from '../lib/i18n'

const TX_LABEL = { invoice: 'txInvoice', return: 'txReturn', payment: 'txPayment', opening: 'txOpening' }

/** Official A4 statement of account, with both signature lines. */
export default function StatementA4({ doc, store }) {
  if (!doc) return null
  const { customer, ledger, rate, detailed = false, invoices = {} } = doc
  const balance = customer.current_debt_iqd || 0

  return (
    <div className="sheet-a4">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 10 }}>
        <div>
          <div style={{ fontSize: 16, fontWeight: 700 }}>{store.name}</div>
          <div className="num">{store.phone}</div>
        </div>
        <div style={{ textAlign: 'start' }}>
          <div style={{ fontSize: 15, fontWeight: 700 }}>{t('statement')}</div>
          <div className="num">{fmtDate(Date.now())}</div>
          <div className="num">1$ = {Math.round(rate).toLocaleString('en-US')} IQD</div>
        </div>
      </div>

      <table style={{ marginBottom: 10 }}>
        <tbody>
          <tr>
            <th style={{ width: '16%' }}>{t('fullName')}</th><td>{customer.name}</td>
            <th style={{ width: '14%' }}>{t('phone')}</th><td className="num">{customer.phone}</td>
          </tr>
          <tr>
            <th>{t('projectTag')}</th><td>{customer.project_tag || '—'}</td>
            <th>{t('creditLimit')}</th>
            <td className="num">{fmtIQD(customer.credit_limit_iqd || 0, { suffix: false })}</td>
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
            <th style={{ width: '16%' }}>{t('running')}</th>
          </tr>
        </thead>
        <tbody>
          {ledger.map((e) => {
            // With `detailed`, each invoice is followed by the goods it covers,
            // so the contractor can check the debt against what he received.
            const inv = detailed && e.type === 'invoice' ? invoices[e.ref_id] : null
            return [
              <tr key={e.id}>
                <td className="num">{fmtDateTime(e.datetime)}</td>
                <td>{t(TX_LABEL[e.type] || 'type')}</td>
                <td className="num">{e.ref_id ? `#${e.ref_id}` : '—'}</td>
                <td>{e.note || ''}</td>
                <td className="num" style={{ textAlign: 'end' }}>
                  {e.amount_iqd > 0 ? '+' : ''}{fmtIQD(e.amount_iqd, { suffix: false })}
                </td>
                <td className="num" style={{ textAlign: 'end', fontWeight: 700 }}>
                  {fmtIQD(e.balance_after_iqd, { suffix: false })}
                </td>
              </tr>,
              inv && (
                <tr key={`${e.id}-lines`}>
                  <td />
                  <td colSpan={5} style={{ padding: 0 }}>
                    <table style={{ border: 0 }}>
                      <tbody>
                        {inv.lines.map((l, i) => (
                          <tr key={i}>
                            <td style={{ border: 0, paddingInlineStart: 8 }}>· {pname(l)}</td>
                            <td className="num" style={{ border: 0, width: '18%' }}>
                              {l.qty} {l.unit_label_ku}
                            </td>
                            <td className="num" style={{ border: 0, width: '18%' }}>
                              × {fmtIQD(l.unit_price_iqd, { suffix: false })}
                            </td>
                            <td className="num" style={{ border: 0, width: '18%', textAlign: 'end' }}>
                              {fmtIQD(l.line_total_iqd, { suffix: false })}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </td>
                </tr>
              ),
            ]
          })}
          <tr>
            <td colSpan={4} style={{ textAlign: 'start', fontWeight: 700 }}>{t('balance')}</td>
            <td className="num" style={{ textAlign: 'end', fontWeight: 700 }}>
              {fmtIQD(balance, { suffix: false })}
            </td>
            <td className="num" style={{ textAlign: 'end', fontWeight: 700 }}>
              {fmtUSD(round2(balance / rate))}
            </td>
          </tr>
        </tbody>
      </table>

      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 40 }}>
        <div style={{ width: '40%', borderTop: '1px solid #000', paddingTop: 4 }}>{t('signStore')}</div>
        <div style={{ width: '40%', borderTop: '1px solid #000', paddingTop: 4 }}>{t('signCustomer')}</div>
      </div>
    </div>
  )
}
