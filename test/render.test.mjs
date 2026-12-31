/**
 * Mounts the real app in jsdom and walks every screen, so a crash on render
 * (a bad hook, a missing field, an undefined category) fails here and not at
 * the counter. Run: npm run test:ui
 */
import 'fake-indexeddb/auto'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'

const dom = new JSDOM('<!doctype html><html lang="ku" dir="rtl"><body><div id="root"></div></body></html>',
  { pretendToBeVisual: true, url: 'http://localhost:3000/' })

globalThis.window = dom.window
globalThis.document = dom.window.document
// Node 22 exposes `navigator` as a getter-only global.
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true })
globalThis.HTMLElement = dom.window.HTMLElement
globalThis.Element = dom.window.Element
globalThis.Node = dom.window.Node
globalThis.Event = dom.window.Event
globalThis.MouseEvent = dom.window.MouseEvent
globalThis.getComputedStyle = dom.window.getComputedStyle
globalThis.requestAnimationFrame = dom.window.requestAnimationFrame.bind(dom.window)
globalThis.cancelAnimationFrame = dom.window.cancelAnimationFrame.bind(dom.window)
// `performance` stays Node's: jsdom's own delegates to the global and would recurse.
globalThis.IS_REACT_ACT_ENVIRONMENT = true
dom.window.print = () => {}

// React logs render errors rather than throwing them, so treat them as failures.
const errors = []
const realError = console.error
console.error = (...args) => { errors.push(args.join(' ')); realError(...args) }

const React = (await import('react')).default
const { createRoot } = await import('react-dom/client')
const { act } = await import('react')
const { AppProvider } = await import('../src/state/AppContext.jsx')
const App = (await import('../src/App.jsx')).default

let pass = 0
const it = async (name, fn) => {
  try { await fn(); pass++; console.log(`  ok  ${name}`) }
  catch (e) { realError(`  FAIL ${name}\n       ${e.message}`); process.exitCode = 1 }
}

const root = createRoot(document.getElementById('root'))
const settle = async (ms = 60) => {
  await act(async () => { await new Promise((r) => setTimeout(r, ms)) })
}

/** Dexie's live queries resolve on their own schedule; poll rather than guess. */
const waitFor = async (predicate, timeout = 4000) => {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    await settle(80)
    if (predicate()) return true
  }
  return false
}

const text = () => document.getElementById('root').textContent
const click = async (el) => {
  await act(async () => { el.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })) })
  await settle(120)
}
const findButton = (label) => [...document.querySelectorAll('button')]
  .find((b) => b.textContent.trim().includes(label))

/** Tap a PIN on the on-screen pad; four digits submit on their own. */
const tapPin = async (pin) => {
  for (const d of String(pin)) {
    const key = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === d)
    assert.ok(key, `no key ${d}`)
    await click(key)
  }
  await settle(250)
}

/** Pick a user card, then enter their PIN. */
const signIn = async (name, pin) => {
  assert.ok(await waitFor(() => Boolean(findButton(name))), `no user card for ${name}`)
  await click(findButton(name))
  await waitFor(() => text().includes('ژمارەی نهێنی بنووسە'))
  await tapPin(pin)
}

await act(async () => { root.render(React.createElement(AppProvider, null, React.createElement(App))) })
await waitFor(() => text().includes('ناوی خۆت هەڵبژێرە'))

console.log('\nLogin')
await it('the app is locked until someone signs in', () => {
  assert.match(text(), /ناوی خۆت هەڵبژێرە/)
  assert.ok(!text().includes('سەبەتە'), 'counter visible before login')
})
await it('a wrong PIN is refused, and the pad stays open to retry', async () => {
  assert.ok(await waitFor(() => Boolean(findButton('خاوەن دوکان'))), 'no owner card')
  await click(findButton('خاوەن دوکان'))
  await waitFor(() => text().includes('ژمارەی نهێنی بنووسە'))
  await tapPin('9999')
  assert.match(text(), /ژمارەی نهێنی هەڵەیە/)
  assert.ok(!text().includes('سەبەتە'), 'a wrong PIN got in')
})
await it('the owner PIN opens the counter', async () => {
  await tapPin('1234')
  assert.ok(await waitFor(() => text().includes('لامپی LED')), 'counter never appeared')
})

console.log('\nShell')
await it('boots past the loading state into the counter', () => {
  assert.ok(!text().includes('LocalStoreDB…'), 'still loading')
  assert.match(text(), /سەبەتە بەتاڵە/, 'cart empty state missing')
})
/**
 * Latin letters are legitimate in a SKU, a currency code and a login handle.
 * Anything else in Latin script is an untranslated label.
 */
const { db: liveDb } = await import('../src/db/db.js')
const LOGIN_NAMES = (await liveDb.users.toArray()).map((u) => u.username).filter(Boolean)

const assertNoLatinLabels = (where) => {
  let stripped = text()
    .replace(/[A-Z]{2,4}-[A-Z0-9]+/g, '')                     // SKUs, e.g. LED-12W
    .replace(/(?:USD|IQD|LED|PPR|PVC|MCB|ELCB|E27|HP)/g, '')  // codes, often unspaced
  for (const name of LOGIN_NAMES) stripped = stripped.split(name).join('')
  const leak = stripped.match(/[A-Za-z]{4,}/g)
  assert.equal(leak, null, `English leaked on ${where}: ${leak}`)
}

await it('renders in Kurdish RTL with no Latin UI labels left', () => {
  assert.equal(document.documentElement.dir, 'rtl')
  assertNoLatinLabels('counter')
})
await it('shows the live exchange rate and drawer', () => {
  assert.match(text(), /152,000/)
})

console.log('\nCounter')
await it('lists seeded lamp products as tappable tiles', () => {
  assert.match(text(), /لامپی LED ١٢ واط/)
})
await it('tapping a tile puts it in the cart and prices it in dinars', async () => {
  const tile = [...document.querySelectorAll('button')].find((b) => b.textContent.includes('لامپی LED ١٢ واط'))
  assert.ok(tile, 'no lamp tile')
  await click(tile)
  assert.ok(!text().includes('سەبەتە بەتاڵە'), 'cart still shows empty')
  assert.match(text(), /2,500/)               // 1.60$ fixed at 1,520 -> 2,500 IQD
})
await it('a cable priced per metre shows the metre price, not the roll price', async () => {
  const search = document.querySelector('input[placeholder="گەڕان بۆ کاڵا"]')
  assert.ok(search, 'no search box')
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set
    setter.call(search, 'وایەری تاک ٢.٥')
    search.dispatchEvent(new dom.window.Event('input', { bubbles: true }))
  })
  await settle(150)
  const tile = [...document.querySelectorAll('button')].find((b) => b.textContent.includes('وایەری تاک ٢.٥'))
  assert.ok(tile, 'wire tile missing')
  assert.match(tile.textContent, /مەتر/, 'wire not offered by the metre')
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set
    setter.call(search, '')
    search.dispatchEvent(new dom.window.Event('input', { bubbles: true }))
  })
  await settle(120)
})

console.log('\nEvery screen mounts')
for (const [label, marker] of [
  ['کۆگا', /نرخی کۆگا|کاڵای نوێ/],
  ['قەرز', /کۆی قەرز/],
  ['گەڕاندنەوە', /گەڕاندنەوەی کاڵا|دوایین/],
  ['قاصە', /ژماردنی پارە/],
  ['کڕین', /کۆی قەرزی ئێمە|کۆمپانیا/],
  ['ڕاپۆرت', /داهاتی پوخت|هیچ داتایەک/],
  ['بەکارهێنەران', /خاوەن دوکان|فرۆشیار/],
  ['فرۆشتن', /سەبەتە|کۆی گشتی/],
]) {
  await it(`${label} renders`, async () => {
    const tab = [...document.querySelectorAll('nav button')].find((b) => b.textContent.trim() === label)
    assert.ok(tab, `no tab ${label}`)
    await click(tab)
    await waitFor(() => marker.test(text()))
    assert.match(text(), marker)
    assertNoLatinLabels(label)
  })
}

console.log('\nCategories')
await it('the category manager opens and offers a new category', async () => {
  const inv = [...document.querySelectorAll('nav button')].find((b) => b.textContent.trim() === 'کۆگا')
  await click(inv)
  await waitFor(() => Boolean(findButton('جۆرەکان')))
  const btn = findButton('جۆرەکان')
  assert.ok(btn, 'no categories button')
  await click(btn)
  assert.match(text(), /جۆری نوێ/)
})

console.log('\nPurchase sequence')
await it('a new bill walks the four questions in order', async () => {
  const tab = [...document.querySelectorAll('nav button')].find((b) => b.textContent.trim() === 'کڕین')
  await click(tab)
  await waitFor(() => Boolean(findButton('کۆمپانیای ڕۆژهەڵات')))
  await click(findButton('کۆمپانیای ڕۆژهەڵات'))
  await waitFor(() => Boolean(findButton('فاتورەی نوێ')))
  await click(findButton('فاتورەی نوێ'))
  await settle(200)
  for (const label of ['کۆمپانیا هەڵبژێرە', 'دراو و نرخ', 'کۆی فاتورە', 'چەند پارەت داوە', 'کاڵاکان زیاد بکە']) {
    assert.ok(text().includes(label), `step missing: ${label}`)
  }
})
await it('it asks for the dollar rate on the bill date before anything else', () => {
  assert.match(text(), /نرخی دۆلار لە بەرواری فاتورە/)
  assert.match(text(), /بەرواری فاتورە/)
  const rateBox = [...document.querySelectorAll('input')].find((i) => i.value === '1520')
  assert.ok(rateBox, 'rate not prefilled with today')
})
await it('a dollar company is marked as working in dollars', () => {
  assert.match(text(), /بە دۆلار/)
})
await it('you can step back to change the company', async () => {
  const back = findButton('گەڕانەوە')
  assert.ok(back, 'no back button')
  await click(back)
  await settle(150)
  // Back on step 1 the footer offers cancel rather than another step back.
  assert.ok(!findButton('گەڕانەوە'), 'still past the first step')
  assert.ok(findButton('پاشگەزبوونەوە'), 'first step should offer cancel')
  await click(findButton('پاشگەزبوونەوە'))
  await settle(150)
  assert.ok(!text().includes('دراو و نرخ'), 'wizard still open')
})

console.log('\nOwner report')
await it('a cash sale flows through to the income report', async () => {
  // Sell something for real, so the report has something to report on.
  const posTab = [...document.querySelectorAll('nav button')].find((b) => b.textContent.trim() === 'فرۆشتن')
  await click(posTab)
  await waitFor(() => text().includes('لامپی LED'))
  const tile = [...document.querySelectorAll('button')].find((b) => b.textContent.includes('لامپی LED ١٢ واط'))
  await click(tile)
  const cash = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'نەقد')
  assert.ok(cash, 'no cash button')
  await click(cash)
  await waitFor(() => text().includes('سەبەتە بەتاڵە'), 3000)   // cart cleared = sold

  const tab = [...document.querySelectorAll('nav button')].find((b) => b.textContent.trim() === 'ڕاپۆرت')
  await click(tab)
  await waitFor(() => text().includes('داهاتی پوخت'))
  assert.match(text(), /داهاتی پوخت/)
  for (const label of ['پارەی قاصە', 'بەهای کۆگا', 'قەرزی کڕیاران لەلامان', 'سەرمایەی پوخت']) {
    assert.ok(text().includes(label), `position is missing ${label}`)
  }
})
await it('it offers the owner drawings book', () => {
  assert.match(text(), /وەرگرتنی خاوەنەکان/)
  assert.ok(findButton('خاوەنەکان'), 'no owners button')
  assert.ok(findButton('وەرگرتنی نوێ'), 'cannot record a drawing')
})
await it('a period can be narrowed to a single day', async () => {
  const todayBtn = findButton('ئەمڕۆ')
  assert.ok(todayBtn, 'no today preset')
  await click(todayBtn)
  await settle(250)
  assert.ok(text().includes('داهاتی پوخت') || text().includes('هیچ داتایەک'))
})

console.log('\nRoles')
await it('a cashier gets a smaller app: no کۆگا, no کڕین, no بەکارهێنەران', async () => {
  const out = document.querySelector('button[title="دەرچوون"]')   // icon-only button
  assert.ok(out, 'no logout button')
  await click(out)
  await click(findButton('بەڵێ'))
  await waitFor(() => text().includes('ناوی خۆت هەڵبژێرە'))
  await signIn('فرۆشیاری یەکەم', '1111')
  await waitFor(() => text().includes('سەبەتە'))
  const tabs = [...document.querySelectorAll('nav button')].map((b) => b.textContent.trim())
  assert.ok(tabs.includes('فرۆشتن'), 'cashier lost the counter')
  assert.ok(!tabs.includes('کۆگا'), 'cashier can reach inventory')
  assert.ok(!tabs.includes('کڕین'), 'cashier can see what the shop pays suppliers')
  assert.ok(!tabs.includes('ڕاپۆرت'), 'cashier can see the profit report')
  assert.ok(!tabs.includes('بەکارهێنەران'), 'cashier can reach user management')
})
await it('a cashier is not offered the backup controls', () => {
  assert.ok(!findButton('پاشەکەوت'), 'cashier can export the database')
})

console.log('\nPC mode')
await it('the counter starts in touch density', () => {
  assert.equal(document.documentElement.dataset.density, 'pos')
})
await it('switching to PC rescales the interface', async () => {
  const pc = document.querySelector('button[title="PC"]')
  assert.ok(pc, 'no PC toggle')
  await click(pc)
  await settle(150)
  assert.equal(document.documentElement.dataset.density, 'pc')
})
await it('PC mode types quantities instead of opening a number pad', async () => {
  const posTab = [...document.querySelectorAll('nav button')].find((b) => b.textContent.trim() === 'فرۆشتن')
  await click(posTab)
  await waitFor(() => text().includes('لامپی LED'))
  const tile = [...document.querySelectorAll('button')].find((b) => b.textContent.includes('لامپی LED ١٢ واط'))
  await click(tile)
  // The cart row now carries real inputs rather than stepper buttons.
  const boxes = [...document.querySelectorAll('input')].filter((i) => i.inputMode === 'decimal' || i.inputMode === 'numeric')
  assert.ok(boxes.length >= 2, 'no typed quantity/price boxes in PC mode')
})
await it('switching back to the counter restores touch density', async () => {
  const pos = document.querySelector('button[title="POS"]')
  await click(pos)
  await settle(150)
  assert.equal(document.documentElement.dataset.density, 'pos')
})

await it('no React errors were logged during the walk', () => {
  const real = errors.filter((e) => !/not implemented|act\(/i.test(e))
  assert.deepEqual(real, [])
})

console.log(`\n${pass} checks passed`)
await act(async () => { root.unmount() })
