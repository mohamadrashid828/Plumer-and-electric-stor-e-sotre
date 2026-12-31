import { createContext, useContext, useEffect, useState, useCallback } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, initDB, getSetting, setSetting, SETTINGS_KEYS, DEFAULTS } from '../db/db'
import { t } from '../lib/i18n'
import { can as roleCan } from '../lib/auth'
import { shiftTotals } from '../lib/service'

const Ctx = createContext(null)
export const useApp = () => useContext(Ctx)

export function AppProvider({ children }) {
  const [ready, setReady] = useState(false)
  const [rate, setRateState] = useState(DEFAULTS[SETTINGS_KEYS.RATE])
  const [toast, setToast] = useState(null)
  const [printJob, setPrintJob] = useState(null)   // { kind, data }
  const [dbEpoch, setDbEpoch] = useState(0)        // bumped after a restore
  const [user, setUser] = useState(null)           // null = nobody logged in
  const [density, setDensityState] = useState('pos')

  useEffect(() => {
    (async () => {
      await initDB()
      setRateState(Number(await getSetting(SETTINGS_KEYS.RATE)))
      setDensityState(await getSetting(SETTINGS_KEYS.DENSITY))
      setReady(true)
    })()
  }, [dbEpoch])

  /** Rate changes must re-price open carts, tiles and ledgers instantly. */
  const setRate = useCallback(async (r) => {
    const v = Number(r)
    if (!(v > 0)) return
    setRateState(v)
    await setSetting(SETTINGS_KEYS.RATE, v)
  }, [])

  /**
   * Counter vs desk. Tailwind sizes in rem, so one root font-size is enough to
   * take the whole interface from touch-sized to PC-sized; the few places that
   * change shape as well read `dense` directly.
   */
  useEffect(() => {
    document.documentElement.dataset.density = density
  }, [density])

  const setDensity = useCallback(async (d) => {
    setDensityState(d)
    await setSetting(SETTINGS_KEYS.DENSITY, d)
  }, [])

  /** Sessions are per launch: closing the app logs the counter out. */
  const login = useCallback((u) => setUser(u), [])
  const logout = useCallback(() => setUser(null), [])
  const can = useCallback((perm) => roleCan(user, perm), [user])

  const notify = useCallback((message, tone = 'ok') => {
    setToast({ message, tone, id: Date.now() })
    setTimeout(() => setToast((prev) => (prev && prev.message === message ? null : prev)), 3200)
  }, [])

  // Categories are user data now, so every screen reads the same live list.
  const categories = useLiveQuery(
    () => db.categories.orderBy('sort').toArray(),
    [ready, dbEpoch], [],
  )

  const activeShift = useLiveQuery(
    () => db.shifts.where('status').equals('open').first(),
    [ready, dbEpoch], null,
  )

  // shiftTotals touches invoices/payments/expenses/returns, so Dexie re-runs
  // this whenever any of them change — the drawer badge is always live.
  const drawer = useLiveQuery(
    () => (activeShift ? shiftTotals(activeShift.id) : null),
    [activeShift?.id, dbEpoch], null,
  )

  const value = {
    ready, t,
    user, login, logout, can,
    density, setDensity, dense: density === 'pc',
    rate, setRate,
    toast, notify,
    activeShift, drawer, categories: categories || [],
    printJob, setPrintJob,
    reloadDB: () => setDbEpoch((n) => n + 1),
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
