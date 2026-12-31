import Dexie from 'dexie'
import { hashPin } from '../lib/auth'
import { roundPrice } from '../lib/money'

/**
 * LocalStoreDB — 100% client-side IndexedDB store.
 *
 * Currency rule, as the shop actually works:
 *   · Goods are BOUGHT in USD from the importer  -> supplier debt is USD.
 *   · Goods are SOLD in IQD over the counter     -> shelf prices, invoices and
 *     customer debt are IQD.
 *   · A shelf price is fixed in dinars at the rate of the day the goods were
 *     bought (`price_rate`). Today's market rate does NOT re-price the shelf;
 *     only buying new stock does.
 */
export const db = new Dexie('LocalStoreDB')

const SCHEMA_V1 = {
  settings: 'key',
  products: '++id, sku, barcode, category, name_en, name_ku, quick_pick',
  customers: '++id, name, phone, project_tag',
  invoices: '++id, invoice_no, datetime, customer_id, type, shift_id',
  debt_ledger: '++id, customer_id, datetime, type, ref_id',
  returns: '++id, datetime, customer_id, settlement, shift_id',
  payments: '++id, datetime, customer_id, shift_id',
  expenses: '++id, datetime, shift_id',
  shifts: '++id, opened_at, closed_at, status',
  stock_moves: '++id, product_id, datetime, reason, ref_id',
}
const SCHEMA_V2 = { ...SCHEMA_V1, categories: 'id, sort' }
const SCHEMA_V3 = { ...SCHEMA_V2, users: '++id, username, role, active' }
const SCHEMA_V4 = {
  ...SCHEMA_V3,
  suppliers: '++id, name, phone',
  purchase_bills: '++id, bill_no, supplier_id, datetime, due_date, status, shift_id',
  supplier_payments: '++id, supplier_id, datetime, shift_id',
  supplier_ledger: '++id, supplier_id, datetime, type, ref_id',
}
const SCHEMA_V5 = {
  ...SCHEMA_V4,
  owners: '++id, name, active',
  owner_draws: '++id, owner_id, datetime, shift_id',
}

db.version(1).stores(SCHEMA_V1)
// v2: categories become data the shopkeeper owns, not a hard-coded list.
db.version(2).stores(SCHEMA_V2)
// v3: named users with roles, and a second price tier per product.
db.version(3).stores(SCHEMA_V3)
// v4: dinar shelf prices pinned to the purchase-day rate, and supplier payables.
db.version(4).stores(SCHEMA_V4).upgrade(async (tx) => {
  const rateRow = await tx.table('settings').get('rate_usd_to_iqd')
  const rate = Number(rateRow?.value) || DEFAULTS[SETTINGS_KEYS.RATE]

  await tx.table('products').toCollection().modify((p) => {
    if (p.price_rate == null) p.price_rate = rate
    if (p.sell_price_iqd == null) p.sell_price_iqd = roundPrice(Number(p.sell_price_usd) * rate)
    if (p.sell_price2_iqd == null) {
      p.sell_price2_iqd = Number(p.sell_price2_usd) > 0
        ? roundPrice(Number(p.sell_price2_usd) * rate)
        : defaultTier2(p.sell_price_iqd, Number(p.cost_price_usd) * rate)
    }
  })
  await tx.table('customers').toCollection().modify((c) => {
    if (c.current_debt_iqd == null) c.current_debt_iqd = Math.round(Number(c.current_debt_usd || 0) * rate)
    if (c.credit_limit_iqd == null) c.credit_limit_iqd = Math.round(Number(c.credit_limit_usd || 0) * rate)
  })
  await tx.table('debt_ledger').toCollection().modify((e) => {
    const r = Number(e.rate_at_tx) || rate
    if (e.amount_iqd == null) e.amount_iqd = Math.round(Number(e.amount_usd || 0) * r)
    if (e.balance_after_iqd == null) e.balance_after_iqd = Math.round(Number(e.balance_after_usd || 0) * r)
  })
})

// v5: companies that bill in dinars, and partners who draw money out.
db.version(5).stores(SCHEMA_V5).upgrade(async (tx) => {
  await tx.table('suppliers').toCollection().modify((sp) => {
    if (!sp.currency) sp.currency = 'USD'
    if (sp.balance == null) sp.balance = Number(sp.current_debt_usd) || 0
  })
  await tx.table('supplier_ledger').toCollection().modify((e) => {
    if (!e.currency) e.currency = 'USD'
    if (e.amount == null) e.amount = Number(e.amount_usd) || 0
    if (e.balance_after == null) e.balance_after = Number(e.balance_after_usd) || 0
  })
  await tx.table('purchase_bills').toCollection().modify((b) => {
    if (!b.currency) b.currency = 'USD'
    if (b.total == null) b.total = Number(b.total_usd) || 0
    if (b.paid == null) b.paid = Number(b.paid_usd) || 0
  })
  await tx.table('supplier_payments').toCollection().modify((p) => {
    if (!p.bill_currency) p.bill_currency = 'USD'
    if (p.amount == null) p.amount = Number(p.amount_usd) || 0
  })
})

/**
 * Tier 2 is the quiet "good customer" price: a small step down from tier 1 that
 * still clears cost. It is only a starting point — the shop edits it per item.
 */
export function defaultTier2(sellIqd, costIqd) {
  const floor = Number(costIqd) * 1.08
  const soft = Number(sellIqd) * 0.92
  return roundPrice(Math.max(floor, Math.min(soft, Number(sellIqd))))
}

export const SETTINGS_KEYS = {
  RATE: 'rate_usd_to_iqd',
  ACTIVE_SHIFT: 'active_shift_id',
  STORE_NAME: 'store_name',
  STORE_PHONE: 'store_phone',
  INVOICE_SEQ: 'invoice_seq',
  BILL_SEQ: 'bill_seq',
  SEED_VERSION: 'seed_version',
  DENSITY: 'density',
}

export const DEFAULTS = {
  [SETTINGS_KEYS.RATE]: 1520,          // 1 USD -> IQD (100$ = 152,000 IQD)
  [SETTINGS_KEYS.ACTIVE_SHIFT]: null,
  [SETTINGS_KEYS.STORE_NAME]: 'کۆگای کارەبا و ئاو',
  [SETTINGS_KEYS.STORE_PHONE]: '0750 000 0000',
  [SETTINGS_KEYS.INVOICE_SEQ]: 1000,
  [SETTINGS_KEYS.BILL_SEQ]: 500,
  [SETTINGS_KEYS.SEED_VERSION]: 0,
  [SETTINGS_KEYS.DENSITY]: 'pos',   // 'pos' = touch counter, 'pc' = desk PC
}

export async function getSetting(key) {
  const row = await db.settings.get(key)
  return row ? row.value : DEFAULTS[key]
}

export async function setSetting(key, value) {
  await db.settings.put({ key, value })
  return value
}

const nextSeq = (key) => db.transaction('rw', db.settings, async () => {
  const row = await db.settings.get(key)
  const next = (row ? row.value : DEFAULTS[key]) + 1
  await db.settings.put({ key, value: next })
  return next
})

export const nextInvoiceNo = () => nextSeq(SETTINGS_KEYS.INVOICE_SEQ)
export const nextBillNo = () => nextSeq(SETTINGS_KEYS.BILL_SEQ)

/* --------------------------------------------------------------- seeding */

const SEED_CATEGORIES = [
  { id: 'lighting',   name: 'لامپ و ڕووناکی',   icon: 'Lightbulb',   color: 'amber',   sort: 1 },
  { id: 'cable',      name: 'کێبڵ و واير',       icon: 'Cable',       color: 'orange',  sort: 2 },
  { id: 'switchgear', name: 'کلیل و فیوز',       icon: 'ToggleRight', color: 'violet',  sort: 3 },
  { id: 'ppr',        name: 'بۆری و پێکهاتە',    icon: 'Waves',       color: 'sky',     sort: 4 },
  { id: 'drain',      name: 'بۆری ئاوەڕۆ',       icon: 'Cylinder',    color: 'indigo',  sort: 5 },
  { id: 'sanitary',   name: 'ئامێری حەمام',      icon: 'ShowerHead',  color: 'cyan',    sort: 6 },
  { id: 'pump',       name: 'پەمپ و تانکی',      icon: 'Gauge',       color: 'teal',    sort: 7 },
  { id: 'tools',      name: 'ئامێرەکان',         icon: 'Wrench',      color: 'rose',    sort: 8 },
  { id: 'misc',       name: 'شتی تر',            icon: 'Package',     color: 'slate',   sort: 9 },
]

const SEED_RATE = DEFAULTS[SETTINGS_KEYS.RATE]

/**
 * Seed prices are authored in USD because that is what the importer charges,
 * then fixed into dinars at the seed rate — exactly what happens on a real
 * delivery day.
 */
const P = (sku, name, category, cost, sellUsd, stock, min, extra = {}) => {
  const sell_price_iqd = extra.iqd != null ? extra.iqd : roundPrice(sellUsd * SEED_RATE)
  return {
    sku, name_ku: name, name_en: extra.en || '', barcode: extra.barcode || '', category,
    base_unit_ku: extra.base || 'دانە', base_unit_en: extra.baseEn || 'Piece',
    sub_unit_ku: extra.sub || '', sub_unit_en: extra.subEn || '',
    ratio: extra.ratio || 1, stock_qty: stock, alert_min_stock: min,
    cost_price_usd: cost,
    price_rate: SEED_RATE,
    sell_price_iqd,
    sell_price2_iqd: extra.iqd2 != null ? extra.iqd2 : defaultTier2(sell_price_iqd, cost * SEED_RATE),
    quick_pick: extra.quick === 0 ? 0 : 1,
  }
}

// Purchase unit -> sale unit. The shop buys the left, the customer asks for the right.
const ROLL = (ratio) => ({ base: 'ڕۆل', baseEn: 'Roll', sub: 'مەتر', subEn: 'Meter', ratio })
const COIL = (ratio) => ({ base: 'تۆپ', baseEn: 'Coil', sub: 'مەتر', subEn: 'Meter', ratio })
const BUNDLE = (ratio) => ({ base: 'باڵ', baseEn: 'Bundle', sub: 'مەتر', subEn: 'Meter', ratio })
const LENGTH = (ratio) => ({ base: 'بۆری', baseEn: 'Length', sub: 'مەتر', subEn: 'Meter', ratio })

const SEED_PRODUCTS = [
  // ---------------------------------------------------------- ڕووناکی
  P('LED-12W', 'لامپی LED ١٢ واط', 'lighting', 0.9, 1.6, 320, 60, { en: 'LED Bulb 12W', barcode: '6221080120019' }),
  P('LED-18W', 'لامپی LED ١٨ واط', 'lighting', 1.3, 2.2, 260, 60, { en: 'LED Bulb 18W', barcode: '6221080180016' }),
  P('LED-24W', 'لامپی LED ٢٤ واط', 'lighting', 1.8, 3.0, 145, 40, { en: 'LED Bulb 24W' }),
  P('LED-PNL60', 'پانێلی LED ٦٠×٦٠', 'lighting', 6.0, 9.5, 48, 12, { en: 'LED Panel 60x60' }),
  P('LED-STRIP', 'ڕیشەی LED', 'lighting', 3.5, 6.0, 9.4, 3, { en: 'LED Strip', ...ROLL(5) }),
  P('LED-WALL', 'چرای دیوار', 'lighting', 4.0, 7.0, 36, 10, { en: 'Wall Lamp' }),
  P('LED-FLOOD50', 'پڕۆژێکتەری ٥٠ واط', 'lighting', 7.0, 11.0, 22, 6, { en: 'Floodlight 50W' }),
  P('LED-SOLAR', 'فانۆسی خۆری', 'lighting', 9.0, 15.0, 17, 5, { en: 'Solar Lamp' }),
  P('SKT-E27', 'سۆکێتی لامپ E27', 'lighting', 0.3, 0.6, 410, 80, { en: 'Lamp Holder E27' }),
  P('TUBE-40W', 'شەریتی فلۆرسنت ٤٠ واط', 'lighting', 1.6, 2.8, 74, 20, { en: 'Fluorescent Tube 40W' }),

  // ------------------------------------------------------------ کێبڵ
  // Single-core wire comes on a 60 m coil (تۆپ); multi-core cable on a 100 m roll.
  P('CBL-1C15', 'وایەری تاک ١.٥مم', 'cable', 21, 29, 14.5, 4, { en: 'Single Core Wire 1.5mm', ...COIL(60), quick: 0 }),
  P('CBL-1C25', 'وایەری تاک ٢.٥مم', 'cable', 33, 45, 11.8, 4, { en: 'Single Core Wire 2.5mm', ...COIL(60), quick: 0 }),
  P('CBL-1C40', 'وایەری تاک ٤مم', 'cable', 52, 70, 7.2, 3, { en: 'Single Core Wire 4mm', ...COIL(60), quick: 0 }),
  P('CBL-1C10', 'وایەری تاک ١٠مم', 'cable', 128, 168, 2.5, 2, { en: 'Single Core Wire 10mm', barcode: '6221031540036', ...COIL(60), quick: 0 }),
  P('CBL-2C15', 'کێبڵی مس ٢×١.٥', 'cable', 38, 52, 8.35, 2, { en: 'Copper Cable 2x1.5mm', barcode: '6221031540012', ...ROLL(100), quick: 0 }),
  P('CBL-2C25', 'کێبڵی مس ٢×٢.٥', 'cable', 62, 84, 6.1, 2, { en: 'Copper Cable 2x2.5mm', ...ROLL(100), quick: 0 }),
  P('CBL-3C25', 'کێبڵی مس ٣×٢.٥', 'cable', 96, 128, 4.2, 3, { en: 'Copper Cable 3x2.5mm', barcode: '6221031540029', ...ROLL(100), quick: 0 }),
  P('CBL-TV', 'کێبڵی ئانتێن', 'cable', 18, 28, 5.6, 2, { en: 'Coaxial Cable', ...ROLL(100), quick: 0 }),

  // ----------------------------------------------------------- کلیل
  P('MCB-32A', 'بڕەری ٣٢ ئەمپێر', 'switchgear', 2.8, 4.5, 96, 25, { en: 'MCB Breaker 32A', barcode: '6221062320014' }),
  P('MCB-63A', 'بڕەری ٦٣ ئەمپێر', 'switchgear', 6.5, 9.75, 18, 20, { en: 'MCB Breaker 63A', barcode: '6221062630011' }),
  P('ELCB-40A', 'فیوزی ژیان ٤٠ ئەمپێر', 'switchgear', 11, 17, 14, 5, { en: 'ELCB 40A' }),
  P('PNL-12W', 'تابلۆی ١٢ خانە', 'switchgear', 8.5, 13.5, 21, 6, { en: 'Distribution Board 12 way' }),
  P('SW-1G', 'کلیلی دیوار ١ گانگ', 'switchgear', 0.8, 1.4, 220, 60, { en: 'Wall Switch 1 Gang' }),
  P('SW-2G', 'کلیلی دیوار ٢ گانگ', 'switchgear', 1.1, 1.9, 180, 50, { en: 'Wall Switch 2 Gang' }),
  P('SOC-16A', 'پریزەی دیوار ١٦ ئەمپێر', 'switchgear', 1.2, 2.1, 195, 50, { en: 'Wall Socket 16A' }),
  P('JB-SQ', 'سندوقی گرێدان', 'switchgear', 0.25, 0.45, 340, 80, { en: 'Junction Box' }),
  P('WN-NUT', 'گرێی واير', 'switchgear', 6, 9, 14.4, 5, { en: 'Wire Nuts', base: 'کیسە', baseEn: 'Bag', sub: 'دانە', subEn: 'Piece', ratio: 100 }),

  // ------------------------------------------------------------ بۆری
  P('PPR-P25', 'بۆری PPR ٢٥مم', 'ppr', 46, 64, 12.75, 4, { en: 'PPR Pipe 25mm', barcode: '6221041250013', ...BUNDLE(40), quick: 0 }),
  P('PPR-P32', 'بۆری PPR ٣٢مم', 'ppr', 62, 86, 6.5, 4, { en: 'PPR Pipe 32mm', barcode: '6221041320016', ...BUNDLE(40), quick: 0 }),
  P('PPR-E25', 'کۆشەی PPR ٢٥مم', 'ppr', 0.35, 0.6, 480, 100, { en: 'PPR Elbow 25mm' }),
  P('PPR-T25', 'تێی PPR ٢٥مم', 'ppr', 0.45, 0.75, 310, 80, { en: 'PPR Tee 25mm' }),
  P('PPR-S25', 'سۆکێتی PPR ٢٥مم', 'ppr', 0.3, 0.5, 52, 80, { en: 'PPR Socket 25mm' }),
  P('PPR-VLV', 'ڤالڤی PPR ٢٥مم', 'ppr', 2.4, 4.0, 88, 20, { en: 'PPR Valve 25mm' }),
  P('BRS-NIP12', 'نیپڵی برۆنز ١/٢', 'ppr', 0.9, 1.5, 176, 50, { en: 'Brass Nipple 1/2"' }),
  P('TFL-TAPE', 'تەیپی تفلۆن', 'ppr', 0.15, 0.35, 240, 60, { en: 'Teflon Tape', barcode: '6221055000017' }),

  // ------------------------------------------------------- بۆری ئاوەڕۆ
  // Bought as a 6 m length, cut and sold by the metre.
  P('DRN-110', 'بۆری ئاوەڕۆ ١١٠مم', 'drain', 9.5, 13.5, 34, 8, { en: 'Drain Pipe 110mm', ...LENGTH(6), quick: 0 }),
  P('DRN-075', 'بۆری ئاوەڕۆ ٧٥مم', 'drain', 6.2, 9.0, 41, 8, { en: 'Drain Pipe 75mm', ...LENGTH(6), quick: 0 }),
  P('DRN-050', 'بۆری ئاوەڕۆ ٥٠مم', 'drain', 3.8, 5.6, 56, 10, { en: 'Drain Pipe 50mm', ...LENGTH(6), quick: 0 }),
  P('DRN-E110', 'کۆشەی ئاوەڕۆ ١١٠مم', 'drain', 1.5, 2.6, 92, 25, { en: 'Drain Elbow 110mm' }),
  P('DRN-T110', 'تێی ئاوەڕۆ ١١٠مم', 'drain', 2.1, 3.5, 64, 20, { en: 'Drain Tee 110mm' }),
  P('DRN-GLUE', 'دەرزی بۆری', 'drain', 2.4, 4.2, 48, 12, { en: 'Pipe Glue' }),

  // ---------------------------------------------------------- حەمام
  P('SAN-SHWR', 'دووشی حەمام', 'sanitary', 6, 10, 42, 10, { en: 'Shower Head' }),
  P('SAN-TAP1', 'حەنەفی باڵکۆن', 'sanitary', 3.5, 6, 66, 15, { en: 'Garden Tap' }),
  P('SAN-TAP2', 'حەنەفی مەتبەخ', 'sanitary', 8, 13, 28, 8, { en: 'Kitchen Mixer' }),
  P('SAN-SIPH', 'سیفۆنی دەستشۆر', 'sanitary', 2, 3.5, 74, 20, { en: 'Basin Siphon' }),
  P('SAN-SHTF', 'شەتافە', 'sanitary', 4, 7, 51, 12, { en: 'Bidet Sprayer' }),
  P('SAN-FLEX', 'لوولەی نەرم ٤٠سم', 'sanitary', 1.1, 2, 130, 30, { en: 'Flexible Hose 40cm' }),

  // ---------------------------------------------------------- پەمپ
  P('PMP-05', 'پەمپی ئاو ٠.٥ حصان', 'pump', 38, 55, 9, 3, { en: 'Water Pump 0.5HP' }),
  P('PMP-10', 'پەمپی ئاو ١ حصان', 'pump', 55, 78, 6, 2, { en: 'Water Pump 1HP' }),
  P('TNK-1000', 'تانکی ئاو ١٠٠٠ لیتر', 'pump', 85, 120, 4, 2, { en: 'Water Tank 1000L' }),
  P('PMP-FLT', 'فلۆتەری تانک', 'pump', 2.5, 4.5, 58, 15, { en: 'Tank Float Valve' }),

  // --------------------------------------------------------- ئامێر
  P('TL-PLIER', 'قەیتانی ٨ ئینچ', 'tools', 4.2, 7, 26, 8, { en: 'Combination Pliers 8"', barcode: '6221070000019' }),
  P('TL-PIPEW', 'ئاژاری بۆری ١٤', 'tools', 9.5, 15, 11, 4, { en: 'Pipe Wrench 14"' }),
  P('TL-TESTER', 'قەڵەمی تاقیکردنەوە', 'tools', 1.1, 2.25, 64, 15, { en: 'Voltage Tester' }),
  P('TL-TAPE5', 'مەتری ٥ مەتر', 'tools', 1.8, 3.2, 38, 10, { en: 'Tape Measure 5m' }),
  P('TL-SCRW', 'سێتی سکریو درایڤەر', 'tools', 3.4, 5.8, 24, 8, { en: 'Screwdriver Set' }),
  P('TL-CUTTER', 'مەقەسی واير', 'tools', 2.6, 4.5, 31, 10, { en: 'Wire Cutter' }),
]

const SEED_CUSTOMERS = [
  { name: 'وەستا کاروان', phone: '0750 111 2233', project_tag: 'هەولێر · گوندی ئیتالی ٢', credit_limit_iqd: 3000000, current_debt_iqd: 517000, price_tier: 2, created_at: Date.now() },
  { name: 'وەستا هێمن', phone: '0770 445 8899', project_tag: 'سۆران · بازاڕ بلۆکی C', credit_limit_iqd: 1800000, current_debt_iqd: 0, price_tier: 1, created_at: Date.now() },
  { name: 'وەستا ئارام', phone: '0751 902 4411', project_tag: 'شەقڵاوە · ڤێلا ٧', credit_limit_iqd: 1200000, current_debt_iqd: 935000, price_tier: 1, created_at: Date.now() },
]

/**
 * A company is billed in one currency and its balance is kept in that currency:
 * importers invoice in dollars, local suppliers in dinars.
 */
const SEED_SUPPLIERS = [
  { name: 'کۆمپانیای ڕۆژهەڵات', phone: '0750 555 1100', company: 'هەولێر · بازاڕی کارەبا', note: 'کێبڵ و کلیل', currency: 'USD', balance: 1850, created_at: Date.now() },
  { name: 'کۆمپانیای ئاسۆ', phone: '0770 222 8844', company: 'سلێمانی', note: 'بۆری و ئاوەڕۆ', currency: 'USD', balance: 0, created_at: Date.now() },
  { name: 'کۆمپانیای نوور', phone: '0751 700 6633', company: 'هەولێر', note: 'لامپ و ڕووناکی', currency: 'USD', balance: 640, created_at: Date.now() },
  { name: 'کۆمپانیای بەرزان', phone: '0750 330 9977', company: 'هەولێر · بازاڕی ئاو', note: 'بە دینار کار دەکات', currency: 'IQD', balance: 2450000, created_at: Date.now() },
]

const SEED_OWNERS = [
  { name: 'خاوەنی یەکەم', phone: '', share_pct: 60, note: '', active: 1, created_at: Date.now() },
  { name: 'خاوەنی دووەم', phone: '', share_pct: 40, note: '', active: 1, created_at: Date.now() },
]

const SEED_USERS = [
  { username: 'admin', name: 'خاوەن دوکان', role: 'admin', pin: '1234', active: 1 },
  { username: 'kasa1', name: 'فرۆشیاری یەکەم', role: 'cashier', pin: '1111', active: 1 },
]

export const SEED_VERSION = 5

/** Idempotent first-run seed + guarantees an open shift exists. */
export async function initDB() {
  if ((await db.categories.count()) === 0) await db.categories.bulkPut(SEED_CATEGORIES)

  const seeded = Number(await getSetting(SETTINGS_KEYS.SEED_VERSION)) || 0
  if (seeded < SEED_VERSION) {
    // Top up any catalogue line the shop does not have yet, without touching
    // prices or stock the shopkeeper has already corrected by hand.
    const existing = new Set((await db.products.toArray()).map((p) => p.sku))
    const missing = SEED_PRODUCTS.filter((p) => !existing.has(p.sku))
    if (missing.length) await db.products.bulkAdd(missing)
    await setSetting(SETTINGS_KEYS.SEED_VERSION, SEED_VERSION)
  }

  if ((await db.users.count()) === 0) {
    // Someone has to be able to log in on day one; the PIN is meant to be changed.
    for (const u of SEED_USERS) {
      const { pin, ...rest } = u
      await db.users.add({ ...rest, pin_hash: await hashPin(pin), created_at: Date.now() })
    }
  }

  if ((await db.customers.count()) === 0) {
    const ids = await db.customers.bulkAdd(SEED_CUSTOMERS, { allKeys: true })
    const now = Date.now()
    for (let i = 0; i < ids.length; i++) {
      const c = SEED_CUSTOMERS[i]
      if (c.current_debt_iqd > 0) {
        // Opening balances must be visible in the statement, not appear from nowhere.
        await db.debt_ledger.add({
          customer_id: ids[i], datetime: now, type: 'opening', ref_id: null,
          amount_iqd: c.current_debt_iqd, balance_after_iqd: c.current_debt_iqd,
          rate_at_tx: SEED_RATE, note: 'باڵانسی کراوە',
        })
      }
    }
  }

  if ((await db.suppliers.count()) === 0) {
    const ids = await db.suppliers.bulkAdd(SEED_SUPPLIERS, { allKeys: true })
    const now = Date.now()
    for (let i = 0; i < ids.length; i++) {
      const sp = SEED_SUPPLIERS[i]
      if (sp.balance > 0) {
        await db.supplier_ledger.add({
          supplier_id: ids[i], datetime: now, type: 'opening', ref_id: null,
          currency: sp.currency, amount: sp.balance, balance_after: sp.balance,
          rate_at_tx: SEED_RATE, note: 'باڵانسی کراوە',
        })
      }
    }
  }

  if ((await db.owners.count()) === 0) await db.owners.bulkAdd(SEED_OWNERS)

  for (const [key, value] of Object.entries(DEFAULTS)) {
    if (key === SETTINGS_KEYS.ACTIVE_SHIFT) continue
    if (!(await db.settings.get(key))) await db.settings.put({ key, value })
  }
  await ensureOpenShift()
}

/** There is always exactly one open shift; the drawer is meaningless without it. */
export async function ensureOpenShift() {
  const open = await db.shifts.where('status').equals('open').first()
  if (open) {
    await setSetting(SETTINGS_KEYS.ACTIVE_SHIFT, open.id)
    return open
  }
  const last = await db.shifts.orderBy('id').last()
  const id = await db.shifts.add({
    opened_at: Date.now(),
    closed_at: null,
    status: 'open',
    opening_float_usd: last ? last.carry_float_usd || 0 : 0,
    opening_float_iqd: last ? last.carry_float_iqd || 0 : 0,
    cashier: '',
  })
  await setSetting(SETTINGS_KEYS.ACTIVE_SHIFT, id)
  return db.shifts.get(id)
}
