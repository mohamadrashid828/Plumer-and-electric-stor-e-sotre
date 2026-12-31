import { fmtDateTime, fmtIQD, fmtUSD } from '../lib/money'
import { pname, t } from '../lib/i18n'

/** 80mm thermal ticket. Kept deliberately plain — thermal heads hate grey. */
export default function Receipt80({ doc, store }) {
  if (!doc) return null

  return (
    <div className="receipt-80">
      <div style={{ textAlign: 'center' }}>
        <div className="big">{store.name}</div>
        <div className="num">{store.phone}</div>
        <div className="rule" />
        <div className="big">{t('receipt')} <span className="num">#{doc.invoice_no}</span></div>
      </div>

      <table>
        <tbody>
          <tr><td>{t('date')}</td><td className="num" style={{ textAlign: 'end' }}>{fmtDateTime(doc.datetime)}</td></tr>
          <tr><td>{t('customer')}</td>
            <td style={{ textAlign: 'end' }}>{doc.customer ? doc.customer.name : t('walkIn')}</td></tr>
          <tr><td>{t('rate')}</td>
            <td className="num" style={{ textAlign: 'end' }}>1$ = {Math.round(doc.rate).toLocaleString('en-US')}</td></tr>
        </tbody>
      </table>

      <div className="rule" />
      {doc.lines.map((l, i) => (
        <table key={i}>
          <tbody>
            <tr><td colSpan={2}>{pname(l)}</td></tr>
            <tr>
              <td className="num">
                {l.qty} {l.unit_label_ku} × {fmtIQD(l.unit_price_iqd, { suffix: false })}
              </td>
              <td className="num" style={{ textAlign: 'end', fontWeight: 700 }}>
                {fmtIQD(l.line_total_iqd, { suffix: false })}
              </td>
            </tr>
          </tbody>
        </table>
      ))}

      <div className="rule" />
      <table>
        <tbody>
          {doc.rounding_iqd ? (
            <tr>
              <td>{t('rounding')}</td>
              <td className="num" style={{ textAlign: 'end' }}>
                {doc.rounding_iqd > 0 ? '+' : ''}{doc.rounding_iqd}
              </td>
            </tr>
          ) : null}
          <tr>
            <td className="big">{t('subtotal')}</td>
            <td className="num big" style={{ textAlign: 'end' }}>
              {fmtIQD(doc.total_iqd, { suffix: false })}
            </td>
          </tr>
          <tr>
            <td className="num">USD</td>
            <td className="num" style={{ textAlign: 'end' }}>{fmtUSD(doc.total_usd)}</td>
          </tr>
        </tbody>
      </table>

      <div className="rule" />
      <div style={{ textAlign: 'center', fontWeight: 700, fontSize: 13 }}>
        {doc.type === 'cash' ? t('paidCash') : t('onCredit')}
      </div>

      {doc.type === 'credit' && (
        <>
          <div className="rule" />
          <table>
            <tbody>
              <tr><td>{t('prevBalance')}</td>
                <td className="num" style={{ textAlign: 'end' }}>
                  {fmtIQD(doc.prev_balance, { suffix: false })}
                </td></tr>
              <tr><td style={{ fontWeight: 700 }}>{t('newBalance')}</td>
                <td className="num" style={{ textAlign: 'end', fontWeight: 700 }}>
                  {fmtIQD(doc.new_balance, { suffix: false })}
                </td></tr>
            </tbody>
          </table>
          <div style={{ marginTop: 18 }}>{t('signCustomer')}: ____________________</div>
        </>
      )}

      <div className="rule" />
      <div style={{ textAlign: 'center' }}>{t('thanks')}</div>
    </div>
  )
}
