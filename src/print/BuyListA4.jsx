import { fmtDate, fmtUSD, round2 } from '../lib/money'
import { pname, t } from '../lib/i18n'
import { findCategory } from '../lib/catalog'
import { baseUnit } from '../lib/units'

/** The sheet that goes to the supplier, with a tick column for receiving. */
export default function BuyListA4({ doc, store }) {
  if (!doc) return null
  const { rows, total, categories, showCost } = doc

  return (
    <div className="sheet-a4">
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
        <div>
          <div style={{ fontSize: 16, fontWeight: 700 }}>{store.name}</div>
          <div className="num">{store.phone}</div>
        </div>
        <div>
          <div style={{ fontSize: 15, fontWeight: 700 }}>{t('buyList')}</div>
          <div className="num">{fmtDate(Date.now())}</div>
        </div>
      </div>

      <table>
        <thead>
          <tr>
            <th style={{ width: '5%' }}>#</th>
            <th>{t('item')}</th>
            <th style={{ width: '16%' }}>{t('category')}</th>
            <th style={{ width: '12%' }}>{t('currentStock')}</th>
            <th style={{ width: '12%' }}>{t('suggestedQty')}</th>
            {showCost && <th style={{ width: '12%' }}>{t('estCost')}</th>}
            <th style={{ width: '8%' }}>✓</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((p, i) => (
            <tr key={p.id}>
              <td className="num">{i + 1}</td>
              <td>{pname(p)}</td>
              <td>{findCategory(categories, p.category).name}</td>
              <td className="num">{round2(p.stock_qty)} {baseUnit(p)}</td>
              <td className="num" style={{ fontWeight: 700 }}>{p.need} {baseUnit(p)}</td>
              {showCost && <td className="num">{fmtUSD(p.est)}</td>}
              <td />
            </tr>
          ))}
          {showCost && (
            <tr>
              <td colSpan={5} style={{ textAlign: 'start', fontWeight: 700 }}>{t('totalEst')}</td>
              <td className="num" style={{ fontWeight: 700 }}>{fmtUSD(total)}</td>
              <td />
            </tr>
          )}
        </tbody>
      </table>

      <div style={{ marginTop: 36, width: '40%', borderTop: '1px solid #000', paddingTop: 4 }}>
        {t('signStore')}
      </div>
    </div>
  )
}
