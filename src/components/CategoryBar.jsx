import { LayoutGrid } from 'lucide-react'
import { getColor, getIcon } from '../lib/catalog'
import { t } from '../lib/i18n'

/** Icon-first category rail. The picture carries the meaning; the word confirms it. */
export default function CategoryBar({ categories, value, onChange, counts = {}, size = 'md' }) {
  const h = `cat-chip ${size === 'lg' ? 'h-[72px] w-[86px]' : 'h-[62px] w-[78px]'}`
  const chip = (key, label, Icon, color, active, count) => {
    const c = getColor(color)
    return (
      <button key={key} onClick={() => onChange(key)}
        className={`tap ${h} shrink-0 flex-col gap-1 px-1 ${
          active ? `${c.solid} border-transparent shadow-lg` : `${c.soft} ${c.ring}`}`}>
        <Icon size={size === 'lg' ? 24 : 21} />
        <span className="line-clamp-1 text-[11px] font-bold leading-none">{label}</span>
        {count != null && (
          <span className={`num text-[10px] leading-none ${active ? 'opacity-70' : 'opacity-50'}`}>{count}</span>
        )}
      </button>
    )
  }

  return (
    <div className="flex gap-2 overflow-x-auto pb-1">
      {chip('all', t('all'), LayoutGrid, 'slate', value === 'all', counts.all)}
      {categories.map((c) =>
        chip(c.id, c.name, getIcon(c.icon), c.color, value === c.id, counts[c.id]))}
    </div>
  )
}
