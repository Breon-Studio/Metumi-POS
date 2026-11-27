import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";

/**
 * Everything in the daily sales report, for one calendar day in Nairobi time.
 * Used by the Reports page preview and the Excel download, so both always agree.
 *
 * Revenue is net of discounts: a sale-level discount is spread over its lines in proportion
 * to each line's value. Cost uses the buying price recorded on the line when it was sold,
 * falling back to the product's current buying price for older sales.
 */

export type ReportLine = {
  soldAt: Date;
  receipt: string;
  saleId: string;
  channel: "pos" | "web";
  cashier: string | null;
  customer: string | null;
  brand: string | null;
  category: string | null;
  product: string;
  size: string;
  base: string | null;
  colour: string | null;
  skuCode: string;
  qty: number;
  unitPrice: number;
  tintFee: number;
  discount: number;
  net: number;
  unitCost: number | null;
  costSource: "sale" | "current" | "missing";
  cost: number | null;
  profit: number | null;
  paidBy: string;
};

export type ProductRow = {
  brand: string | null;
  product: string;
  size: string;
  base: string | null;
  qty: number;
  net: number;
  cost: number;
  profit: number;
  missingCost: boolean;
};

export type DailyReport = {
  date: string;
  location: string;
  generatedAt: Date;
  lines: ReportLine[];
  products: ProductRow[];
  receipts: number;
  itemsSold: number;
  gross: number;
  discounts: number;
  net: number;
  cost: number;
  profit: number;
  /** net sales of lines that have a buying price, i.e. what profit is measured against */
  costedNet: number;
  missingCostLines: number;
  missingCostSkus: { skuId: number; productId: number; label: string }[];
  takings: { method: string; label: string; count: number; amount: number }[];
  repayments: { customer: string; customerId: number; method: string | null; reference: string | null; amount: number; at: Date }[];
  creditGiven: { customer: string; customerId: number; receipt: string; amount: number; at: Date }[];
  outstanding: { customer: string; customerId: number; phone: string | null; balance: number; limit: number }[];
  voided: { receipt: string; total: number; note: string | null }[];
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

export async function getDailyReport(date: string): Promise<DailyReport> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("Date must be YYYY-MM-DD");
  const day = sql`(s.sold_at at time zone 'Africa/Nairobi')::date = ${date}::date`;
  const counted = sql`s.status in ('completed','confirmed','fulfilled')`;

  const [lineRows, payRows, repayRows, creditRows, outRows, voidRows, [loc], [webOpen]] = await Promise.all([
    rows<Record<string, unknown>>(sql`
      select s.id sale_id, s.number, s.channel, s.sold_at, s.subtotal, s.discount sale_discount,
             u.name cashier, coalesce(c.name, s.customer_name) customer,
             coalesce(br.display_name, br.name) brand, cat.name category, p.name product, p.id product_id,
             k.id sku_id, k.label size, k.code sku_code, b.name base,
             l.colour_name, l.colour_code, l.colour_chart, l.qty::float qty, l.unit_price, l.tint_fee, l.discount, l.line_total,
             l.unit_cost line_cost, k.cost current_cost,
             (select string_agg(distinct pm.method::text, '+') from payments pm where pm.sale_id = s.id) methods
      from sale_lines l
      join sales s on s.id = l.sale_id
      join skus k on k.id = l.sku_id
      join products p on p.id = k.product_id
      left join product_bases b on b.id = k.base_id
      left join brands br on br.id = p.brand_id
      left join categories cat on cat.id = p.category_id
      left join users u on u.id = s.cashier_id
      left join customers c on c.id = s.customer_id
      where ${day} and ${counted}
      order by s.sold_at, s.number, l.id`),
    rows<{ method: string; count: number; amount: number }>(sql`
      select pm.method::text method, count(distinct s.id)::int count, sum(pm.amount)::int amount
      from payments pm join sales s on s.id = pm.sale_id
      where ${day} and ${counted} and pm.status <> 'failed'
      group by pm.method`),
    rows<{ customer: string; customer_id: number; method: string | null; reference: string | null; amount: number; created_at: Date }>(sql`
      select c.name customer, c.id customer_id, l.method, l.reference, (-l.amount)::int amount, l.created_at
      from customer_ledger l join customers c on c.id = l.customer_id
      where l.kind = 'payment' and (l.created_at at time zone 'Africa/Nairobi')::date = ${date}::date
      order by l.created_at`),
    rows<{ customer: string; customer_id: number; number: string; amount: number; created_at: Date }>(sql`
      select c.name customer, c.id customer_id, s.number, l.amount::int amount, l.created_at
      from customer_ledger l join customers c on c.id = l.customer_id join sales s on s.id = l.sale_id
      where l.kind = 'charge' and ${day}
      order by l.created_at`),
    rows<{ customer: string; customer_id: number; phone: string | null; balance: number; credit_limit: number }>(sql`
      select c.name customer, c.id customer_id, c.phone, sum(l.amount)::int balance, c.credit_limit
      from customer_ledger l join customers c on c.id = l.customer_id
      where (l.created_at at time zone 'Africa/Nairobi')::date <= ${date}::date
      group by c.id having sum(l.amount) > 0
      order by 4 desc`),
    rows<{ number: string; total: number; note: string | null }>(sql`
      select s.number, s.total, s.note from sales s where ${day} and s.status in ('voided','cancelled') order by s.sold_at`),
    rows<{ name: string }>(sql`select name from locations where is_web_fulfilment limit 1`),
    rows<{ n: number }>(sql`select count(*)::int n from sales s where ${day} and s.status = 'open'`),
  ]);

  const lines: ReportLine[] = lineRows.map((r) => {
    const lineTotal = Number(r.line_total);
    const subtotal = Number(r.subtotal) || 1;
    const share = Math.round((Number(r.sale_discount) * lineTotal) / subtotal);
    const net = lineTotal - share;
    const qty = Number(r.qty);
    const lineCost = r.line_cost == null ? null : Number(r.line_cost);
    const currentCost = r.current_cost == null ? null : Number(r.current_cost);
    const unitCost = lineCost ?? currentCost;
    const cost = unitCost == null ? null : Math.round(unitCost * qty);
    const colour = r.colour_name ? `${r.colour_name}${r.colour_code && r.colour_chart ? ` (${r.colour_chart === "crown" ? "Crown" : "DuraCoat"} ${r.colour_code})` : ""}` : null;
    return {
      soldAt: new Date(r.sold_at as string),
      receipt: String(r.number),
      saleId: String(r.sale_id),
      channel: r.channel as "pos" | "web",
      cashier: (r.cashier as string) ?? null,
      customer: (r.customer as string) ?? null,
      brand: (r.brand as string) ?? null,
      category: (r.category as string) ?? null,
      product: String(r.product),
      size: String(r.size),
      base: (r.base as string) ?? null,
      colour,
      skuCode: String(r.sku_code),
      qty,
      unitPrice: Number(r.unit_price),
      tintFee: Number(r.tint_fee),
      discount: Number(r.discount) + share,
      net,
      unitCost,
      costSource: lineCost != null ? "sale" : currentCost != null ? "current" : "missing",
      cost,
      profit: cost == null ? null : net - cost,
      paidBy: String(r.methods ?? "")
        .split("+")
        .filter(Boolean)
        .map((m) => METHOD_LABEL[m]?.replace(/ \(.*\)/, "") ?? m)
        .join(" + "),
      // carried for the missing-cost list
      ...({ _skuId: Number(r.sku_id), _productId: Number(r.product_id) } as object),
    } as ReportLine;
  });

  // by product (SKU)
  const byKey = new Map<string, ProductRow>();
  for (const l of lines) {
    const key = l.skuCode;
    const p = byKey.get(key) ?? { brand: l.brand, product: l.product, size: l.size, base: l.base, qty: 0, net: 0, cost: 0, profit: 0, missingCost: false };
    p.qty += l.qty;
    p.net += l.net;
    if (l.cost == null) p.missingCost = true;
    else {
      p.cost += l.cost;
      p.profit += l.profit ?? 0;
    }
    byKey.set(key, p);
  }
  const products = [...byKey.values()].sort((a, b) => b.profit - a.profit || b.net - a.net);

  const missing = lines.filter((l) => l.costSource === "missing") as (ReportLine & { _skuId: number; _productId: number })[];
  const missingCostSkus = [...new Map(missing.map((l) => [l._skuId, { skuId: l._skuId, productId: l._productId, label: `${l.product} · ${l.size}${l.base ? ` · ${l.base}` : ""}` }])).values()];

  const costed = lines.filter((l) => l.cost != null);
  const order = ["cash", "mpesa_stk", "mpesa_manual", "card", "credit"];
  const takings = order
    .map((m) => {
      const r = payRows.find((p) => p.method === m);
      return { method: m, label: METHOD_LABEL[m], count: r?.count ?? 0, amount: r?.amount ?? 0 };
    })
    .filter((t) => t.amount > 0 || t.method !== "credit");

  return {
    date,
    location: loc?.name ?? "Metumi Paints Centre",
    generatedAt: new Date(),
    lines,
    products,
    receipts: new Set(lines.map((l) => l.saleId)).size,
    itemsSold: lines.reduce((a, l) => a + l.qty, 0),
    gross: lines.reduce((a, l) => a + l.net + l.discount, 0),
    discounts: lines.reduce((a, l) => a + l.discount, 0),
    net: lines.reduce((a, l) => a + l.net, 0),
    cost: costed.reduce((a, l) => a + (l.cost ?? 0), 0),
    profit: costed.reduce((a, l) => a + (l.profit ?? 0), 0),
    costedNet: costed.reduce((a, l) => a + l.net, 0),
    missingCostLines: missing.length,
    missingCostSkus,
    takings,
    repayments: repayRows.map((r) => ({ customer: r.customer, customerId: r.customer_id, method: r.method, reference: r.reference, amount: r.amount, at: new Date(r.created_at) })),
    creditGiven: creditRows.map((r) => ({ customer: r.customer, customerId: r.customer_id, receipt: r.number, amount: r.amount, at: new Date(r.created_at) })),
    outstanding: outRows.map((r) => ({ customer: r.customer, customerId: r.customer_id, phone: r.phone, balance: r.balance, limit: r.credit_limit })),
    voided: voidRows.map((v) => ({ receipt: v.number, total: v.total, note: v.note })),
    webOpen: webOpen?.n ?? 0,
  };
}
