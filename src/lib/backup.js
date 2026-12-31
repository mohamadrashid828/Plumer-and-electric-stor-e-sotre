import { db } from '../db/db'

/**
 * Every table, deliberately listed: a backup that silently omits one is worse
 * than no backup. Keep this in step with the Dexie schema.
 */
const TABLE_NAMES = ['settings', 'products', 'categories', 'customers', 'invoices',
  'debt_ledger', 'returns', 'payments', 'expenses', 'shifts', 'stock_moves', 'users',
  'suppliers', 'purchase_bills', 'supplier_payments', 'supplier_ledger',
  'owners', 'owner_draws']

/** Dump the whole IndexedDB to a timestamped .json for the USB stick. */
export async function exportBackup() {
  const payload = { format: 'LocalStoreDB', version: 1, exported_at: new Date().toISOString(), tables: {} }
  for (const name of TABLE_NAMES) payload.tables[name] = await db.table(name).toArray()

  const stamp = payload.exported_at.replace(/[:.]/g, '-').slice(0, 19)
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `localstore-backup-${stamp}.json`
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  const rows = Object.values(payload.tables).reduce((s, t) => s + t.length, 0)
  return { file: a.download, rows }
}

/** Restore replaces the database wholesale — the caller must confirm first. */
export async function importBackup(file) {
  const text = await file.text()
  const payload = JSON.parse(text)
  if (payload.format !== 'LocalStoreDB') throw new Error('BAD_FORMAT')

  await db.transaction('rw', TABLE_NAMES.map((n) => db.table(n)), async () => {
    for (const name of TABLE_NAMES) {
      await db.table(name).clear()
      const rows = payload.tables[name] || []
      if (rows.length) await db.table(name).bulkPut(rows)
    }
  })
  const rows = Object.values(payload.tables).reduce((s, t) => s + t.length, 0)
  return { rows, exported_at: payload.exported_at }
}
