import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  Check, ClipboardList, Package, PackagePlus, Pencil, Plus, Search, Tags, Trash2, X,
} from 'lucide-react'
import { db, defaultTier2 } from '../db/db'
import { useApp } from '../state/AppContext'
import { pname, t } from '../lib/i18n'
import { fmtIQD, fmtUSD, round2 } from '../lib/money'
import { findCategory, getColor, getIcon } from '../lib/catalog'
import { baseUnit, costIqd, priceRate, stockLabel, stockStatus } from '../lib/units'
import CategoryBar from '../components/CategoryBar'
import CategoryManager from '../components/CategoryManager'
import RestockModal from '../components/RestockModal'
import BuyListModal, { buyList } from '../components/BuyListModal'
import { Confirm, Empty, Field, Modal, StatusBadge } from '../components/ui'

const BLANK = {
  sku: '', barcode: '', name_ku: '', name_en: '', category: 'misc',
  base_unit_ku: 'دانە', base_unit_en: 'Piece', sub_unit_ku: '', sub_unit_en: '',
  ratio: 1, stock_qty: 0, alert_min_stock: 0,
  cost_price_usd: 0, sell_price_iqd: 0, sell_price2_iqd: 0, price_rate: 0, quick_pick: 1,
}

export default function Inventory() {
  const { rate, notify, categories, can } = useApp()
  const [q, setQ] = useState('')
  const [cat, setCat] = useState('all')
  const [edit, setEdit] = useState(null)
  const [restock, setRestock] = useState(null)
  const [askDel, setAskDel] = useState(null)
  const [catsOpen, setCatsOpen] = useState(false)
  const [buyOpen, setBuyOpen] = useState(false)

  const products = useLiveQuery(() => db.products.toArray(), [], [])

  const counts = useMemo(() => {
    const m = { all: products.length }
    for (const p of products) m[p.category] = (m[p.category] || 0) + 1
    return m
  }, [products])

  const rows = useMemo(() => {
    const s = q.trim().toLowerCase()
    return products
      .filter((p) => cat === 'all' || p.category === cat)
      .filter((p) => !s || (p.name_ku || '').includes(q.trim()) ||
        (p.name_en || '').toLowerCase().includes(s) ||
        String(p.sku).toLowerCase().includes(s) || String(p.barcode).includes(s))
      .sort((a, b) => stockStatus(a).localeCompare(stockStatus(b)) ||
        (a.name_ku || '').localeCompare(b.name_ku || '', 'ar'))
  }, [products, q, cat])

  const lowCount = products.filter((p) => stockStatus(p) === 'low').length
  const buyCount = useMemo(() => buyList(products).length, [products])
  const stockValue = round2(products.reduce((s, p) => s + Number(p.stock_qty) * Number(p.cost_price_usd), 0))

  const save = async () => {
    const p = { ...edit }
    if (!p.name_ku.trim()) { notify(t('required'), 'error'); return }
    ;['ratio', 'stock_qty', 'alert_min_stock', 'cost_price_usd', 'sell_price_iqd', 'sell_price2_iqd']
      .forEach((k) => { p[k] = Number(p[k]) || 0 })
    // A hand-made item is priced at today's rate; that is its purchase day.
    if (!(Number(p.price_rate) > 0)) p.price_rate = rate
    // A blank tier 2 is not "free": fall back to a sane step under tier 1.
    if (!(p.sell_price2_iqd > 0)) {
      p.sell_price2_iqd = defaultTier2(p.sell_price_iqd, p.cost_price_usd * p.price_rate)
    }
    p.ratio = Math.max(1, p.ratio)
    p.quick_pick = p.quick_pick ? 1 : 0
    if (!p.sku.trim()) p.sku = `X-${Date.now().toString(36).toUpperCase()}`
    if (p.id) { const { id, ...rest } = p; await db.products.update(id, rest) }
    else await db.products.add(p)
    setEdit(null)
    notify(t('done'), 'ok')
  }

  return (
    <div className="screen-only flex h-[calc(100vh-124px)] flex-col gap-3 p-3">
      <div className="panel shrink-0 p-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative min-w-[260px] flex-1">
            <Search size={20} className="pointer-events-none absolute top-1/2 -translate-y-1/2 text-slate-500 start-3" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('search')}
              className="input h-12 w-full ps-11" />
          </div>
          <div className="num flex items-center gap-3 rounded-xl border-2 border-grid bg-canvas/60 px-3.5 py-2 text-sm">
            <span className="text-slate-400">{products.length} {t('totalItems')}</span>
            {lowCount > 0 && <span className="font-bold text-debt">{lowCount} {t('stockLow')}</span>}
            {can('costs') && <span className="font-bold text-cash">{fmtUSD(stockValue)}</span>}
          </div>
          <button className="btn-ghost h-12 px-4" onClick={() => setBuyOpen(true)}>
            <ClipboardList size={20} /> {t('buyList')}
            {buyCount > 0 && (
              <span className="num rounded-lg bg-debt px-2 py-0.5 text-xs text-white">{buyCount}</span>
            )}
          </button>
          <button className="btn-ghost h-12 px-4" onClick={() => setCatsOpen(true)}>
            <Tags size={20} /> {t('categories')}
          </button>
          <button className="btn-amber h-12 px-4" onClick={() => setEdit({ ...BLANK })}>
            <Plus size={20} /> {t('newItem')}
          </button>
        </div>
        <div className="mt-2.5">
          <CategoryBar categories={categories} value={cat} onChange={setCat} counts={counts} />
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="card-grid grid grid-cols-2 gap-2.5 lg:grid-cols-3 xl:grid-cols-4">
          {rows.map((p) => {
            const c = findCategory(categories, p.category)
            const col = getColor(c.color)
            const Icon = getIcon(c.icon)
            const st = stockStatus(p)
            return (
              <div key={p.id} className="panel flex flex-col gap-2.5 p-3">
                <div className="flex items-start gap-2.5">
                  <div className={`grid h-12 w-12 shrink-0 place-items-center rounded-xl ${col.soft} border`}>
                    <Icon size={23} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="line-clamp-2 text-base font-bold leading-tight text-slate-100">{pname(p)}</div>
                    <div className="num mt-0.5 text-xs text-slate-500">{p.sku}</div>
                    {p.last_supplier_name && (
                      <div className="truncate text-[11px] text-slate-500">
                        {t('boughtFrom')} {p.last_supplier_name}
                      </div>
                    )}
                  </div>
                  <StatusBadge status={st} />
                </div>

                <div className="num rounded-xl bg-canvas/60 px-3 py-2 text-sm text-slate-300">
                  {stockLabel(p)}
                </div>

                <div className="flex items-end justify-between">
                  <div>
                    <div className="num text-2xl font-extrabold leading-none text-accent">
                      {fmtIQD(p.sell_price_iqd, { suffix: false })}
                      <span className="text-xs font-normal text-slate-600"> / {baseUnit(p)}</span>
                    </div>
                    <div className="num mt-1 text-sm text-slate-400">
                      {t('price2')} {fmtIQD(p.sell_price2_iqd, { suffix: false })}
                    </div>
                  </div>
                  <div className="text-end">
                    {can('costs') && (
                      <div className="num text-xs text-slate-500">
                        {t('avgCost')} {fmtUSD(p.cost_price_usd)} · {fmtIQD(costIqd(p), { suffix: false })}
                      </div>
                    )}
                    <div className="num mt-0.5 text-[11px] text-slate-600">
                      {t('fixedAt')} {Math.round(priceRate(p, rate)).toLocaleString('en-US')}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-[1fr_auto_auto] gap-2">
                  <button onClick={() => setRestock(p)}
                    className="btn-ghost h-11 text-sm hover:bg-cash/20 hover:text-cash">
                    <PackagePlus size={19} /> {t('restock')}
                  </button>
                  <button onClick={() => setEdit({ ...p })} className="btn-icon h-11 w-11 border-2 border-grid">
                    <Pencil size={18} />
                  </button>
                  <button onClick={() => setAskDel(p)}
                    className="btn-icon h-11 w-11 border-2 border-grid hover:bg-debt/20 hover:text-debt">
                    <Trash2 size={18} />
                  </button>
                </div>
              </div>
            )
          })}
        </div>
        {!rows.length && <Empty icon={Package}>{t('noResults')}</Empty>}
      </div>

      {/* ------------------------------------------------------- editor */}
      <Modal open={Boolean(edit)} onClose={() => setEdit(null)} icon={Package}
        title={edit?.id ? pname(edit) : t('newItem')} width="max-w-3xl">
        {edit && (
          <div className="space-y-5">
            <Field label={t('itemName')}>
              <input data-autofocus className="input-lg w-full" value={edit.name_ku}
                onChange={(e) => setEdit({ ...edit, name_ku: e.target.value })} />
            </Field>

            <Field label={t('category')}>
              <div className="flex flex-wrap gap-2">
                {categories.map((c) => {
                  const I = getIcon(c.icon)
                  const on = edit.category === c.id
                  return (
                    <button key={c.id} onClick={() => setEdit({ ...edit, category: c.id })}
                      className={`tap h-12 gap-2 px-3 ${on ? `${getColor(c.color).solid} border-transparent` : getColor(c.color).soft}`}>
                      <I size={19} />
                      <span className="text-sm font-bold">{c.name}</span>
                    </button>
                  )
                })}
              </div>
            </Field>

            <div className="grid grid-cols-4 gap-4">
              <Field label={`${t('price1')} (IQD)`} hint={t('perBaseUnit')}>
                <input className="num input-lg w-full" inputMode="numeric" value={edit.sell_price_iqd}
                  onChange={(e) => setEdit({ ...edit, sell_price_iqd: e.target.value })} />
              </Field>
              <Field label={`${t('price2')} (IQD)`} hint={t('tierHint')}>
                <input className="num input-lg w-full" inputMode="numeric" value={edit.sell_price2_iqd}
                  onChange={(e) => setEdit({ ...edit, sell_price2_iqd: e.target.value })} />
              </Field>
              <Field label={`${t('avgCost')} ($)`} hint={t('perBaseUnit')}>
                <input className="num input-lg w-full" inputMode="decimal" value={edit.cost_price_usd}
                  onChange={(e) => setEdit({ ...edit, cost_price_usd: e.target.value })} />
              </Field>
              <Field label={t('currentStock')}>
                <input className="num input-lg w-full" inputMode="decimal" value={edit.stock_qty}
                  onChange={(e) => setEdit({ ...edit, stock_qty: e.target.value })} />
              </Field>
            </div>

            <div className="grid grid-cols-3 gap-4">
              <Field label={t('baseUnit')}>
                <input className="input w-full" value={edit.base_unit_ku}
                  onChange={(e) => setEdit({ ...edit, base_unit_ku: e.target.value })} />
              </Field>
              <Field label={t('subUnit')}>
                <input className="input w-full" placeholder="مەتر" value={edit.sub_unit_ku}
                  onChange={(e) => setEdit({ ...edit, sub_unit_ku: e.target.value })} />
              </Field>
              <Field label={t('ratio')} hint={t('ratioHint')}>
                <input className="num input w-full" inputMode="numeric" value={edit.ratio}
                  onChange={(e) => setEdit({ ...edit, ratio: e.target.value })} />
              </Field>
            </div>

            <div className="grid grid-cols-3 gap-4">
              <Field label="بارکۆد">
                <input className="num input w-full" value={edit.barcode}
                  onChange={(e) => setEdit({ ...edit, barcode: e.target.value })} />
              </Field>
              <Field label={t('sku')}>
                <input className="num input w-full" value={edit.sku}
                  onChange={(e) => setEdit({ ...edit, sku: e.target.value })} />
              </Field>
              <Field label={t('stockWarn')}>
                <input className="num input w-full" inputMode="decimal" value={edit.alert_min_stock}
                  onChange={(e) => setEdit({ ...edit, alert_min_stock: e.target.value })} />
              </Field>
            </div>

            <button onClick={() => setEdit({ ...edit, quick_pick: edit.quick_pick ? 0 : 1 })}
              className={`tap h-14 w-full gap-3 ${edit.quick_pick ? 'border-cash/50 bg-cash/10 text-cash' : 'text-slate-400'}`}>
              {edit.quick_pick ? <Check size={22} /> : <X size={22} />}
              <span className="text-base font-bold">{t('showOnCounter')}</span>
            </button>

            <div className="flex justify-end gap-2 border-t border-grid pt-4">
              <button className="btn-ghost h-14 px-6" onClick={() => setEdit(null)}>{t('cancel')}</button>
              <button className="btn-amber h-14 px-8" onClick={save}><Check size={22} /> {t('save')}</button>
            </div>
          </div>
        )}
      </Modal>

      {restock && <RestockModal product={restock} onClose={() => setRestock(null)} />}

      <Confirm open={Boolean(askDel)} title={askDel ? pname(askDel) : ''} body={t('deleteAsk')}
        onNo={() => setAskDel(null)}
        onYes={async () => { await db.products.delete(askDel.id); setAskDel(null); notify(t('done'), 'ok') }} />

      <CategoryManager open={catsOpen} onClose={() => setCatsOpen(false)} />

      <BuyListModal open={buyOpen} onClose={() => setBuyOpen(false)} products={products} />
    </div>
  )
}
