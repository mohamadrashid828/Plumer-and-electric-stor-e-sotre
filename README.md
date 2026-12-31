# سیستەمی فرۆشتن — Localhost Trade-Desk POS & Store ERP

Offline counter system for an electrical & plumbing supplier (Kurdistan / Iraq).
Runs entirely in the browser on the counter PC — no server, no cloud, no network calls.
The interface is **Kurdish Sorani only** (RTL, Vazirmatn); digits and prices stay in
monospaced Latin numerals because that is how the counter reads them.

```bash
npm install
npm run dev       # http://localhost:3000
npm run build     # static bundle in dist/
npm test          # business rules against a real IndexedDB (77 assertions)
npm run test:ui   # signs in and walks every screen in jsdom (32 checks)
```

## Counter screen or desk PC

The toolbar carries a two-way switch: **POS** (the default) sizes everything for a
touch screen by the till; **PC** rescales the whole interface for a mouse and
keyboard — smaller rows, four to five tiles per row instead of three, more on
screen at once. Because Tailwind sizes in `rem`, one root font-size does the
scaling; only the places that change *shape* read the mode directly.

In PC mode the cart's quantity and price become ordinary typed boxes instead of
stepper buttons and a number pad. The choice is saved, so each machine keeps its
own habit.

## The owner's report — ڕاپۆرت

Pick a period — ئەمڕۆ / دوێنێ / ئەم هەفتەیە / ئەم مانگە / مانگی ڕابردوو, or any two
dates — and the screen opens with **one number**: داهاتی پوخت, the exact income.

```
فرۆش − گەڕاندنەوە − تێچووی ئەو کاڵایانە − خەرجی  =  داهاتی پوخت
```

Every sold line stores what the goods cost *at the moment of sale*, so last month's
income does not shift when this month's delivery changes the average cost. Buying
stock is not a cost until it sells — a test asserts a $500 bill never reaches the
profit line.

Under it, a small standing sheet — **not** a period, a position:

| | |
|---|---|
| پارەی قاصە | cash in the drawer now, both currencies |
| بەهای کۆگا | stock at its average cost |
| قەرزی کڕیاران لەلامان | what customers owe us |
| قەرزی ئێمە بۆ کۆمپانیا | what we have not paid, dollars and dinars combined |
| **سەرمایەی پوخت** | what would be left if every debt settled |

Then the cash view (what actually moved through the drawer), a per-day bar list,
the items that earned the most, and an A4 print. The per-day series and the item
breakdown are both asserted to add back up to the totals. On a quiet period the
profit block steps aside, but the position and the drawings book stay — they are
not period data.

## Partners taking money out — وەرگرتنی خاوەنەکان

The shop can have two or more owners, each drawing money out over the month. The
report records **who took it, when, how much** and in which currency, with a
per-owner total for the period and **قازانجی ماوە** — profit earned but not yet
drawn.

A drawing is kept deliberately apart from an expense: it reduces the cash in the
drawer and the profit still to be shared, but **never the profit figure itself**.
Otherwise the partners could make the shop look unprofitable simply by paying
themselves. Tests assert both halves of that.

## Who can do what

The app opens on a lock screen: pick your face, tap a 4-digit PIN. PINs are stored
as SHA-256 hashes, so a backup file on a USB stick never carries a working login.

| Role | Can |
|---|---|
| **خاوەن دوکان** (admin) | everything, including user management |
| **سەرپەرشتیار** (manager) | everything except creating users |
| **فرۆشیار** (cashier) | sell, return, customer ledger and payments, close the shift |

A cashier sees neither the purchases tab nor the profit report.

A cashier never sees a cost price, a stock value, the buy-list totals, what the shop
owes its suppliers, the backup buttons or the inventory tab — the tabs are filtered by role, not just hidden.
Selling below cost needs a PIN from someone whose own role carries that right, so
the approval is attributable rather than a shared secret.

Seeded accounts, meant to be changed: `admin` / **1234**, `kasa1` / **1111**.

## Money: dollars in, dinars out

The shop buys in dollars and sells in dinars, so the system does too.

- **The shelf price is a dinar price**, stored as dinars. It is fixed at the
  exchange rate of the day the goods were bought (`price_rate`, per product).
  Changing the rate in the header does **not** re-price the shelf — only buying
  new stock does. The dollar figure shown beside a price is derived from that
  product's own rate, so the two never disagree because the market moved today.
- **Customer debt is in dinars**, because the goods were sold in dinars. A
  contractor who owes 2,000,000 IQD owes that much next month too. Dollars handed
  over as an instalment convert at that day's rate.
- **Supplier debt is in dollars**, because the importer billed in dollars.
- **The drawer holds both**, counted and reconciled separately.

Cart totals settle on the nearest 250 IQD note; the rounding is shown on the
receipt when it is not zero.

## Purchase units vs sale units

Stock lives in the unit the shop *buys*; the counter sells in the unit the
customer *asks for*. A sub-unit sale deducts `qty / ratio`.

| Item | Bought as | Sold as | Ratio |
|---|---|---|---|
| بۆری ئاوەڕۆ ١١٠مم | بۆری (one length) | مەتر | 6 |
| وایەری تاک ٢.٥مم | تۆپ (coil) | مەتر | 60 |
| کێبڵی مس ٢×١.٥ | ڕۆل | مەتر | 100 |
| بۆری PPR ٢٥مم | باڵ | مەتر | 40 |

Three 2 m cuts off a 6 m pipe take exactly one length off the shelf — a test
asserts the fractions do not drift.

## What we owe the companies — کڕین

A supplier ledger for goods received and not yet paid for.

- **Suppliers**: name, phone, place/goods, and a running balance **in the currency
  that company bills in**. Importers invoice in dollars; a local supplier who works
  in dinars is billed, owed and paid in dinars, and is never silently converted.
  The shop-wide total adds the two together in dinars.
- **فاتورەی نوێ** — a four-step sequence, in the order the paperwork arrives:

  1. **کۆمپانیا** — which company the goods came from
  2. **دراو و نرخ** — the company's currency, the bill's own date, and **the dollar
     rate on that date**. This is asked before any amount is typed, because that
     rate converts the bill and pins the dinar shelf price. It is prefilled with
     today's rate and is not the same thing: a bill entered three days late is
     costed at the rate of the day the goods arrived.
  3. **کۆی فاتورە** — the total written on their invoice, their reference number
     and a due date
  4. **چەند پارەت داوە** — what was handed over now, in either currency
  5. **کاڵاکان** — the items and their prices

  The company's total is what the shop owes. If the items add up to something
  different — a discount, carriage, their own rounding — the gap is shown and kept
  as an adjustment rather than quietly changing either figure. Posting does three
  things at once: the goods go on the shelf, the cost averages, and whatever was
  not paid becomes a debt to that company.
- **Every item remembers its vendor.** The stock card shows where an item last came
  from, and a company's profile has a **کاڵا لەم کۆمپانیایە** tab listing everything
  ever bought from them: quantity, last price paid, total spend and last date.
- **Instalments**: pay any amount at any time, in either currency, against one bill
  or just against the running balance. Paying a dinar company in dollars converts at
  that day's rate; the debt cleared and the cash that left the drawer are recorded
  separately. Each bill tracks its own
  paid / partial / unpaid state and flags an overdue due date.
- **Statement**: full ledger plus a list of open bills, printable on A4 with
  signature lines.
- Cash handed to a company leaves the drawer, so the shift still balances.

Only the owner and a manager can see this tab — a cashier never sees what the
shop pays.

## Two prices, invisibly

Every product carries **نرخی ١** and **نرخی ٢** in dinars; tier 2 is the quiet
"good customer" price. Each contractor has a tier on file, so selecting them silently re-prices the
open cart — the cashier does not choose who gets the discount, and nothing on the
receipt, the totals or the customer's statement mentions a tier or a discount. The
invoice records which tier was used for the shop's own audit, and staff with the
right permission get a discreet `1 / 2` switch for walk-ins.

Hand-typed prices are never overwritten by a tier change: someone already decided
what those lines cost.

## Cost is a moving average

The cost on file is the weighted average of what was already on the shelf and what
just arrived — the middle price:

```
avg = (oldQty × oldCost + newQty × newCost) / (oldQty + newQty)
```

A supplier's price rising or falling moves the middle cost, not the whole history.
Both the purchase bill and the quick **زیادکردنی بڕ** button show old cost, new cost
and the new average, flag which way it moved, and suggest dinar shelf prices that
hold the margin the shop was already working on. The suggestions are editable, a
blank box leaves that price alone, and nothing reprices itself behind your back.

## What to buy

**کۆگا → لیستی کڕین** lists everything at or under its alert level, with a suggested
order quantity (enough to clear the warning and keep a buffer), the estimated cost at
the current average, and a printable A4 sheet with a tick column for receiving.
The tab button carries a live count so the owner sees it without opening it.

## Debt invoices in full

In the ledger, any invoice row opens the complete document: every item, quantity,
unit, unit price and line total, plus who sold it and the rate that applied. The A4
statement has a toggle that prints those lines underneath each invoice, so a
contractor can check the debt against the goods he actually received.

## Built for someone who does not read well

- **Icons carry the meaning.** Every category has a colour and a picture; the same
  picture appears on the counter tile, in the cart row and in the returns list.
- **No typing required.** Tapping any quantity, price, exchange rate, payment or
  expense opens a full-screen number pad. Quantities also have `−` / `+` steppers.
- **Two big coloured buttons** finish a sale: green = cash, red = credit.
- **Yes/no questions** are a green tick and a red cross, never a sentence.
- **Stock speaks in colour**: green dot = fine, amber = reorder soon, red = finished.
  A red dot never blocks a sale; only an empty shelf does.
- **Signing in is a face and four digits**, not a username and a password.

## Categories are the shopkeeper's own

Categories live in the database, not the code. In **کۆگا → جۆرەکان** you can add,
rename, recolour, re-icon or delete one, choosing from 38 pictures and 12 colours.
Deleting a category moves its products to *شتی تر* instead of losing them.

The shop ships stocked with 50 items across 8 categories: lamps and lighting, cables,
switchgear, pipes and fittings, bathroom fittings, pumps and tanks, tools, and other.

## Storage

Everything lives in IndexedDB (`LocalStoreDB`) via Dexie — users, products,
categories, customers, invoices, the customer debt ledger, returns, payments,
expenses, shifts, stock moves, suppliers, purchase bills, supplier payments and the
supplier ledger. A test asserts the backup file lists every one of them. Fonts are bundled locally, so the app never reaches the network.

**Back up to USB** with the header's *پاشەکەوت* button: it downloads
`localstore-backup-<timestamp>.json`. The upload button restores such a file over the
whole database (it asks first). A backup is also offered after every shift close.

## The five market rules, and where they live

| Rule | Implementation |
|---|---|
| **[F1] walk-in cash, zero data entry** | `src/pages/POS.jsx` → `settle('cash')`. No customer needed; deducts stock, logs the invoice, credits the drawer and fires the 80mm print in one atomic transaction. |
| **[F3] locked credit** | `onCredit()` refuses to settle while the cart is anonymous and opens `DebtorModal`. The service layer enforces it again: `checkout()` throws `CUSTOMER_REQUIRED`. |
| **Dual currency** | Shelf prices, invoices and customer debt are dinars; supplier debt is dollars. Each product pins the rate it was priced at, so the header rate never re-prices the shelf. `src/lib/money.js`, `src/lib/units.js`. |
| **Fractional roll-to-meter** | Stock is stored in the purchase unit; a sub-unit sale deducts `qty / ratio` (15 m of a 60 m coil = 0.25 coils). `src/lib/units.js`. |
| **Contractor returns** | `processReturn()` restocks the items and either deducts from the open balance or pays out cash — the original invoice is never voided. |

Every document — invoice, return, payment, expense, stock receipt, shift close —
records the user who made it.

## Keyboard & hardware

- `F1` cash · `F2` focus search · `F3` credit · `F4` reprint last receipt.
  All four are ignored while a dialog is open, so `F1` can never settle a sale
  behind the debtor modal.
- USB HID barcode scanners are detected by keystroke timing: a burst of characters
  with <50 ms gaps ending in `Enter` is a scan, wherever focus happens to be
  (`useBarcodeScanner` in `src/lib/hooks.js`). The listener stands down while a
  number pad is open so typed digits are not swallowed.
- Printing uses `window.print()` with `@media print`: `.receipt-80` targets a 72 mm
  print area on an 80 mm thermal roll, `.sheet-a4` targets A4 statements.
  Set the printer's paper size to the 80 mm roll and margins to *None* once, in Windows.

## Guard rails

- **Price override**: a line price below cost needs the PIN of a user whose role
  carries `price_override`, and the invoice line records who approved it.
- **Credit limit**: contractors at or over their limit are disabled in the debtor modal.
- **Shortage note**: a shift cannot be closed on a negative discrepancy without an explanation.

## Not included

Tauri desktop packaging. The build output is a plain static bundle, so wrapping it
later needs only a Tauri shell pointed at `dist/`.
