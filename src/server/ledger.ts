import "server-only";
import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { splitInclusive, TAX_TYPES, type TaxType } from "@/lib/tax";
import { etimsConfig } from "./etims/config";
import { chartLabel } from "@brand/brand";

/**
 * The sales ledger behind every report (daily, monthly, annual). One query, one set of rules:
 *
 *  - Days are calendar days in Nairobi time (EAT, UTC+3), by when the sale happened on the till
 *    (an offline sale counts on the day it was made, not the day it synced).
 *  - Counted sales: till sales completed, web orders fulfilled (collected or delivered: the point the
 *    goods leave, they are paid for, and the KRA invoice is issued). Voided and cancelled sales are
 *    listed but not counted; open or confirmed web orders are still orders, not sales.
 *  - Amounts are VAT-inclusive whole shillings. A sale-level discount is spread over its lines in
 *    proportion to value, with the remainder on the last line, so lines always add up to the receipt.
 *  - VAT is split per line from the VAT-inclusive net (taxable = net ÷ 1.16, to the cent), the same
 *    way the eTIMS invoice is built, using the tax code frozen on the line when it was sold.
 *  - Cost uses the buying price frozen on the line; older lines fall back to today's buying price.
 */

export const COUNTED = ["completed", "fulfilled"] as const;
export const isCounted = (status: string) => (COUNTED as readonly string[]).includes(status);
const r2 = (n: number) => Math.round(n * 100) / 100;

export type LedgerLine = {
  id: number;
  saleId: string;
  skuId: number;
  productId: number;
  skuCode: string;
  brand: string | null;
  category: string | null;
  product: string;
  size: string;
  base: string | null;
  colour: string | null;
  qty: number;
  listPrice: number;
  unitPrice: number;
  tintFee: number;
  /** cashier's discount on this line */
  lineDiscount: number;
  /** qty × (unit price + tint) − line discount */
  lineTotal: number;
  /** this line's part of the receipt discount */
  saleDiscountShare: number;
  /** what the customer paid for this line, VAT inclusive */
  net: number;
  /** what deals and bulk prices took off the shelf price */
  savings: number;
  priceRule: "bulk" | "deal" | null;
  priceNote: string | null;
  dealId: number | null;
  taxType: TaxType;
  taxable: number;
  vat: number;
  unitCost: number | null;
  costSource: "sale" | "current" | "missing";
  cost: number | null;
  profit: number | null;
};

export type LedgerPayment = { method: string; status: string; amount: number; tendered: number | null; reference: string | null };

export type LedgerSale = {
  id: string;
  number: string;
  channel: "pos" | "web";
  status: string;
  counted: boolean;
  /** YYYY-MM-DD in Nairobi */
  day: string;
  soldAt: Date;
  createdAt: Date;
  voidedAt: Date | null;
  voidDay: string | null;
  voidNote: string | null;
  cashier: string | null;
  terminal: string | null;
  customerId: number | null;
  customer: string | null;
  customerPin: string | null;
  subtotal: number;
  discount: number;
  total: number;
  /** applied payment amounts by method family (failed/cancelled payments excluded) */
  pay: { cash: number; mpesa: number; card: number; credit: number };
  paidApplied: number;
  change: number;
  pendingMpesa: number;
  payments: LedgerPayment[];
  stockWarning: boolean;
  etimsStatus: string;
  etimsInvoiceNo: number | null;
  cuInvoice: string | null;
  creditNote: string | null;
  lines: LedgerLine[];
  items: number;
  listTotal: number;
  savings: number;
  taxable: number;
  vat: number;
  cost: number;
  profit: number;
  costedNet: number;
  missingCost: number;
};

export type Ledger = {
  from: string;
  to: string;
  /** sold in the period (any status but open/pending) */
  sales: LedgerSale[];
  /** sold before the period, voided inside it: their credit notes fall in this period */
  voidedFromEarlier: LedgerSale[];
  openWebOrders: number;
  generatedAt: Date;
  vatRegistered: boolean;
  etimsMode: string;
  /** SHA-256 of the figures, so two copies of a report can be shown to come from identical data */
  fingerprint: string;
};

const nairobiDay = (col: ReturnType<typeof sql>) => sql`(${col} at time zone 'Africa/Nairobi')::date`;
const iso = (d: unknown) => (d instanceof Date ? d.toISOString() : String(d));
const dayOf = (d: Date) => new Date(d.getTime() + 3 * 3600_000).toISOString().slice(0, 10);

export async function loadLedger(from: string, to: string): Promise<Ledger> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) throw new Error("Dates must be YYYY-MM-DD");
  const inRange = (col: ReturnType<typeof sql>) => sql`${nairobiDay(col)} between ${from}::date and ${to}::date`;
  const { vatRegistered, mode } = etimsConfig();

  const saleRows = (
    await db.execute(sql`
      select s.id, s.number, s.channel, s.status, s.sold_at, s.created_at, s.voided_at, s.note, s.subtotal, s.discount, s.total, s.stock_warning,
             s.etims_status, s.etims_invoice_no, s.etims_data, s.etims_refund, s.customer_id,
             u.name cashier, t.code terminal, coalesce(c.name, s.customer_name) customer, c.kra_pin
      from sales s
      left join users u on u.id = s.cashier_id
      left join terminals t on t.id = s.terminal_id
      left join customers c on c.id = s.customer_id
      where s.status not in ('open','confirmed','pending_payment')
        and (${inRange(sql`s.sold_at`)} or (s.voided_at is not null and ${inRange(sql`s.voided_at`)}))
      order by s.sold_at, s.number`)
  ).rows as Record<string, unknown>[];
  const ids = saleRows.map((r) => String(r.id));
  const idList = `{${ids.join(",")}}`;

  const [lineRows, payRows, [open]] = await Promise.all([
    ids.length
      ? db
          .execute(sql`
            select l.id, l.sale_id, l.sku_id, k.product_id, k.code sku_code, coalesce(br.display_name, br.name) brand, cat.name category,
                   p.name product, k.label size, b.name base, l.colour_name, l.colour_code, l.colour_chart,
                   l.qty::float qty, l.unit_price, coalesce(l.list_price, l.unit_price) list_price, l.tint_fee, l.discount, l.line_total,
                   l.price_rule, l.price_note, l.deal_id, coalesce(l.tax_type, p.tax_type) tax_type, l.unit_cost, k.cost current_cost
            from sale_lines l
            join skus k on k.id = l.sku_id
            join products p on p.id = k.product_id
            left join product_bases b on b.id = k.base_id
            left join brands br on br.id = p.brand_id
            left join categories cat on cat.id = p.category_id
            where l.sale_id = any(${idList}::uuid[])
            order by l.sale_id, l.id`)
          .then((r) => r.rows as Record<string, unknown>[])
      : Promise.resolve([]),
    ids.length
      ? db
          .execute(sql`select sale_id, method::text, status::text, amount, tendered, reference from payments where sale_id = any(${idList}::uuid[]) order by id`)
          .then((r) => r.rows as Record<string, unknown>[])
      : Promise.resolve([]),
    db.execute(sql`select count(*)::int n from sales s where s.status in ('open','confirmed') and ${inRange(sql`s.sold_at`)}`).then((r) => r.rows as { n: number }[]),
  ]);

  const linesBySale = new Map<string, Record<string, unknown>[]>();
  for (const l of lineRows) linesBySale.set(String(l.sale_id), [...(linesBySale.get(String(l.sale_id)) ?? []), l]);
  const paysBySale = new Map<string, Record<string, unknown>[]>();
  for (const p of payRows) paysBySale.set(String(p.sale_id), [...(paysBySale.get(String(p.sale_id)) ?? []), p]);

  const all: LedgerSale[] = saleRows.map((r) => {
    const id = String(r.id);
    const discount = Number(r.discount);
    const raw = linesBySale.get(id) ?? [];
    const sub = raw.reduce((a, l) => a + Number(l.line_total), 0);
    let left = discount;
    const lines: LedgerLine[] = raw.map((l, i) => {
      const lineTotal = Number(l.line_total);
      const share = i === raw.length - 1 ? left : sub ? Math.round((discount * lineTotal) / sub) : 0;
      left -= share;
      const net = lineTotal - share;
      const qty = Number(l.qty);
      const taxType = (vatRegistered ? (String(l.tax_type ?? "B") in TAX_TYPES ? String(l.tax_type ?? "B") : "B") : "D") as TaxType;
      const { taxable, tax } = splitInclusive(net, taxType);
      const lineCost = l.unit_cost == null ? null : Number(l.unit_cost);
      const currentCost = l.current_cost == null ? null : Number(l.current_cost);
      const unitCost = lineCost ?? currentCost;
      const cost = unitCost == null ? null : Math.round(unitCost * qty);
      const listPrice = Math.max(Number(l.list_price), Number(l.unit_price));
      return {
        id: Number(l.id),
        saleId: id,
        skuId: Number(l.sku_id),
        productId: Number(l.product_id),
        skuCode: String(l.sku_code),
        brand: (l.brand as string) ?? null,
        category: (l.category as string) ?? null,
        product: String(l.product),
        size: String(l.size),
        base: (l.base as string) ?? null,
        colour: l.colour_name ? `${l.colour_name}${l.colour_code && l.colour_chart ? ` (${chartLabel(String(l.colour_chart))} ${l.colour_code})` : ""}` : null,
        qty,
        listPrice,
        unitPrice: Number(l.unit_price),
        tintFee: Number(l.tint_fee),
        lineDiscount: Number(l.discount),
        lineTotal,
        saleDiscountShare: share,
        net,
        // defined so that shelf value − savings − discounts = net exactly, even for part quantities
        savings: Math.round(qty * (listPrice + Number(l.tint_fee))) - Math.round(qty * (Number(l.unit_price) + Number(l.tint_fee))),
        priceRule: (l.price_rule as "bulk" | "deal" | null) ?? null,
        priceNote: (l.price_note as string) ?? null,
        dealId: l.deal_id == null ? null : Number(l.deal_id),
        taxType,
        taxable,
        vat: tax,
        unitCost,
        costSource: lineCost != null ? "sale" : currentCost != null ? "current" : "missing",
        cost,
        profit: cost == null ? null : net - cost,
      };
    });

    const payments: LedgerPayment[] = (paysBySale.get(id) ?? []).map((p) => ({
      method: String(p.method),
      status: String(p.status),
      amount: Number(p.amount),
      tendered: p.tendered == null ? null : Number(p.tendered),
      reference: (p.reference as string) ?? null,
    }));
    const live = payments.filter((p) => p.status !== "failed" && p.status !== "cancelled");
    const fam = (m: string) => (m.startsWith("mpesa") ? "mpesa" : m) as keyof LedgerSale["pay"];
    const pay = { cash: 0, mpesa: 0, card: 0, credit: 0 };
    for (const p of live) pay[fam(p.method)] = (pay[fam(p.method)] ?? 0) + p.amount;
    const paidApplied = live.reduce((a, p) => a + p.amount, 0);
    const tendered = live.reduce((a, p) => a + (p.tendered ?? p.amount), 0);
    const total = Number(r.total);
    const costed = lines.filter((l) => l.cost != null);
    const etims = r.etims_data as { cuId?: string; receiptNo?: number } | null;
    const refund = r.etims_refund as { cuId?: string; receiptNo?: number } | null;
    const soldAt = new Date(iso(r.sold_at));
    const voidedAt = r.voided_at ? new Date(iso(r.voided_at)) : null;
    const status = String(r.status);
    return {
      id,
      number: String(r.number),
      channel: r.channel as "pos" | "web",
      status,
      counted: isCounted(status),
      day: dayOf(soldAt),
      soldAt,
      createdAt: new Date(iso(r.created_at)),
      voidedAt,
      voidDay: voidedAt ? dayOf(voidedAt) : null,
      voidNote: voidedAt ? (String(r.note ?? "").match(/Voided: (.*)/)?.[1] ?? null) : null,
      cashier: (r.cashier as string) ?? null,
      terminal: (r.terminal as string) ?? null,
      customerId: r.customer_id == null ? null : Number(r.customer_id),
      customer: (r.customer as string) ?? null,
      customerPin: (r.kra_pin as string) ?? null,
      subtotal: Number(r.subtotal),
      discount,
      total,
      pay,
      paidApplied,
      change: Math.max(0, tendered - total),
      pendingMpesa: live.filter((p) => p.method.startsWith("mpesa") && p.status === "pending").reduce((a, p) => a + p.amount, 0),
      payments,
      stockWarning: Boolean(r.stock_warning),
      etimsStatus: String(r.etims_status),
      etimsInvoiceNo: r.etims_invoice_no == null ? null : Number(r.etims_invoice_no),
      cuInvoice: etims?.cuId ? `${etims.cuId}/${etims.receiptNo}` : null,
      creditNote: refund?.cuId ? `${refund.cuId}/${refund.receiptNo}` : null,
      lines,
      items: lines.reduce((a, l) => a + l.qty, 0),
      listTotal: lines.reduce((a, l) => a + Math.round(l.qty * (l.listPrice + l.tintFee)), 0),
      savings: lines.reduce((a, l) => a + l.savings, 0),
      taxable: r2(lines.reduce((a, l) => a + l.taxable, 0)),
      vat: r2(lines.reduce((a, l) => a + l.vat, 0)),
      cost: costed.reduce((a, l) => a + (l.cost ?? 0), 0),
      profit: costed.reduce((a, l) => a + (l.profit ?? 0), 0),
      costedNet: costed.reduce((a, l) => a + l.net, 0),
      missingCost: lines.length - costed.length,
    };
  });

  const sales = all.filter((x) => x.day >= from && x.day <= to);
  const voidedFromEarlier = all.filter((x) => x.day < from && x.voidDay && x.voidDay >= from && x.voidDay <= to);
  const fingerprint = createHash("sha256")
    .update(
      JSON.stringify(
        all.map((x) => [x.id, x.number, x.status, x.total, x.discount, x.day, x.voidDay, x.etimsInvoiceNo, x.payments.map((p) => [p.method, p.status, p.amount]), x.lines.map((l) => [l.id, l.qty, l.net, l.taxType, l.vat])]),
      ),
    )
    .digest("hex");

  return { from, to, sales, voidedFromEarlier, openWebOrders: open?.n ?? 0, generatedAt: new Date(), vatRegistered, etimsMode: mode, fingerprint };
}

/* ------------------------------------------------------------------ */
/* Totals                                                              */
/* ------------------------------------------------------------------ */

export type Totals = {
  receipts: number;
  items: number;
  listTotal: number;
  savings: number;
  discounts: number;
  net: number;
  taxable: number;
  vat: number;
  /** by tax code: VAT-inclusive total, taxable value, VAT */
  byTax: Record<TaxType, { total: number; taxable: number; vat: number }>;
  cash: number;
  mpesa: number;
  card: number;
  credit: number;
  cost: number;
  profit: number;
  costedNet: number;
  missingCost: number;
  voids: number;
  voidsValue: number;
};

/**
 * Whether a sale belongs in a period that ended on `periodEnd` as it stood then: counted now, or
 * voided only after the period closed (it was a valid invoice when the period was reported; the void
 * appears as a credit note in the later period).
 */
export const countsAsFiled = (x: LedgerSale, periodEnd: string) =>
  x.counted || (x.voidDay != null && x.voidDay > periodEnd && (x.channel === "pos" || x.etimsInvoiceNo != null));

export function totalsOf(sales: LedgerSale[], include: (x: LedgerSale) => boolean = (x) => x.counted): Totals {
  const counted = sales.filter(include);
  const byTax = Object.fromEntries((Object.keys(TAX_TYPES) as TaxType[]).map((t) => [t, { total: 0, taxable: 0, vat: 0 }])) as Totals["byTax"];
  for (const x of counted)
    for (const l of x.lines) {
      const b = byTax[l.taxType];
      b.total += l.net;
      b.taxable = r2(b.taxable + l.taxable);
      b.vat = r2(b.vat + l.vat);
    }
  const sum = (f: (x: LedgerSale) => number) => counted.reduce((a, x) => a + f(x), 0);
  const voided = sales.filter((x) => !include(x));
  return {
    receipts: counted.length,
    items: sum((x) => x.items),
    listTotal: sum((x) => x.listTotal),
    savings: sum((x) => x.savings),
    discounts: sum((x) => x.discount + x.lines.reduce((a, l) => a + l.lineDiscount, 0)),
    net: sum((x) => x.total),
    taxable: r2(sum((x) => x.taxable)),
    vat: r2(sum((x) => x.vat)),
    byTax,
    cash: sum((x) => x.pay.cash),
    mpesa: sum((x) => x.pay.mpesa),
    card: sum((x) => x.pay.card),
    credit: sum((x) => x.pay.credit),
    cost: sum((x) => x.cost),
    profit: sum((x) => x.profit),
    costedNet: sum((x) => x.costedNet),
    missingCost: sum((x) => x.missingCost),
    voids: voided.length,
    voidsValue: voided.reduce((a, x) => a + x.total, 0),
  };
}

/* ------------------------------------------------------------------ */
/* Integrity checks                                                    */
/* ------------------------------------------------------------------ */

export type Check = { area: string; check: string; result: "PASS" | "WARN" | "FAIL" | "INFO"; detail: string };

/** Each check states what was compared; a report should not be relied on while any check FAILs. */
export async function integrityChecks(l: Ledger): Promise<Check[]> {
  const out: Check[] = [];
  const counted = l.sales.filter((x) => x.counted);
  const add = (area: string, check: string, ok: boolean | "warn" | "info", detail: string) =>
    out.push({ area, check, result: ok === true ? "PASS" : ok === "warn" ? "WARN" : ok === "info" ? "INFO" : "FAIL", detail });
  const kes = (n: number) => `KES ${n.toLocaleString("en-KE", { maximumFractionDigits: 2 })}`;

  // 1. receipts add up
  const lineMismatch = counted.filter((x) => x.lines.reduce((a, y) => a + y.net, 0) !== x.total);
  add("Sales", "Item lines add up to each receipt total", !lineMismatch.length, lineMismatch.length ? `${lineMismatch.length} receipt(s) differ: ${lineMismatch.slice(0, 10).map((x) => x.number).join(", ")}` : `${counted.length} receipts checked`);
  const subMismatch = counted.filter((x) => x.lines.reduce((a, y) => a + y.lineTotal, 0) !== x.subtotal || x.subtotal - x.discount !== x.total);
  add("Sales", "Subtotal − discount = total on every receipt", !subMismatch.length, subMismatch.length ? `${subMismatch.length} receipt(s): ${subMismatch.slice(0, 10).map((x) => x.number).join(", ")}` : "No differences");

  const bridge = counted.filter((x) => x.listTotal - x.savings - x.lines.reduce((a, y) => a + y.lineDiscount, 0) - x.discount !== x.total);
  add("Sales", "Shelf value − deals & bulk savings − discounts = total", !bridge.length, bridge.length ? `${bridge.length} receipt(s): ${bridge.slice(0, 10).map((x) => x.number).join(", ")}` : "Price changes fully explained on every receipt");

  // 2. independent database total
  const [{ n, total }] = (
    await db.execute(sql`
      select count(*)::int n, coalesce(sum(total), 0)::bigint total from sales s
      where s.status in ('completed','fulfilled') and ${nairobiDay(sql`s.sold_at`)} between ${l.from}::date and ${l.to}::date`)
  ).rows as { n: number; total: number }[];
  const ledgerTotal = counted.reduce((a, x) => a + x.total, 0);
  add("Sales", "Report total matches a direct database count", Number(total) === ledgerTotal && Number(n) === counted.length, `Database: ${n} receipts, ${kes(Number(total))} · report: ${counted.length} receipts, ${kes(ledgerTotal)}`);

  // 3. payments
  const payMismatch = counted.filter((x) => x.paidApplied !== x.total);
  add("Payments", "Payments recorded equal each receipt total", !payMismatch.length ? true : "warn", payMismatch.length ? `${payMismatch.length} receipt(s): ${payMismatch.slice(0, 10).map((x) => `${x.number} (paid ${x.paidApplied}, total ${x.total})`).join(", ")}` : "Cash + M-Pesa + card + account = total on every receipt");
  const pending = counted.filter((x) => x.pendingMpesa > 0);
  add("Payments", "M-Pesa codes confirmed by Safaricom", !pending.length ? true : "warn", pending.length ? `${pending.length} receipt(s), ${kes(pending.reduce((a, x) => a + x.pendingMpesa, 0))}, have M-Pesa codes typed by the cashier that Safaricom has not confirmed (Back office → M-Pesa check)` : "All M-Pesa payments confirmed");

  // 4. VAT
  const t = totalsOf(l.sales);
  const vatGap = r2(t.taxable + t.vat - t.net);
  add("VAT", "Taxable value + VAT = VAT-inclusive sales", Math.abs(vatGap) < 0.005, `${kes(t.taxable)} + ${kes(t.vat)} = ${kes(r2(t.taxable + t.vat))}; sales ${kes(t.net)}`);

  // 5. receipt numbers
  // every number issued in the period, whatever became of the sale (open orders, voids…)
  const issued = (
    await db.execute(sql`select number from sales s where ${nairobiDay(sql`s.sold_at`)} between ${l.from}::date and ${l.to}::date`)
  ).rows.map((x) => String((x as { number: string }).number));
  const byPrefix = new Map<string, number[]>();
  for (const number of issued) {
    const m = number.match(/^([A-Z0-9]+)-(\d+)$/);
    if (m) byPrefix.set(m[1], [...(byPrefix.get(m[1]) ?? []), Number(m[2])]);
  }
  for (const [prefix, nums] of byPrefix) {
    const sorted = [...new Set(nums)].sort((a, b) => a - b);
    const missing: number[] = [];
    for (let i = 1; i < sorted.length; i++) for (let k = sorted[i - 1] + 1; k < sorted[i] && missing.length < 50; k++) missing.push(k);
    const label = prefix === "WEB" ? "Web order numbers" : `Till ${prefix} receipt numbers`;
    add(
      "Numbering",
      `${label} run without gaps`,
      !missing.length ? true : "warn",
      missing.length
        ? `${missing.length}${missing.length === 50 ? "+" : ""} number(s) not used between ${prefix}-${sorted[0]} and ${prefix}-${sorted.at(-1)}: ${missing.slice(0, 15).map((k) => `${prefix}-${String(k).padStart(6, "0")}`).join(", ")}. A gap is normal when a sale was refused (e.g. M-Pesa not confirmed); anything else should be explained.`
        : `${prefix}-${String(sorted[0]).padStart(6, "0")} to ${prefix}-${String(sorted.at(-1)).padStart(6, "0")}, ${sorted.length} receipts`,
    );
  }
  const clashes = issued.filter((n) => /^[A-Z0-9]+-\d+-[0-9A-F]{4}$/.test(n));
  if (clashes.length) add("Numbering", "No duplicate receipt numbers from offline tills", "warn", `${clashes.length} receipt(s) were renumbered because two tills used the same number: ${clashes.join(", ")}`);

  // 6. eTIMS
  if (l.etimsMode !== "off") {
    const unsigned = counted.filter((x) => x.etimsStatus !== "signed");
    add("KRA eTIMS", "Every counted sale has a KRA-signed invoice", !unsigned.length, unsigned.length ? `${unsigned.length} sale(s) not signed: ${unsigned.slice(0, 15).map((x) => `${x.number} (${x.etimsStatus})`).join(", ")}. Retry from Back office → KRA eTIMS.` : `${counted.length} invoices signed`);
    const inv = l.sales.map((x) => x.etimsInvoiceNo).filter((x): x is number => x != null).sort((a, b) => a - b);
    const gaps: number[] = [];
    for (let i = 1; i < inv.length; i++) for (let k = inv[i - 1] + 1; k < inv[i] && gaps.length < 30; k++) gaps.push(k);
    add("KRA eTIMS", "Invoice numbers sent to KRA are sequential", !gaps.length ? true : "warn", gaps.length ? `Numbers ${gaps.slice(0, 15).join(", ")} fall between this period's invoices (used by credit notes, or by sales in other periods)` : inv.length ? `${inv[0]} to ${inv.at(-1)}` : "No invoices");
    const noCredit = [...l.sales, ...l.voidedFromEarlier].filter((x) => !x.counted && x.etimsStatus === "signed" && !x.creditNote);
    add("KRA eTIMS", "Voided signed sales have a credit note", !noCredit.length, noCredit.length ? `${noCredit.length} voided sale(s) without a KRA credit note: ${noCredit.map((x) => x.number).join(", ")}` : "All voids reversed with KRA");
    if (l.etimsMode === "test") add("KRA eTIMS", "Connected to KRA live", "warn", "eTIMS is in TEST mode: signatures are simulated and not valid tax invoices.");
  } else {
    add("KRA eTIMS", "KRA eTIMS signing", "warn", "eTIMS is switched off: sales are not being reported to KRA by this system.");
  }

  // 7. information
  const late = counted.filter((x) => x.createdAt.getTime() - x.soldAt.getTime() > 3600_000);
  if (late.length) add("Sales", "Offline sales synced late", "info", `${late.length} sale(s) were made offline and reached the server more than an hour later; they are reported on the day they were made: ${late.slice(0, 10).map((x) => x.number).join(", ")}`);
  if (t.missingCost) add("Profit", "Every item has a buying price", "warn", `${t.missingCost} line(s) have no buying price, so profit leaves them out (tax figures are not affected)`);
  const neg = counted.filter((x) => x.stockWarning);
  if (neg.length) add("Stock", "Sales never pushed stock below zero", "warn", `${neg.length} sale(s) sold more than the system showed in stock: ${neg.slice(0, 10).map((x) => x.number).join(", ")}. Check at the next stock take.`);
  if (l.voidedFromEarlier.length)
    add("Voids", "Earlier sales voided in this period", "info", `${l.voidedFromEarlier.length} sale(s) from before this period were voided in it (credit notes ${kes(l.voidedFromEarlier.reduce((a, x) => a + x.total, 0))}): ${l.voidedFromEarlier.map((x) => `${x.number} of ${x.day}`).join(", ")}`);
  if (l.openWebOrders) add("Sales", "Web orders still open", "info", `${l.openWebOrders} web order(s) placed in this period are not yet collected or delivered, so they are not sales yet`);
  return out;
}

export const METHOD_FAMILY = { cash: "Cash", mpesa: "M-Pesa", card: "Card", credit: "On account" } as const;
