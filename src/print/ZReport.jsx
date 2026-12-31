import { fmtDateTime, fmtIQD, fmtUSD } from '../lib/money'
import { t } from '../lib/i18n'

/** 80mm Z-Report for the shift handover. */
export default function ZReport({ doc, store }) {
  if (!doc) return null
  const s = doc.shift
  const Row = ({ k, v }) => (
    <tr><td>{k}</td><td className="num" style={{ textAlign: 'end' }}>{v}</td></tr>
  )
  const state = Math.abs(doc.discrepancy_usd) < 0.005 && Math.abs(doc.discrepancy_iqd) < 1
    ? t('matched')
    : (doc.discrepancy_usd < 0 || doc.discrepancy_iqd < 0) ? t('shortage') : t('overage')

  return (
    <div className="receipt-80">
      <div style={{ textAlign: 'center' }}>
        <div className="big">{store.name}</div>
        <div className="big">{t('zReport')} <span className="num">#{s.id}</span></div>
        <div className="rule" />
      </div>
      <table>
        <tbody>
          <Row k={t('openedAt')} v={fmtDateTime(s.opened_at)} />
          <Row k={t('closeShift')} v={fmtDateTime(doc.closed_at)} />
          {doc.cashier ? <Row k={t('cashier')} v={doc.cashier} /> : null}
          <Row k={t('rate')} v={`1$ = ${Math.round(doc.rate).toLocaleString('en-US')}`} />
        </tbody>
      </table>

      <div className="rule" />
      <div className="num" style={{ fontWeight: 700 }}>IQD</div>
      <table>
        <tbody>
          <Row k={t('openingFloat')} v={fmtIQD(s.opening_float_iqd || 0, { suffix: false })} />
          <Row k={t('cashInvoices')} v={fmtIQD(doc.sales_iqd, { suffix: false })} />
          <Row k={t('debtCollected')} v={fmtIQD(doc.collected_iqd, { suffix: false })} />
          <Row k={t('cashRefunds')} v={`-${fmtIQD(doc.refunds_iqd, { suffix: false })}`} />
          <Row k={t('pettyExpenses')} v={`-${fmtIQD(doc.expenses_iqd, { suffix: false })}`} />
          <Row k={t('payCompany')} v={`-${fmtIQD(doc.supplier_iqd || 0, { suffix: false })}`} />
          <Row k={t('expectedCash')} v={fmtIQD(doc.expected_iqd, { suffix: false })} />
          <Row k={t('countedCash')} v={fmtIQD(doc.counted_iqd, { suffix: false })} />
          <Row k={t('discrepancy')} v={fmtIQD(doc.discrepancy_iqd, { suffix: false })} />
        </tbody>
      </table>

      <div className="rule" />
      <div className="num" style={{ fontWeight: 700 }}>USD</div>
      <table>
        <tbody>
          <Row k={t('openingFloat')} v={fmtUSD(s.opening_float_usd || 0)} />
          <Row k={t('cashInvoices')} v={fmtUSD(doc.sales_usd)} />
          <Row k={t('debtCollected')} v={fmtUSD(doc.collected_usd)} />
          <Row k={t('cashRefunds')} v={`-${fmtUSD(doc.refunds_usd)}`} />
          <Row k={t('pettyExpenses')} v={`-${fmtUSD(doc.expenses_usd)}`} />
          <Row k={t('payCompany')} v={`-${fmtUSD(doc.supplier_usd || 0)}`} />
          <Row k={t('expectedCash')} v={fmtUSD(doc.expected_usd)} />
          <Row k={t('countedCash')} v={fmtUSD(doc.counted_usd)} />
          <Row k={t('discrepancy')} v={fmtUSD(doc.discrepancy_usd)} />
        </tbody>
      </table>

      <div className="rule" />
      <div style={{ textAlign: 'center', fontWeight: 700, fontSize: 13 }}>{state}</div>
      {doc.note ? <div style={{ marginTop: 4 }}>{t('note')}: {doc.note}</div> : null}

      <div className="rule" />
      <table>
        <tbody>
          <Row k={`${t('cashSweep')} IQD`} v={fmtIQD(doc.sweep_iqd || 0, { suffix: false })} />
          <Row k={`${t('cashSweep')} $`} v={fmtUSD(doc.sweep_usd || 0)} />
          <Row k={`${t('carryFloat')} IQD`} v={fmtIQD(doc.carry_iqd || 0, { suffix: false })} />
          <Row k={`${t('carryFloat')} $`} v={fmtUSD(doc.carry_usd || 0)} />
        </tbody>
      </table>
      <div style={{ marginTop: 22 }}>{t('signStore')}: ____________________</div>
    </div>
  )
}
