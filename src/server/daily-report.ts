import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { integrityChecks, loadLedger, totalsOf, type Check, type Ledger, type LedgerLine, type LedgerSale, type Totals } from "./ledger";
import { BRAND } from "@brand/brand";

/**
 * Everything in the daily sales report for one Nairobi calendar day. Built on the same ledger as the
 * monthly and annual reports, so a day here always matches that day in the annual workbook.
 * Used by the Reports page and the Excel download.
 */

export type ReportLine = LedgerLine & { sale: LedgerSale };
export type ProductRow = { brand: string | null; category: string | null; product: string; size: string; base: string | null; qty: number; net: number; cost: number; profit: number; missingCost: boolean; savings: number };
export type GroupRow = { name: string; receipts: number; qty: number; net: number; cost: number; profit: number; costedNet: number };

export type DailyReport = {
  date: string;
  location: string;
  generatedAt: Date;
  ledger: Ledger;
  totals: Totals;
  checks: Check[];
  /** counted receipts, in time order */
  receiptsList: LedgerSale[];
  lines: ReportLine[];
  products: ProductRow[];
  categories: GroupRow[];
  brands: GroupRow[];
  cashiers: (GroupRow & { avg: number })[];
  hours: { hour: number; receipts: number; net: number }[];
  deals: { name: string; dealId: number | null; rule: string; lines: number; qty: number; net: number; savings: number }[];
  compare: { label: string; date: string; net: number; receipts: number; profit: number }[];
  receipts: number;
  itemsSold: number;
  gross: number;
  discounts: number;
  net: number;
  cost: number;
  profit: number;
  costedNet: number;
  missingCostLines: number;
  missingCostSkus: { skuId: number; productId: number; label: string }[];
  takings: { method: string; label: string; count: number; amount: number }[];
  repayments: { customer: string; customerId: number; method: string | null; reference: string | null; amount: number; at: Date }[];
  creditGiven: { customer: string; customerId: number; receipt: string; amount: number; at: Date }[];
  outstanding: { customer: string; customerId: number; phone: string | null; balance: number; limit: number }[];
  voided: LedgerSale[];
  voidedFromEarlier: LedgerSale[];
  webOpen: number;
};

export const METHOD_LABEL: Record<string, string> = {
  cash: "Cash",
  mpesa_stk: "M-Pesa (phone prompt)",
  mpesa_manual: "M-Pesa (till code)",
  card: "Card",
  credit: "On account (credit)",
};

const rows = async <T,>(q: ReturnType<typeof sql>) => (await db.execute(q)).rows as T[];
const shift = (iso: string, days: number) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

function group(lines: ReportLine[], key: (l: ReportLine) => string): GroupRow[] {
  const m = new Map<string, GroupRow & { ids: Set<string> }>();
  for (const l of lines) {
    const k = key(l);
    const g = m.get(k) ?? { name: k, receipts: 0, qty: 0, net: 0, cost: 0, profit: 0, costedNet: 0, ids: new Set<string>() };
    g.ids.add(l.saleId);
    g.qty += l.qty;
    g.net += l.net;
    if (l.cost != null) {
      g.cost += l.cost;
      g.profit += l.profit ?? 0;
      g.costedNet += l.net;
    }
    m.set(k, g);
  }
  return [...m.values()].map(({ ids, ...g }) => ({ ...g, receipts: ids.size })).sort((a, b) => b.net - a.net);
}

export async function getDailyReport(date: string): Promise<DailyReport> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("Date must be YYYY-MM-DD");
  const ledger = await loadLedger(date, date);
  const counted = ledger.sales.filter((x) => x.counted);
  const lines: ReportLine[] = counted.flatMap((sale) => sale.lines.map((l) => ({ ...l, sale })));
  const totals = totalsOf(ledger.sales);

  const [payRows, repayRows, creditRows, outRows, [loc], compareRows, checks] = await Promise.all([
    rows<{ method: string; count: number; amount: number }>(sql`
      select pm.method::text method, count(distinct s.id)::int count, sum(pm.amount)::int amount
      from payments pm join sales s on s.id = pm.sale_id
      where (s.sold_at at time zone 'Africa/Nairobi')::date = ${date}::date and s.status in ('completed','fulfilled') and pm.status not in ('failed','cancelled')
      group by pm.method`),
    rows<{ customer: string; customer_id: number; method: string | null; reference: string | null; amount: number; created_at: Date }>(sql`
      select c.name customer, c.id customer_id, l.method, l.reference, (-l.amount)::int amount, l.created_at
      from customer_ledger l join customers c on c.id = l.customer_id
      where l.kind = 'payment' and (l.created_at at time zone 'Africa/Nairobi')::date = ${date}::date
      order by l.created_at`),
    rows<{ customer: string; customer_id: number; number: string; amount: number; created_at: Date }>(sql`
      select c.name customer, c.id customer_id, s.number, l.amount::int amount, l.created_at
      from customer_ledger l join customers c on c.id = l.customer_id join sales s on s.id = l.sale_id
      where l.kind = 'charge' and (s.sold_at at time zone 'Africa/Nairobi')::date = ${date}::date
      order by l.created_at`),
    rows<{ customer: string; customer_id: number; phone: string | null; balance: number; credit_limit: number }>(sql`
      select c.name customer, c.id customer_id, c.phone, sum(l.amount)::int balance, c.credit_limit
      from customer_ledger l join customers c on c.id = l.customer_id
      where (l.created_at at time zone 'Africa/Nairobi')::date <= ${date}::date
      group by c.id having sum(l.amount) > 0
      order by 4 desc`),
    rows<{ name: string }>(sql`select name from locations where is_web_fulfilment limit 1`),
    Promise.all([shift(date, -1), shift(date, -7)].map(async (d) => ({ day: d, ...totalsOf((await loadLedger(d, d)).sales) }))),
    integrityChecks(ledger),
  ]);

  const products = new Map<string, ProductRow>();
  for (const l of lines) {
    const p = products.get(l.skuCode) ?? { brand: l.brand, category: l.category, product: l.product, size: l.size, base: l.base, qty: 0, net: 0, cost: 0, profit: 0, missingCost: false, savings: 0 };
    p.qty += l.qty;
    p.net += l.net;
    p.savings += l.savings;
    if (l.cost == null) p.missingCost = true;
    else {
      p.cost += l.cost;
      p.profit += l.profit ?? 0;
    }
    products.set(l.skuCode, p);
  }

  const hours = Array.from({ length: 24 }, (_, h) => ({ hour: h, receipts: 0, net: 0 }));
  for (const x of counted) {
    const h = Number(new Date(x.soldAt.getTime() + 3 * 3600_000).toISOString().slice(11, 13));
    hours[h].receipts++;
    hours[h].net += x.total;
  }
  const firstHour = Math.min(7, ...hours.filter((h) => h.receipts).map((h) => h.hour));
  const lastHour = Math.max(18, ...hours.filter((h) => h.receipts).map((h) => h.hour));

  const dealMap = new Map<string, DailyReport["deals"][number]>();
  for (const l of lines.filter((y) => y.priceRule)) {
    const k = l.priceRule === "deal" ? `d${l.dealId}|${l.priceNote}` : "bulk";
    const d = dealMap.get(k) ?? { name: l.priceRule === "deal" ? (l.priceNote ?? "Deal").split(" · ")[0] : "Bulk prices", dealId: l.dealId, rule: l.priceRule === "deal" ? (l.priceNote ?? "").split(" · ").slice(1).join(" · ") : "quantity price breaks", lines: 0, qty: 0, net: 0, savings: 0 };
    d.lines++;
    d.qty += l.qty;
    d.net += l.net;
    d.savings += l.savings;
    dealMap.set(k, d);
  }

  const missing = lines.filter((l) => l.costSource === "missing");
  const order = ["cash", "mpesa_stk", "mpesa_manual", "card", "credit"];
  const cmp = (d: string) => compareRows.find((r) => r.day === d);
  // compareRows carry full totals; "receipts" etc. read straight off them
  const weekday = new Date(`${shift(date, -7)}T12:00:00+03:00`).toLocaleDateString("en-KE", { weekday: "long" });

  return {
    date,
    location: loc?.name ?? BRAND.name,
    generatedAt: ledger.generatedAt,
    ledger,
    totals,
    checks,
    receiptsList: counted,
    lines,
    products: [...products.values()].sort((a, b) => b.profit - a.profit || b.net - a.net),
    categories: group(lines, (l) => l.category ?? "Uncategorised"),
    brands: group(lines, (l) => l.brand ?? "No brand"),
    cashiers: group(lines, (l) => (l.sale.channel === "web" ? "Website" : (l.sale.cashier ?? "Unknown"))).map((g) => ({ ...g, avg: g.receipts ? Math.round(g.net / g.receipts) : 0 })),
    hours: hours.filter((h) => h.hour >= firstHour && h.hour <= lastHour),
    deals: [...dealMap.values()].sort((a, b) => b.net - a.net),
    compare: [
      { label: "Yesterday", date: shift(date, -1), net: cmp(shift(date, -1))?.net ?? 0, receipts: cmp(shift(date, -1))?.receipts ?? 0, profit: cmp(shift(date, -1))?.profit ?? 0 },
      { label: `Last ${weekday}`, date: shift(date, -7), net: cmp(shift(date, -7))?.net ?? 0, receipts: cmp(shift(date, -7))?.receipts ?? 0, profit: cmp(shift(date, -7))?.profit ?? 0 },
    ],
    receipts: totals.receipts,
    itemsSold: totals.items,
    gross: totals.listTotal,
    discounts: totals.discounts,
    net: totals.net,
    cost: totals.cost,
    profit: totals.profit,
    costedNet: totals.costedNet,
    missingCostLines: missing.length,
    missingCostSkus: [...new Map(missing.map((l) => [l.skuId, { skuId: l.skuId, productId: l.productId, label: `${l.product} · ${l.size}${l.base ? ` · ${l.base}` : ""}` }])).values()],
    takings: order
      .map((m) => {
        const r = payRows.find((p) => p.method === m);
        return { method: m, label: METHOD_LABEL[m], count: r?.count ?? 0, amount: r?.amount ?? 0 };
      })
      .filter((t) => t.amount > 0 || t.method !== "credit"),
    repayments: repayRows.map((r) => ({ customer: r.customer, customerId: r.customer_id, method: r.method, reference: r.reference, amount: r.amount, at: new Date(r.created_at) })),
    creditGiven: creditRows.map((r) => ({ customer: r.customer, customerId: r.customer_id, receipt: r.number, amount: r.amount, at: new Date(r.created_at) })),
    outstanding: outRows.map((r) => ({ customer: r.customer, customerId: r.customer_id, phone: r.phone, balance: r.balance, limit: r.credit_limit })),
    voided: ledger.sales.filter((x) => !x.counted),
    voidedFromEarlier: ledger.voidedFromEarlier,
    webOpen: ledger.openWebOrders,
  };
}
