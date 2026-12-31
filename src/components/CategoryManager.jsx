import { useState } from 'react'
import { Check, Pencil, Plus, Tags, Trash2 } from 'lucide-react'
import { db } from '../db/db'
import { useApp } from '../state/AppContext'
import { COLOR_KEYS, ICON_KEYS, getColor, getIcon } from '../lib/catalog'
import { t } from '../lib/i18n'
import { Confirm, Field, Modal } from './ui'

const BLANK = { name: '', icon: 'Package', color: 'sky' }

/** The shopkeeper owns the category list — adding "lamps" must not need a developer. */
export default function CategoryManager({ open, onClose }) {
  const { categories, notify } = useApp()
  const [edit, setEdit] = useState(null)
  const [confirmDel, setConfirmDel] = useState(null)

  const save = async () => {
    const name = edit.name.trim()
    if (!name) { notify(t('required'), 'error'); return }
    if (edit.id) {
      await db.categories.update(edit.id, { name, icon: edit.icon, color: edit.color })
    } else {
      // A stable, collision-proof id; the display name stays free to change later.
      const id = `c${Date.now().toString(36)}`
      const sort = (categories.reduce((m, c) => Math.max(m, c.sort || 0), 0)) + 1
      await db.categories.put({ id, name, icon: edit.icon, color: edit.color, sort })
    }
    setEdit(null)
    notify(t('done'), 'ok')
  }

  const remove = async (cat) => {
    // Products outlive their category: they fall back to "misc" rather than vanish.
    await db.transaction('rw', db.categories, db.products, async () => {
      const orphans = await db.products.where('category').equals(cat.id).toArray()
      for (const p of orphans) await db.products.update(p.id, { category: 'misc' })
      await db.categories.delete(cat.id)
    })
    setConfirmDel(null)
    notify(t('done'), 'ok')
  }

  return (
    <>
      <Modal open={open} onClose={onClose} title={t('categories')} icon={Tags} width="max-w-3xl">
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          {categories.map((c) => {
            const Icon = getIcon(c.icon)
            const col = getColor(c.color)
            return (
              <div key={c.id} className={`flex items-center gap-2.5 rounded-xl border-2 p-2.5 ${col.soft}`}>
                <div className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl ${col.solid}`}>
                  <Icon size={22} />
                </div>
                <span className="min-w-0 flex-1 truncate text-sm font-bold text-slate-100">{c.name}</span>
                <button onClick={() => setEdit({ ...c })} className="btn-icon h-9 w-9"><Pencil size={17} /></button>
                <button onClick={() => setConfirmDel(c)}
                  className="btn-icon h-9 w-9 hover:text-debt"><Trash2 size={17} /></button>
              </div>
            )
          })}
          <button onClick={() => setEdit({ ...BLANK })}
            className="tap h-[68px] flex-col gap-1 border-dashed border-accent/50 text-accent">
            <Plus size={24} />
            <span className="text-xs font-bold">{t('newCategory')}</span>
          </button>
        </div>
      </Modal>

      <Modal open={Boolean(edit)} onClose={() => setEdit(null)}
        title={edit?.id ? t('categories') : t('newCategory')} icon={Tags} width="max-w-2xl">
        {edit && (
          <div className="space-y-5">
            <div className="flex items-center gap-4">
              <div className={`grid h-16 w-16 shrink-0 place-items-center rounded-2xl ${getColor(edit.color).solid}`}>
                {(() => { const I = getIcon(edit.icon); return <I size={30} /> })()}
              </div>
              <div className="flex-1">
                <Field label={t('categoryName')}>
                  <input data-autofocus className="input-lg w-full" value={edit.name}
                    onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
                </Field>
              </div>
            </div>

            <Field label={t('pickColor')}>
              <div className="flex flex-wrap gap-2">
                {COLOR_KEYS.map((k) => (
                  <button key={k} onClick={() => setEdit({ ...edit, color: k })}
                    className={`h-11 w-11 rounded-xl transition-all active:scale-90 ${getColor(k).solid} ${
                      edit.color === k ? 'ring-4 ring-white/70' : 'opacity-70 hover:opacity-100'}`}>
                    {edit.color === k && <Check size={20} className="mx-auto" />}
                  </button>
                ))}
              </div>
            </Field>

            <Field label={t('pickIcon')}>
              <div className="grid max-h-56 grid-cols-8 gap-2 overflow-y-auto rounded-xl border-2 border-grid bg-canvas/60 p-2">
                {ICON_KEYS.map((k) => {
                  const I = getIcon(k)
                  const on = edit.icon === k
                  return (
                    <button key={k} onClick={() => setEdit({ ...edit, icon: k })}
                      className={`tap h-12 ${on ? `${getColor(edit.color).solid} border-transparent` : 'text-slate-300'}`}>
                      <I size={21} />
                    </button>
                  )
                })}
              </div>
            </Field>

            <div className="flex justify-end gap-2">
              <button className="btn-ghost h-12 px-6" onClick={() => setEdit(null)}>{t('cancel')}</button>
              <button className="btn-amber h-12 px-6" onClick={save}><Check size={20} /> {t('save')}</button>
            </div>
          </div>
        )}
      </Modal>

      <Confirm open={Boolean(confirmDel)} title={confirmDel?.name || ''} body={t('deleteCategoryAsk')}
        onNo={() => setConfirmDel(null)} onYes={() => remove(confirmDel)} />
    </>
  )
}
