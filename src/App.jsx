import { useEffect, useState } from 'react'
import { useApp } from './state/AppContext'
import { getSetting, SETTINGS_KEYS } from './db/db'
import Header from './components/Header'
import POS from './pages/POS'
import Inventory from './pages/Inventory'
import Ledger from './pages/Ledger'
import Returns from './pages/Returns'
import Shift from './pages/Shift'
import Purchases from './pages/Purchases'
import Reports from './pages/Reports'
import Users from './pages/Users'
import Login from './pages/Login'
import Receipt80 from './print/Receipt80'
import StatementA4 from './print/StatementA4'
import ZReport from './print/ZReport'
import BuyListA4 from './print/BuyListA4'
import SupplierStatementA4 from './print/SupplierStatementA4'
import ReportA4 from './print/ReportA4'
import { Toast } from './components/ui'

import { TAB_PERM } from './lib/auth'

const PAGES = {
  pos: POS, inventory: Inventory, ledger: Ledger, returns: Returns,
  purchases: Purchases, reports: Reports, shift: Shift, users: Users,
}

export default function App() {
  const { ready, toast, printJob, setPrintJob, user, can } = useApp()
  const [tab, setTab] = useState('pos')
  const [store, setStore] = useState({ name: '', phone: '' })

  useEffect(() => {
    (async () => setStore({
      name: await getSetting(SETTINGS_KEYS.STORE_NAME),
      phone: await getSetting(SETTINGS_KEYS.STORE_PHONE),
    }))()
  }, [ready])

  /**
   * Print pipeline: the document is mounted into the print-only layer, and the
   * job is fired only after the browser has painted it — otherwise the first
   * F1 of the day prints a blank roll.
   */
  useEffect(() => {
    if (!printJob) return
    const done = () => setPrintJob(null)
    window.addEventListener('afterprint', done, { once: true })
    const id = requestAnimationFrame(() => requestAnimationFrame(() => window.print()))
    return () => { cancelAnimationFrame(id); window.removeEventListener('afterprint', done) }
  }, [printJob, setPrintJob])

  if (!ready) {
    return (
      <div className="grid h-screen place-items-center text-slate-500">
        <div className="animate-pulse text-sm">LocalStoreDB…</div>
      </div>
    )
  }

  if (!user) return <><Login /><Toast toast={toast} /></>

  // A tab the current role cannot reach must not render, even if state is stale.
  const allowed = Object.keys(PAGES).filter((id) => can(TAB_PERM[id]))
  const active = allowed.includes(tab) ? tab : allowed[0]
  const Page = PAGES[active]

  return (
    <>
      <Header tab={active} setTab={setTab} tabs={allowed} />
      <main>{Page ? <Page /> : null}</main>
      <Toast toast={toast} />

      <div className="print-only">
        {printJob?.kind === 'receipt' && <Receipt80 doc={printJob.data} store={store} />}
        {printJob?.kind === 'statement' && <StatementA4 doc={printJob.data} store={store} />}
        {printJob?.kind === 'zreport' && <ZReport doc={printJob.data} store={store} />}
        {printJob?.kind === 'buylist' && <BuyListA4 doc={printJob.data} store={store} />}
        {printJob?.kind === 'supplier' && <SupplierStatementA4 doc={printJob.data} store={store} />}
        {printJob?.kind === 'report' && <ReportA4 doc={printJob.data} store={store} />}
      </div>
    </>
  )
}
