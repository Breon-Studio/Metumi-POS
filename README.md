# Breon POS

Stock management, point of sale and reporting for Kenyan retail shops, built by Breon Studio. Each business gets its
own copy with its own **brand layer**: name, colours, logo, catalogue and receipt details. The core underneath stays
shared.

What every deployment gets:
- **POS** (`/pos`): a till for tablets and PCs that keeps selling offline. It has:
  - barcode scanning;
  - split payments (cash, M-Pesa STK push, M-Pesa till code, card);
  - credit sales for account customers;
  - 80 mm KRA eTIMS tax invoices;
  - deals and bulk prices;
  - optional paint tinting with bases and colour charts.
- **Back office** (`/admin`):
  - one search box (press `/`) for receipts, M-Pesa codes, customers, phone numbers, products, barcodes, suppliers,
    invoices, batch numbers and colours;
  - stock levels, receiving with batch numbers and expiry dates, deliveries, stock history, stock takes and shelf life;
  - sales, voids, web orders and payments, each searchable and filterable;
  - products, deals, customers and credit, suppliers and payables;
  - M-Pesa reconciliation, KRA eTIMS, tills and users.
- **Reports** (Excel): daily (with cash-up), annual sales and VAT for audits, the monthly stock report, and stock takes.
  Every report runs integrity checks.
- **Website API** (`/api/public/*`): catalogue feed with deal prices, order intake.

Stack: Next.js 16 (App Router) · PostgreSQL · Drizzle ORM · Tailwind. Built for Vercel and Neon.

## New business

Everything specific to a business lives in `brand/`. The rest of the code (`src/`, `scripts/`, `drizzle/`) is the
shared core and shouldn't need changing.

| File | What to change |
|---|---|
| `brand/brand.ts` | names, receipt header (name, address, phone, footer), website, main location, file-name prefix, storage key, Excel colours, category colours, colour-chart names, till brand tabs, `features.tinting` |
| `brand/theme.css` | screen colours and fonts. Keep the token names; change the values. Match the Excel colours in `brand.ts` |
| `brand/logo.png` | the logo (wide PNG, about 1200 × 500, works best) |
| `brand/seed/catalogue.json` | starting products: `{ categories, products: [{ id, name, brand, category, variants: [{ size, price }] }] }`. Sizes like `20L`, `4L`, `500ml`, `50kg`, `2"` are understood |
| `brand/seed/colours.json` | colour charts `[{ chart, family, name, code, hex }]` (empty `[]` if no tinting) |
| `brand/seed/config.ts` | which products are tinted and how, brand → chart and SKU prefix |
| `brand/demo.ts` | demo customers, suppliers, best sellers and deals (only matters while demo data is loaded) |

Steps for a new client:
1. **Create the client's repository from this one** so it shares history and can take core updates:
   ```bash
   git clone https://github.com/Breon-Studio/Breon-POS.git client-pos && cd client-pos
   git remote rename origin breon
   git remote add origin https://github.com/Breon-Studio/Client-POS.git
   ```
2. **Edit `brand/`** as above, then run `npm run brand`. This copies the logo into `public/` and into the Excel
   reports, and writes the app manifest; it also runs before every build. Commit, and `git push -u origin main`.
3. **Create the database** (e.g. Neon through Vercel Marketplace), deploy to Vercel, and set the environment
   variables (`.env.example` lists them):
   - `SEED_ADMIN_PASSWORD`
   - M-Pesa keys
   - eTIMS integrator details
   - `BUSINESS_*` receipt overrides, if any
   - `WEB_ALLOWED_ORIGINS`
   - `PAID_UNTIL` (see [Subscription](#subscription))
4. The first deploy migrates, seeds the catalogue from `brand/seed/`, and creates the admin and the first till. Set
   `DEMO_DATA=load` to try it with sample trading. Clear it (`DEMO_DATA=clear`) before go-live.

**Taking core updates later.** Improvements are made here in Breon POS. Each client repository merges them in:
```bash
git fetch breon
git merge breon/main
```
Clients keep their changes inside `brand/`, so merges are clean. If a merge ever touches `brand/`, keep the client's
version. Metumi-POS is the first client built this way.

The sample brand in this repository is **Breon Demo Hardware**: 29 products across paint (with tinting), tools,
building materials, hardware, plumbing and electrical, a 32-colour sample chart, and Nairobi demo customers.

## How paint is modelled

| Concept | Example |
|---|---|
| **Product** | Acme Silk Emulsion |
| **Tint bases** (per product) | Brilliant White · Pastel · Accent · Deep |
| **SKU** = product × base × pack | `ACM-S1-DB-4L` = Silk Emulsion, Deep base, 4 L |
| **Stock** | held per SKU per location in an append-only ledger (`stock_movements`) |
| **Colour** | chart colours from `brand/seed/colours.json` (the sample has 32 on a "Breon Colours" chart) |
| **Colour → base rule** | "BR-114 needs the Deep base", optionally per product, with the colorant formula |

A tinted sale takes stock from the **base SKU** and records the chart code, base and formula on the sale line, so
touch-up tins can be repeated exactly.

- **Multi-base products** (silk and matt emulsions, gloss, exteriors…): the colour picks the base.
- **Single-base products** (e.g. the sample's Acme Economy White): every colour is tinted from the white base, plus
  an optional **tint fee** per tin. Deep shades are flagged: *"may need a deeper base"*.
- **Fixed colours** (road marking yellow/white) and **plain items** (brushes in 1"–6", thinners) work the same way:
  each size or variant is a SKU.
- **Break-bulk**: a SKU can draw from another SKU's stock (e.g. polythene per metre from the roll, set with
  `stock_from_sku_id` and `stock_factor`).

### Where the base comes from

1. A **product-specific rule** or **chart-wide rule** imported from the tinting machine (Back office → Tint formulas, CSV:
   `chart,code,base[,product][,colorant,amount,…]`).
2. With no rule, the till **suggests** a base from the colour's lightness and saturation and shows
   *"confirm on the tinting machine"*. The cashier can override it.

> The starting base set-up in `brand/seed/config.ts` lists which products are multi-base vs single-base and the base
> names, and gives every base the same price. Confirm it against the paint maker's base price lists (Deep bases are
> often priced differently), then edit it in Back office → Products. A shop that doesn't tint sets
> `features.tinting = false` and leaves `TINT_SETUP` empty: products are then simply sizes and variants.

## Running locally

```bash
cp .env.example .env.local        # set DATABASE_URL
npm install
npm run db:migrate
SEED_ADMIN_PASSWORD='choose-one' npm run db:seed
npm run dev                       # http://localhost:3000
```

The seed loads the brand's catalogue (`brand/seed/catalogue.json`) and colour charts, then creates till **T1**, admin `admin` (the password you set, POS PIN `0000`) and `cashier` (PIN `1234`).
**Change both PINs before go-live.**

First run on the shop PC or tablet:
1. Sign in at `/login` as admin.
2. In **Tills**, click **Use this device**. Cashier PINs only work on registered tills.
3. Open `/pos`. Install it as an app from the browser menu so it opens full screen and offline.

## Offline selling

The till caches the catalogue, prices and colours in IndexedDB, and a service worker caches the page. Sales made offline
are queued on the device with their own receipt numbers (`T1-000123`) and synced when the connection returns. Syncing is
idempotent, so retries never double-count. Cash, card and M-Pesa till-code payments work offline. STK push needs a
connection. If an offline sale takes stock below zero, it is flagged on the sale and the dashboard.

## Website integration

A shop website reads `{apiBase}/api/public/catalogue` for live products, prices and stock, and posts orders to
`/api/public/orders`. Deploy this app (e.g. `stock.example.com`), point the site at it, and list the site's address in
`WEB_ALLOWED_ORIGINS`.

The feed lists `products[].variants[{size, price}]` (single-base tinted products appear as `"20L - Brilliant White"` /
`"20L - Tinted"` pairs) with the catalogue's product ids. It also adds `products[].tint` (mode, chart, bases) and `products[].skus`
(per-base price and stock).

| Endpoint | Purpose |
|---|---|
| `GET /api/public/catalogue` | Catalogue + stock (cached 60 s) |
| `GET /api/public/tint?product=p5&code=AP153-1` | Which base and price a colour needs in a product |
| `POST /api/public/orders` | Place an order. Prices are recalculated server-side and stock is reserved. |

Order body:

```json
{ "customer": { "name": "…", "phone": "07…", "email": "…", "address": "…" },
  "note": "…",
  "items": [ { "productId": "p5", "size": "4L", "qty": 2, "colour": { "chart": "crown", "code": "AP153-1" } } ] }
```

Stock levels are **hidden** on the site (`inStock: true`, `stockQty: null`) until `WEB_PUBLISH_STOCK=true`. Turn it on
after the first full stock take, or every product will show as out of stock.

Web orders appear under **Web orders** with the flow *open → confirmed → paid → collected/delivered*. Cancelling returns
the reserved stock.

## Customers & credit

- **Customers** (Back office → Customers, or **+ Add customer** on the till) hold name, phone, company, notes,
  their **usual payment method** and **M-Pesa number**. Both are remembered from their last purchase.
  When a customer is chosen at the till, payment opens on their usual method, and M-Pesa prompts go to their
  saved number without retyping. Website orders create or match customers by phone.
- **Credit ("On account")** is a payment method at the till. A manager switches credit on per customer and can
  set a limit. The till shows what they owe and how much credit is left, and a sale can be split (part on account,
  part cash or M-Pesa). Live sales over the limit are refused; sales made offline are accepted, because the goods
  have already left the shop.
- Every credit sale, repayment and correction goes into an append-only **customer ledger**, so a customer's
  balance is the sum of their ledger. Voiding a credit sale reverses its charge.
- **Credit tracker** (Back office → Credit tracker) lists who owes what, who is over their limit, and how long the
  oldest unpaid credit has been outstanding (payments are applied to the oldest purchases first). Take repayments
  on the customer's page by cash, card, an M-Pesa code, or an M-Pesa prompt to their saved number (verified
  against Safaricom's callback). Opening balances from an old credit book go in as adjustments.

## Reports (Excel)

Back office → **Reports**. Every workbook is built from one sales ledger (`src/server/ledger.ts`), so a day in the
daily report, the same day in the annual report, and the Reports page always agree. Every total in the files is a live
formula with its value cached, and each workbook ends with a **Checks** sheet.

**Rules every report follows**
- Days are Nairobi calendar days, by when the sale happened on the till (an offline sale counts on the day it was
  made, not when it synced).
- Counted sales are till sales completed and web orders **fulfilled** (collected or delivered: paid and
  KRA-invoiced). Open or confirmed web orders are orders, not sales.
- A receipt discount is spread over its lines in proportion to value, with the remainder on the last line, so lines
  always add up to the receipt exactly.
- VAT is split per line from the VAT-inclusive net, to the cent, exactly as each eTIMS invoice is built. The tax code
  is frozen on the line when it's sold (`sale_lines.tax_type`), so editing a product never changes past VAT.
- Profit uses the buying price frozen on the line (`sale_lines.unit_cost`).
- A **fingerprint** (SHA-256 of every receipt, line, payment and tax code in the period) is printed on each report.
  Producing the same report later gives the same fingerprint as long as nothing in that period has changed.

**Daily** (`/api/admin/reports/daily?date=YYYY-MM-DD`)

| Sheet | Contents |
|---|---|
| Dashboard | KPIs against yesterday and the same weekday last week; **cash-up** (opening float, expected cash / M-Pesa / card incl. repayments, yellow cells to type the counted amount, live over/short); hour by hour; top 10 products; categories; who sold what; deals used; notes |
| Receipts | One row per receipt: KRA invoice no., customer PIN, shelf value, deal savings, discount, total, taxable, VAT, cash / M-Pesa / card / account split, change, KRA status; voids listed separately |
| Sales lines | Every item: shelf price, unit price, deal or bulk note, discount, net, tax code, VAT, buying price, cost, profit |
| By product, Categories & brands | Qty, sales, cost, profit, margin, share |
| VAT | Sales per tax code (taxable, VAT), credit notes issued today, sales to customers with a KRA PIN |
| Credit | Sold on account, repayments, balances owed at the end of the day |
| Checks | Integrity checks (below) and the fingerprint |

**Annual sales & VAT** (`/api/admin/reports/annual?year=YYYY`), for KRA and auditors

| Sheet | Contents |
|---|---|
| Cover | Business, KRA PIN, period, eTIMS mode, check result, fingerprint, linked contents, **basis of preparation** |
| Year summary | 12 months: receipts, shelf value, deal savings, discounts, net sales, taxable, VAT, credit notes, net output VAT, payment split, cost, profit. Each cell links to its month sheet; a **Register check** column re-adds each month from the invoice register with `SUMIFS` and must read 0 |
| VAT by month | Standard 16% and 8% (taxable and VAT), zero-rated, exempt, non-VAT, credit notes, net output VAT: the sales side of the VAT3 return |
| Jan … Dec | Every calendar day (including closed days): receipts, first and last till receipt no., sales, VAT, payment split, cost, profit, KRA-signed count, voids. Credit notes for earlier months' sales are listed under the total |
| Invoice register | Every receipt and credit note in date order with KRA and CU invoice numbers, status, total, taxable, VAT |
| Voids & credit notes | Every void: when, why, credit note number, and how it's treated |
| Payments, Products | Monthly payment split and repayments; the year by product |
| Checks | All checks |

Months are **as filed**: a sale voided in the same month is left out; a sale voided in a later month stays in its
month and the credit note reduces the month of the void. A month already filed with KRA never changes when the report
is downloaded again.

**Integrity checks** run on every report:
- lines add up to each receipt;
- subtotal − discount = total;
- shelf value − deal savings − discounts = total;
- the report total matches a direct database count;
- payments equal each total, and M-Pesa codes are confirmed by Safaricom;
- taxable + VAT = sales;
- receipt numbers run without gaps per till and for web orders;
- every counted sale is KRA-signed, eTIMS invoice numbers are sequential, and voided signed sales have credit notes;
- days add up to months and months to the year;
- late-synced offline sales, missing buying prices and oversold stock are flagged.

PASS means the figures agree. WARN means review it (the figures are still right). FAIL means don't rely on the
report until it's fixed.

Verified locally: LibreOffice recalculated every formula in the four workbooks (2,643 formulas) and each matched the
value written by the server.

## Deals and bulk prices

**Deals** (Back office → Deals): Black Friday, clearance, contractor weeks. Each deal has:
- a start and end time (Nairobi), so it starts and stops on its own;
- where it runs: shop, website, or both;
- the offer: % off, KES off each unit, or a fixed price on specific sizes;
- a minimum quantity;
- what it covers: everything, brands, categories, products, or specific sizes/bases.

The deal form previews the new prices and warns about items that would sell below buying price. There are preset
dates for Black Friday, Cyber Monday and Christmas. Deals can be paused, ended early, or run again (copied). A deal
used on any sale can't be deleted; it stays for the records. Each deal's page shows sales, units, profit and what
customers saved, by day and by item.

**Bulk prices** (Products → a product → Bulk prices): up to four "buy N or more, each costs X" steps per size and
base. They can be copied to every base of a size; a dearer base keeps the same shilling saving. The same SKU in
different colours counts together.

**Rules** (`src/lib/pricing.ts`, shared by the till, the server and the demo data):
- The customer gets the lowest of shelf price, bulk price and any live deal; nothing stacks.
- Tint fees are charged on top unchanged, and the cashier's manual discount still applies after.
- The till keeps the deals it has (they start and stop offline too) and refreshes them every minute.
- The website feed sends `price` (deal applied), `wasPrice`, `deal`, `bulkPrices` and a `deals` list for banners.
  Web orders are priced on the server, never from the site.
- Each sold line stores the shelf price, the rule used (`deal`/`bulk`), the deal and a note. Receipts print
  "\* BLACK FRIDAY · 15% off (was …)" and "You saved". eTIMS receives the shelf price with the saving as an item
  discount.

## Stock takes, monthly stock report and shelf life

**Stock takes** (Stock → Stock takes): start one for everything or chosen categories, with a blind count (the default)
or with expected quantities shown.
- Expected quantities are saved at the start, and the shop keeps trading during the count. Each count is compared
  with what the system expected at the moment it was counted: the snapshot plus sales and deliveries since.
- Any staff member counts on a phone at `/count/<id>`. It has search and barcode scan, +/− buttons, a "not counted
  yet" filter and saves as you go. Paper count sheets are at `/count/<id>/sheet`.
- A manager reviews the differences (short, over and net at buying price) and posts them as `count` movements.
  Uncounted items are left alone. Each stock take also downloads as Excel.

**Monthly stock report** (`/api/admin/reports/stock?month=YYYY-MM`):
- For each item, at buying price: start, received, sold, returned, expired, damaged, stock-take difference,
  corrections and end. A Check column (start + movements − end) must be 0.
- A value bridge from start to end, by category with days of stock, and the biggest losses.
- The stock take's counts, expiring stock and write-offs.
- A reorder list (a month's sales at this month's rate, at least back to twice the reorder level).
- Checks: every stock level equals the sum of its history, and batches never exceed stock.

**Shelf life** (Stock → Shelf life): the receive page takes the **batch number and expiry date** from each tin. Every
delivery becomes a batch (`stock_batches`).
- Stock going out comes from the batch that **expires first** (FEFO), and voids put tins back into the batch they came
  from. Every unit in or out is in `batch_movements`, tied to its sale.
- Each batch shows received, sold, written off and left, and every sale it went to. If the batch is recalled, it
  lists the customers who bought from it.
- The shelf-life page shows expired stock still on the shelf, stock expiring within 30 and 90 days, and **what won't
  sell in time** at the current selling rate.
- From the shelf-life page: write off a batch (the movement reason is `expired`), or open a prefilled clearance deal
  for that item until its expiry date.
- Count sheets and the counting screen show each item's batches and flag expired tins. Stock that arrived before
  batches were recorded is still counted normally and listed as "not tracked yet".

## Suppliers & what the business owes

Back office → **Suppliers** lists every supplier with what the business owes them, the overdue amount (past their
payment terms), the next due date and the last delivery. Add suppliers there, or inline while receiving.

- **Receiving** (Receive stock) has a supplier dropdown that shows what's already owed. Each delivery posts an
  invoice for its value at buying price, due after the supplier's terms. Choose **On account** (pay later) or
  **Paid on delivery** (M-Pesa, bank, cash or cheque, with a reference).
- **Supplier page:** a statement with running balance, each delivery's due date (paid, part-paid or overdue),
  payment recording, credit notes and adjustments (returns, opening balances), contact and payment details.
  Payments are applied to the oldest unpaid delivery first.
- **Removing:** a supplier with no history is deleted. One with past deliveries is archived (hidden, restorable)
  so old deliveries keep their supplier. A supplier who is still owed money can't be removed.
- Payables live in an append-only `supplier_ledger` (invoice / payment / adjustment). The balance is its sum.

## KRA eTIMS tax invoices (ETR receipts)

Every completed till sale, and every web order when it's collected or delivered, is sent to **KRA eTIMS**.
KRA's reply is saved on the sale and printed on an 80 mm tax invoice. The reply has the control unit (SCU) id,
CU invoice number, internal data, receipt signature and a verification QR code. The receipt also shows
the business's KRA PIN, the customer's KRA PIN (contractors need it to claim input VAT), a tax code per item, and the
VAT breakdown.

- **Never blocks a sale.** The till waits up to 8 s for KRA. If eTIMS is slow or down, the sale is still
  recorded and marked *waiting*. It's retried automatically after every later sale, and from Back office →
  KRA eTIMS. Receipts print "signature pending" until it's signed, and a signed copy can be reprinted from
  the sale page (`/receipt/<sale id>`). Offline sales are signed when the till reconnects.
- **Voids** of signed sales issue an eTIMS **credit note** (refund receipt referencing the original invoice).
- **Items** are registered with KRA the first time each SKU is sold. KRA item classification defaults per
  category (in `src/server/etims/index.ts`; confirm with the integrator). Products carry a tax type: B = 16%
  by default; A exempt, C zero-rated, D non-VAT, E 8%.
- **Route:** a KRA-certified integrator. The adapter speaks KRA's standard OSCU format (`saveItems`,
  `saveSales`), which most integrators accept as-is. A direct OSCU connection uses the same code. If the
  chosen integrator uses its own format, only `src/server/etims/oscu.ts` changes.

| Variable | |
|---|---|
| `ETIMS_MODE` | `off`, `test` (simulated signatures, receipts marked *TEST MODE: NOT A VALID TAX INVOICE*) or `live` |
| `ETIMS_BASE_URL` | integrator / OSCU API base URL |
| `ETIMS_PIN`, `ETIMS_BRANCH_ID` | the business's KRA PIN, branch (`00` = head office) |
| `ETIMS_CMC_KEY`, `ETIMS_DEVICE_SERIAL` | issued when the eTIMS device is initialised (secret) |
| `ETIMS_API_KEY`, `ETIMS_API_KEY_HEADER` | integrator's API key, if any (secret) |
| `VAT_REGISTERED` | `true` (default) / `false` (prints "Not VAT registered", items sent as non-VAT) |
| `BUSINESS_NAME`, `BUSINESS_ADDRESS`, `BUSINESS_PHONE` | receipt header |

Printing: an 80 mm thermal printer (USB or network) set as the till's default printer. In Chrome's print
dialog pick that printer, paper 80 mm, margins none. Kiosk mode (`--kiosk-printing`) skips the dialog.

## Subscription

Each client's Vercel project has `PAID_UNTIL` (`YYYY-MM-DD`). Only Breon Studio sets it. Unset means no check (demos, development).

| When | What happens |
|---|---|
| The 7 days up to `PAID_UNTIL` | Reminder banner in the back office and on the till |
| Up to 7 days after (grace) | Red banner. Everything still works |
| From the 8th day | The till can't take new sales and web orders get a 503. The back office, reports and exports still work |

Sales made offline before the lock day still sync. Sales made after it stay queued on the till and sync once the
subscription is renewed. To renew, change `PAID_UNTIL` and redeploy. To end a contract, give the client their export,
then pause the Vercel project. The logic is in `src/lib/licence.ts`; `npx tsx scripts/check-licence.ts` checks it.

## Demo data

`scripts/demo-data.ts` fills the system with about six weeks of invented trading so it can be seen working:
- buying prices and reorder levels
- an opening stock count, then deliveries from the suppliers in `brand/demo.ts`, with supplier invoices and payments (one overdue)
- 24 regular customers, including contractors on credit
- around 550 till sales with tinted paint and every payment method, credit repayments, web orders, and a couple of voids
- bulk prices on the big sizes, and three deals from `brand/demo.ts`: one past, one running now (Black Friday
  weekend, from yesterday to three days from now) and one coming up
- a batch number and expiry date for every delivery (tools have none), with a few batches expired or close to it
- this month's stock take, counted and posted through the real stock-take code, with a handful of differences

All stock moves through the normal ledger, so stock, reports and credit reconcile. While it's loaded, a
**Demo data** banner shows in the back office and on the till.

| | Vercel (project env `DEMO_DATA`, then redeploy) | Locally |
|---|---|---|
| Load once (wipes existing transactions; refuses if there are over 300 real sales) | `load` | `npm run demo:load` |
| Replace with a fresh set ending today | `reload` | `npx tsx --conditions=react-server --env-file=.env.local scripts/demo-data.ts reload` |
| Remove everything it added (sales, stock, customers, buying prices, demo cashiers) | `clear` | `npm run demo:clear` |

Demo cashiers: **Beatrice Atieno** (PIN 2468) and **Collins Kiprop** (PIN 1357). **Clear the demo data and remove
`DEMO_DATA` before go-live.**

## M-Pesa (Daraja)

| Variable | |
|---|---|
| `MPESA_ENV` | `sandbox`, `production`, or `test` (simulated, dev only) |
| `MPESA_CONSUMER_KEY` / `MPESA_CONSUMER_SECRET` / `MPESA_PASSKEY` | from the Daraja portal |
| `MPESA_SHORTCODE`, `MPESA_TILL`, `MPESA_TRANSACTION_TYPE` | Buy Goods: till number + `CustomerBuyGoodsOnline` |
| `MPESA_CALLBACK_BASE_URL` | public https URL of this app |
| `MPESA_CALLBACK_SECRET` | long random string. Callbacks are only accepted on `/api/mpesa/callback/<secret>` |

- **STK push**: the cashier enters the phone number, the customer approves on their phone, and the till completes
  the sale itself. The server refuses an STK payment Safaricom hasn't confirmed, and refuses one already used on
  another sale.
- **Till code**: the customer pays the till and the cashier types the code from the SMS. Register the C2B URLs
  `/api/mpesa/c2b/<secret>/confirmation` and `/validation` so codes are matched automatically. Until then, unmatched
  codes are listed under **M-Pesa check**. Codes cannot be reused.
- Test mode (`MPESA_ENV=test`) approves after 4 seconds, and amount 1 simulates a cancelled prompt. It is refused in
  production builds unless `MPESA_TEST_IN_PRODUCTION=yes` (staging only).

Card payments are recorded from the card machine's approval code.
