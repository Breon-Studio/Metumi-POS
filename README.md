# Metumi Stock & POS

Stock management and point of sale for **Metumi Paints Centre** (Thindigua, Kiambu Road). It feeds live stock and
prices to metumipaints.com and receives the site's orders.

- **POS** (`/pos`): a till for tablets and PCs. It handles barcode scanning, Crown and DuraCoat chart tinting with base
  selection, split payments (cash, M-Pesa STK push, M-Pesa till code, card), 80 mm receipts, and keeps selling offline.
- **Back office** (`/admin`): dashboard, stock levels and history, receiving deliveries, stock takes, sales and voids,
  web orders, products/bases/prices, tint formula import, M-Pesa reconciliation, tills, users.
- **Website API** (`/api/public/*`): a catalogue feed in the same format the site already reads, a tint/base lookup,
  and order intake.

Stack: Next.js 16 (App Router) · PostgreSQL · Drizzle ORM · Tailwind.

## How paint is modelled

| Concept | Example |
|---|---|
| **Product** | Crown Silk Vinyl Emulsion |
| **Tint bases** (per product) | Brilliant White · Pastel · Accent · Deep |
| **SKU** = product × base × pack | `CRN-P5-DB-4L` = Silk Vinyl, Deep base, 4 L |
| **Stock** | held per SKU per location in an append-only ledger (`stock_movements`) |
| **Colour** | 4,139 chart colours (Crown `AP…`, DuraCoat) imported from the website |
| **Colour → base rule** | "Crown AP156-5 needs the Deep base", optionally per product, with the colorant formula |

A tinted sale takes stock from the **base SKU** and records the chart code, base and formula on the sale line, so
touch-up tins can be repeated exactly.

- **Multi-base products** (Silk Vinyl, Vinyl Matt, Supergloss, Silicone exteriors…): the colour picks the base.
- **Single-base products** (Covermatt, Superfast, Vesta Gloss…): every colour is tinted from the white base, plus
  an optional **tint fee** per tin. Covermatt's +KES 200 is taken from the current site. Deep shades are flagged:
  *"may need a deeper base"*.
- **Fixed colours** (road marking yellow/white) and **plain items** (brushes in 1"–6", thinners) work the same way:
  each size or variant is a SKU.
- **Break-bulk**: a SKU can draw from another SKU's stock (e.g. polythene per metre from the roll, set with
  `stock_from_sku_id` and `stock_factor`).

### Where the base comes from

1. A **product-specific rule** or **chart-wide rule** imported from the tinting machine (Back office → Tint formulas, CSV:
   `chart,code,base[,product][,colorant,amount,…]`).
2. With no rule, the till **suggests** a base from the colour's lightness and saturation and shows
   *"confirm on the tinting machine"*. The cashier can override it.

> The starting base set-up in `scripts/seed-config.ts` is an assumption: it lists which products are multi-base vs
> single-base, the base names, and gives every base the same price. Confirm it against the current Crown and DuraCoat
> base price lists (Deep bases are often priced differently), then edit it in Back office → Products.

## Running locally

```bash
cp .env.example .env.local        # set DATABASE_URL
npm install
npm run db:migrate
SEED_ADMIN_PASSWORD='choose-one' npm run db:seed
npm run dev                       # http://localhost:3000
```

The seed loads the live catalogue (`scripts/seed-data/catalogue.json`, exported from metumipaints.com) and colour
charts, then creates till **T1**, admin `admin` (the password you set, POS PIN `0000`) and `cashier` (PIN `1234`).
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

The site already reads `{apiBase}/api/public/catalogue` (see `js/catalogue-loader.js` and `js/site-config.js` on
metumipaints.com). To switch it over:

1. Deploy this app (e.g. `stock.metumipaints.com`).
2. On the site, set `apiBase: 'https://stock.metumipaints.com'` in `js/site-config.js`.

The feed keeps the current format: `products[].variants[{size, price}]`, Covermatt's `"20L - Brilliant White"` /
`"20L - Tinted"` pairs, the `p0…p132` ids. It also adds `products[].tint` (mode, chart, bases) and `products[].skus`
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

## Daily sales report (Excel)

Back office → **Reports** previews any day and downloads `Metumi-daily-sales-YYYY-MM-DD.xlsx`
(`GET /api/admin/reports/daily?date=YYYY-MM-DD`). The workbook uses the POS styling: logo, the red/gold/blue
stripe, red table headers, cream rows and KES formats.

| Sheet | Contents |
|---|---|
| Summary | Net sales, gross profit, margin, cost of goods, discounts, items sold; takings by payment method; credit repaid; total money in; top products by profit |
| Sales lines | Every item sold: time, receipt, cashier, customer, product, size, base, colour, qty, price, tinting, discount, net sales, **buying price, cost, profit, margin**, paid by. Filters and live totals. |
| By product | Each size and base with qty, net sales, cost, profit and margin |
| Credit | Sold on account today, repayments received, and balances owed at the end of the day |

Profit uses the **buying price recorded when the item was sold**: `sale_lines.unit_cost`, copied from the SKU's
Cost. Changing a buying price later doesn't rewrite past profit. Set buying prices in Products (Cost column), or
when receiving stock. Items with no buying price are highlighted, left out of profit, and listed on the Reports
page with links to fix them.

## Suppliers & what Metumi owes

Back office → **Suppliers** lists every supplier with what Metumi owes them, the overdue amount (past their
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
Metumi's KRA PIN, the customer's KRA PIN (contractors need it to claim input VAT), a tax code per item, and the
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
| `ETIMS_PIN`, `ETIMS_BRANCH_ID` | Metumi's KRA PIN, branch (`00` = head office) |
| `ETIMS_CMC_KEY`, `ETIMS_DEVICE_SERIAL` | issued when the eTIMS device is initialised (secret) |
| `ETIMS_API_KEY`, `ETIMS_API_KEY_HEADER` | integrator's API key, if any (secret) |
| `VAT_REGISTERED` | `true` (default) / `false` (prints "Not VAT registered", items sent as non-VAT) |
| `BUSINESS_NAME`, `BUSINESS_ADDRESS`, `BUSINESS_PHONE` | receipt header |

Printing: an 80 mm thermal printer (USB or network) set as the till's default printer. In Chrome's print
dialog pick that printer, paper 80 mm, margins none. Kiosk mode (`--kiosk-printing`) skips the dialog.

## Demo data

`scripts/demo-data.ts` fills the system with about six weeks of invented trading so it can be seen working:
- buying prices and reorder levels
- an opening stock count, then deliveries from Crown, Basco and a hardware supplier, with supplier invoices and payments (one overdue)
- 24 regular customers, including contractors on credit
- around 550 till sales with tinted paint and every payment method, credit repayments, web orders, and a couple of voids

All stock moves through the normal ledger, so stock, reports and credit reconcile. While it's loaded, a
**Demo data** banner shows in the back office and on the till.

| | Vercel (project env `DEMO_DATA`, then redeploy) | Locally |
|---|---|---|
| Load once (wipes existing transactions; refuses if there are over 300 real sales) | `load` | `npm run demo:load` |
| Replace with a fresh set ending today | `reload` | `npx tsx --env-file=.env.local scripts/demo-data.ts reload` |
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

## Catalogue issues found while importing

- **Crown PU Clear Varnish Matt Finish** (`p20`): 4 L is KES 800 and 1 L is KES 3,500. These look swapped.
- **Glitters** (`p74`): two unnamed variants (KES 700 / 400). Imported as "Each" and "Each #2". Rename them.
- **Polythene per metre / Sand paper per foot**: imported as separate SKUs. Link them to the roll as break-bulk once
  the roll length is known.
