import { t } from './i18n'

/** Day boundaries in the shop's own timezone, not UTC. */
export const startOfDay = (d) => {
  const x = new Date(d)
  x.setHours(0, 0, 0, 0)
  return x.getTime()
}
export const endOfDay = (d) => {
  const x = new Date(d)
  x.setHours(23, 59, 59, 999)
  return x.getTime()
}

const DAY = 86400000

export const PRESETS = ['today', 'yesterday', 'thisWeek', 'thisMonth', 'lastMonth', 'custom']

/** The week is taken to start on Saturday, as it does in Kurdistan. */
function startOfWeek(now) {
  const d = new Date(now)
  const back = (d.getDay() + 1) % 7      // Sat = 0 back
  return startOfDay(d.getTime() - back * DAY)
}

export function rangeFor(preset, now = Date.now(), from = null, to = null) {
  const d = new Date(now)
  switch (preset) {
    case 'today':
      return { from: startOfDay(now), to: endOfDay(now) }
    case 'yesterday':
      return { from: startOfDay(now - DAY), to: endOfDay(now - DAY) }
    case 'thisWeek':
      return { from: startOfWeek(now), to: endOfDay(now) }
    case 'thisMonth':
      return { from: startOfDay(new Date(d.getFullYear(), d.getMonth(), 1)), to: endOfDay(now) }
    case 'lastMonth': {
      const first = new Date(d.getFullYear(), d.getMonth() - 1, 1)
      const last = new Date(d.getFullYear(), d.getMonth(), 0)
      return { from: startOfDay(first), to: endOfDay(last) }
    }
    default:
      return {
        from: from ? startOfDay(from) : startOfDay(now),
        to: to ? endOfDay(to) : endOfDay(now),
      }
  }
}

export const presetLabel = (key) => t(key)

/** yyyy-mm-dd, the value an <input type="date"> wants. */
export const toInputDate = (ts) => {
  const d = new Date(ts)
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
