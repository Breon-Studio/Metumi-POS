/**
 * Demo data: a realistic ~6 weeks of trading so the system can be seen working.
 *
 *   DEMO_DATA=load  → load once (skipped if already loaded). Wipes existing sales/stock/customers first.
 *   DEMO_DATA=reload → replace loaded demo data with a fresh set ending today (only while demo data is loaded).
 *   DEMO_DATA=clear → remove all demo data (sales, stock, customers, buying prices, demo staff).
 *   (unset)         → do nothing. Runs on every Vercel build, so set the variable on the project.
 *
 * Locally:  npx tsx --env-file=.env.local scripts/demo-data.ts load|clear
 *
 * Everything here is invented for demonstration: customers, phone numbers, M-Pesa codes,
 * buying prices and sales. A banner in the till and back office says so while it is loaded.
 */
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { db, pool, schema as s } from "../src/db";
import { suggestTier } from "../src/lib/tint";
import { hashSecret } from "../src/lib/auth-crypto";
import { priceLines, type DealRule, type PriceTier } from "../src/lib/pricing";
// server modules need: tsx --conditions=react-server (see package.json)
import { postTake, recordCount, startTake, takeLines } from "../src/server/stock-take";

const DAYS = 42;
const MARKER = "demo_data";
const DEMO_STAFF = [
  { username: "beatrice", name: "Beatrice Atieno", pin: "2468" },
  { username: "collins", name: "Collins Kiprop", pin: "1357" },
];

/* ------------------------------------------------------------------ */
/* deterministic randomness                                            */
/* ------------------------------------------------------------------ */
let seed = 20261127;
const rand = () => {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const int = (a: number, b: number) => a + Math.floor(rand() * (b - a + 1));
const chance = (p: number) => rand() < p;
const pick = <T,>(xs: T[]): T => xs[Math.floor(rand() * xs.length)];
function weighted<T>(xs: T[], w: (x: T) => number): T {
  const total = xs.reduce((a, x) => a + w(x), 0);
  let r = rand() * total;
  for (const x of xs) {
    r -= w(x);
    if (r <= 0) return x;
  }
  return xs[xs.length - 1];
}
const roundTo = (n: number, step: number) => Math.round(n / step) * step;

/* ------------------------------------------------------------------ */
/* time (Nairobi, UTC+3, no DST)                                       */
/* ------------------------------------------------------------------ */
const EAT = 3 * 3600_000;
const now = new Date();
const todayEat = new Date(now.getTime() + EAT);
const dayStartUtc = (offset: number) =>
  new Date(Date.UTC(todayEat.getUTCFullYear(), todayEat.getUTCMonth(), todayEat.getUTCDate() + offset) - EAT);
const at = (offset: number, hour: number, minute: number) => new Date(dayStartUtc(offset).getTime() + (hour * 60 + minute) * 60_000);
const weekday = (offset: number) => new Date(dayStartUtc(offset).getTime() + EAT).getUTCDay(); // 0 = Sunday

/* ------------------------------------------------------------------ */
/* invented people                                                     */
/* ------------------------------------------------------------------ */
type DemoCustomer = {
  name: string;
  company?: string;
  kind: "contractor" | "painter" | "home";
  pays: "mpesa" | "cash" | "card" | "credit";
  creditLimit?: number;
  freq: number; // relative visit frequency
  id?: number;
  phone?: string;
  /** keeps a debt unpaid so the credit tracker shows ageing */
  neverRepays?: boolean;
  openingBalance?: number;
};
const CUSTOMERS: DemoCustomer[] = [
  { name: "Joseph Kamau", company: "Kamau Builders", kind: "contractor", pays: "credit", creditLimit: 150000, freq: 9 },
  { name: "Esther Wanjiku", company: "Wanjiku Interiors", kind: "contractor", pays: "credit", creditLimit: 80000, freq: 7 },
  { name: "Brian Otieno", company: "Otieno & Sons Construction", kind: "contractor", pays: "credit", creditLimit: 60000, freq: 6 },
  { name: "Samuel Kiptoo", company: "Rift Valley Contractors", kind: "contractor", pays: "credit", creditLimit: 50000, freq: 5 },
  { name: "Faith Achieng", company: "Hilltop Apartments", kind: "contractor", pays: "credit", creditLimit: 40000, freq: 2, neverRepays: true, openingBalance: 18500 },
  { name: "David Mwangi", company: "Mwangi Painters", kind: "contractor", pays: "mpesa", freq: 6 },
  { name: "John Mutua", kind: "painter", pays: "mpesa", freq: 5 },
  { name: "Peter Njoroge", kind: "painter", pays: "cash", freq: 4 },
  { name: "Kevin Ouma", kind: "painter", pays: "mpesa", freq: 4 },
  { name: "Moses Wekesa", kind: "painter", pays: "cash", freq: 3 },
  { name: "Daniel Kiprono", kind: "painter", pays: "mpesa", creditLimit: 15000, freq: 3 },
  { name: "Mary Wanjiru", kind: "home", pays: "mpesa", freq: 2 },
  { name: "Grace Muthoni", kind: "home", pays: "card", freq: 1.5 },
  { name: "Ann Atieno", kind: "home", pays: "mpesa", freq: 1.5 },
  { name: "Lucy Nyambura", kind: "home", pays: "mpesa", freq: 1 },
  { name: "James Karanja", kind: "home", pays: "cash", freq: 1 },
  { name: "Francis Odhiambo", kind: "home", pays: "mpesa", freq: 1 },
  { name: "Ruth Chebet", kind: "home", pays: "card", freq: 1 },
  { name: "Alice Njeri", kind: "home", pays: "mpesa", freq: 1 },
  { name: "Mercy Akinyi", kind: "home", pays: "mpesa", freq: 0.8 },
  { name: "Paul Kariuki", kind: "home", pays: "cash", freq: 0.8 },
  { name: "Stephen Maina", kind: "home", pays: "mpesa", freq: 0.8 },
  { name: "Catherine Wairimu", kind: "home", pays: "card", freq: 0.6 },
  { name: "Dennis Omondi", kind: "home", pays: "mpesa", freq: 0.6 },
];
const WEB_BUYERS = ["Irene Kendi", "Victor Mbugua", "Nancy Wambui", "Tom Kibet", "Joyce Nduta", "Eric Onyango"];

const usedPhones = new Set<string>();
const newPhone = () => {
  for (;;) {
    const p = `2547${int(0, 9)}${int(0, 9)}${String(int(0, 999999)).padStart(6, "0")}`;
    if (!usedPhones.has(p)) {
      usedPhones.add(p);
      return p;
    }
  }
};
const usedCodes = new Set<string>();
const mpesaCode = (d: Date) => {
  // M-Pesa codes start with a year/month letter pair, then 8 alphanumerics
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  const pre = `T${letters[d.getUTCMonth() + 1]}`;
  for (;;) {
    let c = pre;
    for (let i = 0; i < 8; i++) c += "0123456789ABCDEFGHJKLMNPQRSTUVWXYZ"[int(0, 33)];
    if (!usedCodes.has(c)) {
      usedCodes.add(c);
      return c;
    }
  }
};

/* ------------------------------------------------------------------ */
/* catalogue                                                           */
/* ------------------------------------------------------------------ */
type Sku = {
  id: number;
  productId: number;
  brandId: number | null;
  categoryId: number | null;
  product: string;
  brand: string;
  category: string;
  tintMode: string;
  chart: string | null;
  label: string;
  packUnit: string | null;
  baseId: number | null;
  baseName: string | null;
  baseTier: number;
  sellUntinted: boolean;
  multiBase: boolean;
  price: number;
  tintFee: number;
  allowFraction: boolean;
  cost: number;
  reorder: number;
  weight: number;
};

function productWeight(name: string, category: string): number {
  const n = name.toLowerCase();
  if (/covermatt/.test(n)) return 10;
  if (/vinyl silk|silk vinyl/.test(n)) return 8;
  if (/vinyl matt/.test(n)) return 7;
  if (/superfast/.test(n)) return 6;
  if (/brush/.test(n)) return 6;
  if (/roller|masking/.test(n)) return 5;
  if (/silicon|ultraguard|rainshield/.test(n)) return 4;
  if (/gloss|glow|eggshell/.test(n)) return 4;
  if (/thinner|spirit|turpentine/.test(n)) return 4;
  if (/undercoat|sealer|primer/.test(n)) return 3;
  if (/skimcoat|walplast|filler|ruff/.test(n)) return 3;
  if (/varnish|sanding|timberex/.test(n)) return 2;
  if (category === "Accessories & Tools") return 2;
  return 1;
}
function sizeWeight(label: string, contractor: boolean): number {
  if (label === "20L") return contractor ? 6 : 1.2;
  if (label === "4L") return contractor ? 3 : 5;
  if (label === "1L") return contractor ? 1 : 4;
  return 2;
}
function costFactor(category: string, label: string): number {
  if (category === "Accessories & Tools" || category === "Adhesives & Grouts") return 0.58 + rand() * 0.08;
  if (category === "Thinners & Solvents") return 0.74 + rand() * 0.05;
  return (label === "20L" ? 0.73 : 0.75) + rand() * 0.06;
}

async function loadCatalogue(): Promise<Sku[]> {
  const rows = (
    await db.execute(sql`
      select k.id, k.product_id, p.brand_id, p.category_id, p.name product, coalesce(br.display_name, br.name, '') brand, coalesce(c.name,'') category,
             p.tint_mode, coalesce(p.chart_id, br.chart_id) chart, k.label, k.pack_unit, k.base_id, b.name base_name,
             coalesce(b.tier, 0) base_tier, coalesce(b.sell_untinted, true) sell_untinted,
             (select count(*) from product_bases pb where pb.product_id = p.id) > 1 multi_base,
             k.price, k.tint_fee, k.allow_fraction
      from skus k join products p on p.id = k.product_id
      left join brands br on br.id = p.brand_id left join categories c on c.id = p.category_id
      left join product_bases b on b.id = k.base_id
      where k.active and p.active and k.stock_from_sku_id is null
      order by k.id`)
  ).rows as Record<string, unknown>[];
  return rows.map((r) => {
    const label = String(r.label);
    const category = String(r.category);
    const price = Number(r.price);
    const nonWhiteBase = r.base_name != null && !/white/i.test(String(r.base_name));
    const reorderBase = label === "20L" ? 3 : label === "4L" ? 6 : label === "1L" ? 8 : 5;
    return {
      id: Number(r.id),
      productId: Number(r.product_id),
      brandId: r.brand_id == null ? null : Number(r.brand_id),
      categoryId: r.category_id == null ? null : Number(r.category_id),
      product: String(r.product),
      brand: String(r.brand),
      category,
      tintMode: String(r.tint_mode),
      chart: (r.chart as string) ?? null,
      label,
      packUnit: (r.pack_unit as string) ?? null,
      baseId: r.base_id == null ? null : Number(r.base_id),
      baseName: (r.base_name as string) ?? null,
      baseTier: Number(r.base_tier),
      sellUntinted: Boolean(r.sell_untinted),
      multiBase: Boolean(r.multi_base),
      price,
      tintFee: Number(r.tint_fee),
      allowFraction: Boolean(r.allow_fraction),
      cost: Math.max(10, roundTo(price * costFactor(category, label), price > 2000 ? 50 : 10)),
      reorder: nonWhiteBase ? Math.max(2, Math.ceil(reorderBase / 2)) : reorderBase,
      weight: productWeight(String(r.product), category),
    };
  });
}

/* ------------------------------------------------------------------ */
/* clear                                                               */
/* ------------------------------------------------------------------ */
async function clearTransactional() {
  await db.execute(sql`delete from customer_ledger`);
  await db.execute(sql`delete from supplier_ledger`);
  await db.execute(sql`delete from payments`);
  await db.execute(sql`delete from sale_lines`);
  // demo promotions and bulk prices (a demo database only; real deals are made in Back office → Deals)
  await db.execute(sql`delete from deals`);
  await db.execute(sql`delete from sku_price_tiers`);
  await db.execute(sql`delete from stock_take_lines`);
  await db.execute(sql`delete from stock_takes`);
  await db.execute(sql`delete from batch_movements`);
  await db.execute(sql`delete from stock_batches`);
  await db.execute(sql`delete from stock_movements`);
  await db.execute(sql`delete from sales`);
  await db.execute(sql`delete from stock_levels`);
  await db.execute(sql`delete from goods_receipts`);
  await db.execute(sql`delete from mpesa_events`);
  await db.execute(sql`delete from customers`);
  await db.execute(sql`delete from suppliers`);
  await db.execute(sql`delete from counters where key in ('WEB', 'ETIMS_INVC', ${MARKER})`);
}

async function clearDemo() {
  const marked = (await db.execute(sql`select 1 from counters where key = ${MARKER}`)).rows.length > 0;
  if (!marked) {
    console.log("Demo data is not loaded; nothing to clear.");
    return;
  }
  await clearTransactional();
  await db.execute(sql`update skus set cost = null, reorder_level = 0`);
  await db.execute(sql`delete from sessions where user_id in (select id from users where username in (${DEMO_STAFF[0].username}, ${DEMO_STAFF[1].username}))`);
  await db.execute(sql`delete from users where username in (${DEMO_STAFF[0].username}, ${DEMO_STAFF[1].username})`);
  console.log("Demo data cleared: sales, stock, customers, credit, buying prices and demo staff removed.");
}

/* ------------------------------------------------------------------ */
/* load                                                                */
/* ------------------------------------------------------------------ */
async function chunked<T>(rows: T[], size: number, fn: (chunk: T[]) => Promise<unknown>) {
  for (let i = 0; i < rows.length; i += size) await fn(rows.slice(i, i + size));
}

/**
 * In eTIMS test mode, give demo sales simulated KRA signatures so their receipts reprint as
 * (test) tax invoices. Only touches unsigned demo sales; never runs in live mode.
 */
async function backfillTestSignatures() {
  if ((process.env.ETIMS_MODE ?? "").toLowerCase() !== "test") return;
  const pin = process.env.ETIMS_PIN || "P000000000T";
  const branch = process.env.ETIMS_BRANCH_ID || "00";
  const qrBase = process.env.ETIMS_QR_BASE || "https://etims.kra.go.ke/common/link/etims/receipt/indexEtimsReceiptData?Data=";
  const rows = (
    await db.execute(sql`select id, sold_at, status from sales where etims_status = 'off' and status in ('completed','fulfilled','voided') order by sold_at`)
  ).rows as { id: string; sold_at: string; status: string }[];
  if (!rows.length) return;
  const [{ v }] = (await db.execute(sql`select coalesce((select value from counters where key = 'ETIMS_INVC'), 0)::int v`)).rows as { v: number }[];
  let n = v;
  const b32 = (len: number) => Array.from({ length: len }, () => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"[int(0, 31)]).join("");
  const sig = (when: Date, invoiceNo: number) => {
    const signature = b32(16);
    return { invoiceNo, receiptNo: invoiceNo, totalReceiptNo: invoiceNo, internalData: b32(26), signature, cuId: "TESTCU0100000001", mrcNo: "TEST-MRC", signedAt: when.toISOString(), qrUrl: `${qrBase}${pin}${branch}${signature}`, mode: "test" as const };
  };
  for (const r of rows) {
    const when = new Date(new Date(r.sold_at).getTime() + 2000);
    const data = sig(when, ++n);
    const refund = r.status === "voided" ? sig(new Date(when.getTime() + 15 * 60_000), ++n) : null;
    await db
      .update(s.sales)
      .set({ etimsStatus: "signed", etimsInvoiceNo: data.invoiceNo, etimsData: data, etimsRefund: refund, etimsAttempts: 1 })
      .where(sql`id = ${r.id}`);
  }
  await db.execute(sql`insert into counters (key, value) values ('ETIMS_INVC', ${n}) on conflict (key) do update set value = excluded.value`);
  console.log(`eTIMS test mode: gave ${rows.length} demo sales simulated KRA signatures.`);
}

/** Fields added after the demo generator was written: frozen tax type, shelf price, void time. Idempotent. */
async function backfillAuditFields() {
  await db.execute(sql`update sale_lines l set tax_type = coalesce(p.tax_type, 'B') from skus k join products p on p.id = k.product_id where k.id = l.sku_id and l.tax_type is null`);
  await db.execute(sql`update sale_lines set list_price = unit_price where list_price is null`);
  await db.execute(sql`
    update sales s set voided_at = coalesce((select min(m.created_at) from stock_movements m where m.sale_id = s.id and m.reason in ('sale_void','web_order_cancel')), s.updated_at)
    where s.status in ('voided','cancelled') and s.voided_at is null`);
}

/** Bulk prices on the big tins, and three promotions: one past, Black Friday weekend running now, one coming up. */
async function demoPricing(skus: Sku[], adminId: number) {
  const tiers = new Map<number, PriceTier[]>();
  const step = (price: number, f: number) => roundTo(price * f, price > 2000 ? 50 : 10);
  for (const k of skus) {
    if (k.tintMode === "none" && k.category !== "Interior Emulsion" && k.category !== "Exterior Paint") continue;
    if (k.label === "20L") tiers.set(k.id, [{ minQty: 4, price: step(k.price, 0.95) }, { minQty: 10, price: step(k.price, 0.92) }]);
    else if (k.label === "4L") tiers.set(k.id, [{ minQty: 6, price: step(k.price, 0.95) }]);
  }
  for (const [skuId, ts] of tiers) for (const t of ts) if (t.price >= (skus.find((k) => k.id === skuId)?.price ?? 0)) tiers.delete(skuId);
  await chunked([...tiers.entries()].flatMap(([skuId, ts]) => ts.map((t) => ({ skuId, minQty: t.minQty, price: t.price }))), 500, (c) => db.insert(s.skuPriceTiers).values(c));

  const brandIds = (await db.execute(sql`select id from brands where name in ('Crown', 'Basco')`)).rows.map((r) => Number((r as { id: number }).id));
  const [tools] = (await db.execute(sql`select id from categories where name = 'Accessories & Tools'`)).rows as { id: number }[];
  const rows: (typeof s.deals.$inferInsert)[] = [
    { name: "Brush & roller week", badge: "TOOLS WEEK", description: "20% off brushes, rollers and trays", startsAt: dayStartUtc(-20), endsAt: dayStartUtc(-13), inStore: true, onWeb: false, kind: "percent", value: 20, scope: "categories", targetIds: tools ? [Number(tools.id)] : [] },
    { name: "Black Friday weekend", badge: "BLACK FRIDAY", description: "15% off all Crown and DuraCoat paint, in store and online", startsAt: dayStartUtc(-1), endsAt: new Date(dayStartUtc(3).getTime() - 60_000), inStore: true, onWeb: true, kind: "percent", value: 15, scope: "brands", targetIds: brandIds },
    { name: "Festive season", badge: "FESTIVE", description: "10% off everything", startsAt: dayStartUtc(17), endsAt: dayStartUtc(33), inStore: true, onWeb: true, kind: "percent", value: 10, scope: "all", targetIds: [] },
  ];
  const inserted = await db.insert(s.deals).values(rows.map((r) => ({ ...r, createdBy: adminId, createdAt: dayStartUtc(-25) }))).returning();
  const deals: DealRule[] = inserted.map((d) => ({ id: d.id, name: d.name, badge: d.badge, startsAt: d.startsAt.toISOString(), endsAt: d.endsAt.toISOString(), inStore: d.inStore, onWeb: d.onWeb, kind: d.kind, value: d.value, minQty: Number(d.minQty), scope: d.scope, targetIds: d.targetIds, active: d.active }));
  return { tiers, deals };
}

/**
 * Batches for the demo: every delivery gets a batch number and an expiry date (tools don't expire),
 * then the movements are replayed first-to-expire, exactly as the live system does it.
 * The opening stock is older, so a few tins are expired or close to it.
 */
async function demoBatches(
  moves: { t: Date; skuId: number; delta: number; reason: string; saleId?: string; note?: string; unitCost?: number }[],
  skus: Sku[],
  locationId: number,
  receiptIds: Map<string, number>,
) {
  const skuById = new Map(skus.map((k) => [k.id, k]));
  const dayMs = 86400_000;
  type B = { skuId: number; batchNo: string | null; expiresOn: string | null; source: string; receiptKey: string | null; unitCost: number | null; qtyIn: number; qtyLeft: number; receivedAt: Date };
  const batches: B[] = [];
  const bms: { b: number; saleId: string | null; reason: string; qty: number; t: Date }[] = [];
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const lot = (k: Sku, t: Date) => `${(k.brand || "GN").replace(/[^A-Za-z]/g, "").slice(0, 2).toUpperCase()}${String(t.getUTCFullYear()).slice(2)}${String(t.getUTCMonth() + 1).padStart(2, "0")}-${int(1000, 9999)}`;
  const sorted = [...moves].sort((a, b) => a.t.getTime() - b.t.getTime());
  const level = new Map<number, number>();
  for (const m of sorted) {
    const k = skuById.get(m.skuId);
    if (!k) continue;
    const before = level.get(k.id) ?? 0;
    level.set(k.id, before + m.delta);
    if (m.delta > 0 && (m.reason === "receive" || m.reason === "opening")) {
      const expires = k.category === "Accessories & Tools" ? null : m.reason === "opening"
        ? new Date(m.t.getTime() + (chance(0.025) ? int(30, 40) : chance(0.05) ? int(60, 110) : int(330, 1000)) * dayMs)
        : new Date(m.t.getTime() + int(270, 900) * dayMs);
      batches.push({ skuId: k.id, batchNo: expires ? lot(k, new Date((expires?.getTime() ?? 0) - 730 * dayMs)) : null, expiresOn: expires ? iso(expires) : null, source: m.reason, receiptKey: m.note ?? null, unitCost: m.unitCost ?? null, qtyIn: m.delta, qtyLeft: m.delta, receivedAt: m.t });
      bms.push({ b: batches.length - 1, saleId: null, reason: m.reason, qty: m.delta, t: m.t });
      const deficit = Math.max(0, Math.min(m.delta, -before)); // covers units sold while the system showed none
      if (deficit) {
        batches[batches.length - 1].qtyLeft -= deficit;
        bms.push({ b: batches.length - 1, saleId: null, reason: "adjustment", qty: -deficit, t: m.t });
      }
    } else if (m.delta < 0) {
      let need = -m.delta;
      const open = batches
        .map((b, i) => ({ b, i }))
        .filter((x) => x.b.skuId === k.id && x.b.qtyLeft > 0)
        .sort((x, y) => (x.b.expiresOn ?? "9999").localeCompare(y.b.expiresOn ?? "9999") || x.b.receivedAt.getTime() - y.b.receivedAt.getTime());
      for (const { b, i } of open) {
        if (need <= 0) break;
        const take = Math.min(need, b.qtyLeft);
        b.qtyLeft -= take;
        need -= take;
        bms.push({ b: i, saleId: m.saleId ?? null, reason: m.reason, qty: -take, t: m.t });
      }
    } else if (m.delta > 0 && m.saleId) {
      let back = m.delta;
      for (const x of bms.filter((y) => y.saleId === m.saleId && y.qty < 0 && batches[y.b].skuId === k.id)) {
        if (back <= 0) break;
        const q = Math.min(back, -x.qty);
        batches[x.b].qtyLeft += q;
        back -= q;
        bms.push({ b: x.b, saleId: m.saleId, reason: m.reason, qty: q, t: m.t });
      }
    }
  }
  const ids: number[] = [];
  await chunked(batches, 300, async (c) => {
    const rows = await db
      .insert(s.stockBatches)
      .values(c.map((b) => ({ skuId: b.skuId, locationId, batchNo: b.batchNo, expiresOn: b.expiresOn, source: b.source, receiptId: b.receiptKey ? (receiptIds.get(b.receiptKey) ?? null) : null, unitCost: b.unitCost, qtyIn: b.qtyIn, qtyLeft: b.qtyLeft, receivedAt: b.receivedAt })))
      .returning({ id: s.stockBatches.id });
    ids.push(...rows.map((r) => r.id));
  });
  await chunked(bms, 500, (c) =>
    db.insert(s.batchMovements).values(c.map((x) => ({ batchId: ids[x.b], saleId: x.saleId, reason: x.reason as (typeof s.movementReasonEnum.enumValues)[number], qtyDelta: x.qty, createdAt: x.t }))),
  );
  const soon = batches.filter((b) => b.qtyLeft > 0 && b.expiresOn && b.expiresOn < iso(new Date(Date.now() + 90 * dayMs))).length;
  console.log(`Batches: ${batches.length} (${soon} with stock expiring within 90 days or already expired).`);
}

/** This month's stock take, counted and posted through the real stock-take code: most items match, a few are short. */
async function demoStockTake(locationId: number, adminId: number) {
  const label = new Date().toLocaleDateString("en-KE", { month: "long", year: "numeric", timeZone: "Africa/Nairobi" });
  const id = await startTake({ name: `${label} stock take`, locationId, categoryIds: [], blind: true, userId: adminId });
  const lines = await takeLines(id);
  const stocked = lines.filter((l) => l.expectedQty > 0);
  const off = new Set(Array.from({ length: Math.min(9, stocked.length) }, () => stocked[int(0, stocked.length - 1)].id));
  for (const l of lines) {
    let q = Math.max(0, l.expectedQty);
    if (off.has(l.id)) q = Math.max(0, q + (chance(0.25) ? 1 : -int(1, 2)));
    await recordCount(id, l.id, q, adminId);
  }
  const posted = await postTake(id, adminId);
  console.log(`Stock take: ${lines.length} items counted, ${posted} difference(s) posted.`);
}

async function loadDemo() {
  const marked = (await db.execute(sql`select 1 from counters where key = ${MARKER}`)).rows.length > 0;
  if (marked) {
    console.log("Demo data already loaded; skipping. (DEMO_DATA=clear removes it.)");
    await backfillAuditFields();
    await backfillTestSignatures();
    return;
  }
  const [{ n: existingSales }] = (await db.execute(sql`select count(*)::int n from sales`)).rows as { n: number }[];
  if (existingSales > 300) {
    console.log(`Refusing to load demo data: the database already has ${existingSales} real sales.`);
    return;
  }

  const [loc] = (await db.execute(sql`select id from locations where is_web_fulfilment limit 1`)).rows as { id: number }[];
  const [till] = (await db.execute(sql`select id, code from terminals where active order by id limit 1`)).rows as { id: number; code: string }[];
  if (!loc || !till) throw new Error("Seed the catalogue first (location and till are missing)");
  const locationId = Number(loc.id);

  const skus = await loadCatalogue();
  const colours = (await db.execute(sql`select id, chart_id chart, code, name, hex from colours`)).rows as { id: number; chart: string; code: string; name: string; hex: string }[];
  // shoppers keep coming back to a few dozen favourite shades
  const favourites = (chart: string) => {
    const all = colours.filter((c) => c.chart === chart);
    const out: typeof all = [];
    for (let i = 0; i < 40 && all.length; i++) out.push(all[int(0, all.length - 1)]);
    return out;
  };
  const fav: Record<string, typeof colours> = { crown: favourites("crown"), duracoat: favourites("duracoat") };
  const colourWeight = (i: number) => 1 / (1 + i * 0.25);

  console.log(`Wiping existing transactions (${existingSales} sales) and loading demo data…`);
  await clearTransactional();

  // staff
  const staff: { id: number; name: string }[] = [];
  for (const u of DEMO_STAFF) {
    const [row] = await db
      .insert(s.users)
      .values({ name: u.name, username: u.username, role: "cashier", pinHash: hashSecret(u.pin) })
      .onConflictDoUpdate({ target: s.users.username, set: { name: u.name, active: true } })
      .returning({ id: s.users.id, name: s.users.name });
    staff.push(row);
  }
  const admin = (await db.execute(sql`select id, name from users where username = 'admin'`)).rows[0] as { id: number; name: string };
  const pricing = await demoPricing(skus, admin.id);
  const skuById = new Map(skus.map((k) => [k.id, k]));

  // buying prices & reorder levels
  await chunked(skus, 200, async (chunk) => {
    for (const k of chunk) await db.execute(sql`update skus set cost = ${k.cost}, reorder_level = ${k.reorder} where id = ${k.id}`);
  });

  // suppliers
  const SUPPLIERS: Record<string, { name: string; contact: string; terms: number; pay: string }> = {
    Crown: { name: "Crown Paints Kenya PLC", contact: "Wanjiru (sales rep)", terms: 30, pay: "Bank transfer: Equity Bank, Crown Paints Kenya PLC" },
    DuraCoat: { name: "Basco Products (K) Ltd", contact: "Otieno (area sales)", terms: 30, pay: "Paybill 222111, account METUMI" },
    other: { name: "Nairobi Hardware Supplies", contact: "Rahul", terms: 14, pay: "Till 556677 or cash on delivery" },
  };
  const supplierIds: Record<string, number> = {};
  for (const [key, x] of Object.entries(SUPPLIERS)) {
    const [row] = await db
      .insert(s.suppliers)
      .values({ name: x.name, contactName: x.contact, phone: newPhone(), termsDays: x.terms, paymentDetails: x.pay, createdAt: dayStartUtc(-DAYS - 60) })
      .returning({ id: s.suppliers.id });
    supplierIds[key] = row.id;
  }
  // a supplier that's paid up, and one Metumi stopped using
  await db.insert(s.suppliers).values([
    { name: "Gokul Fillers & Adhesives", contactName: "Mr. Patel", phone: newPhone(), termsDays: 7, paymentDetails: "Cash on delivery", createdAt: dayStartUtc(-DAYS - 60) },
    { name: "Thika Road Paint Wholesalers", contactName: "Njoki", phone: newPhone(), termsDays: 30, active: false, notes: "Stopped buying: late deliveries", createdAt: dayStartUtc(-DAYS - 200) },
  ]);
  const supplierFor = (k: Sku) => (k.brand === "Crown" ? "Crown" : k.brand === "DuraCoat" ? "DuraCoat" : "other");

  // customers
  for (const c of CUSTOMERS) {
    c.phone = newPhone();
    const [row] = await db
      .insert(s.customers)
      .values({
        name: c.name,
        company: c.company ?? null,
        phone: c.phone,
        mpesaPhone: c.phone,
        creditAllowed: c.creditLimit != null,
        creditLimit: c.creditLimit ?? 0,
        notes: c.kind === "contractor" ? "Site deliveries; invoice monthly." : null,
        createdAt: dayStartUtc(-DAYS - 20),
      })
      .returning({ id: s.customers.id });
    c.id = row.id;
  }

  /* --------------------------- simulation --------------------------- */
  type Move = { t: Date; skuId: number; delta: number; reason: (typeof s.movementReasonEnum.enumValues)[number]; saleId?: string; receiptId?: number; unitCost?: number; note?: string; userId?: number };
  const moves: Move[] = [];
  const stock = new Map<number, number>(skus.map((k) => [k.id, 0]));
  const sales: (typeof s.sales.$inferInsert)[] = [];
  const lines: (typeof s.saleLines.$inferInsert)[] = [];
  const pays: (typeof s.payments.$inferInsert)[] = [];
  const ledger: (typeof s.customerLedger.$inferInsert)[] = [];
  const receipts: { key: string; supplier: string; t: Date; reference: string; items: { sku: Sku; qty: number }[] }[] = [];
  const balance = new Map<number, number>();
  const lastMethod = new Map<number, string>();
  const lastPurchase = new Map<number, Date>();
  let posNo = 0;
  let webNo = 0;
  let negativesAllowed = 2;

  // expected daily demand per SKU (for stock targets)
  const totalWeight = skus.reduce((a, k) => a + k.weight * sizeWeight(k.label, false), 0);
  const daily = (k: Sku) => (30 * (k.weight * sizeWeight(k.label, false))) / totalWeight * (k.baseName && !/white/i.test(k.baseName) ? 0.6 : 1) * 2;
  const neverStocked = new Set(skus.filter((k) => k.weight <= 1 && chance(0.18)).map((k) => k.id));
  const target = (k: Sku) => Math.max(Math.ceil(k.reorder * 2.5), Math.ceil(daily(k) * 16));

  const deliver = (offset: number, skipRate: number, opening = false) => {
    const t = at(offset, 8, int(0, 40));
    const bySupplier = new Map<string, { sku: Sku; qty: number }[]>();
    for (const k of skus) {
      if (neverStocked.has(k.id) || chance(skipRate)) continue;
      const have = stock.get(k.id)!;
      const want = target(k);
      if (have > k.reorder * 1.5 && have >= want * 0.5) continue;
      const qty = want - have;
      const sup = opening ? "opening" : supplierFor(k);
      bySupplier.set(sup, [...(bySupplier.get(sup) ?? []), { sku: k, qty }]);
    }
    for (const [sup, items] of bySupplier) {
      const key = randomUUID();
      receipts.push({ key, supplier: sup, t, reference: opening ? "OPENING-COUNT" : `${sup === "Crown" ? "CPK" : sup === "DuraCoat" ? "BAS" : "NHS"}-INV-${int(10000, 99999)}`, items });
      for (const it of items) {
        stock.set(it.sku.id, stock.get(it.sku.id)! + it.qty);
        moves.push({ t, skuId: it.sku.id, delta: it.qty, reason: opening ? "opening" : "receive", note: key, unitCost: it.sku.cost, userId: admin.id });
      }
    }
  };

  const pickSku = (contractor: boolean, tintOnly = false): { sku: Sku; tinted: boolean; colour?: (typeof colours)[number] } | null => {
    const products = [...new Map(skus.map((k) => [k.productId, k])).values()].filter((k) => !tintOnly || k.tintMode === "tint");
    const prod = weighted(products, (k) => k.weight * (contractor && /emulsion|exterior/i.test(k.category) ? 2 : 1));
    const options = skus.filter((k) => k.productId === prod.productId);
    const labels = [...new Set(options.map((k) => k.label))];
    const label = weighted(labels, (l) => sizeWeight(l, contractor));
    if (prod.tintMode === "tint") {
      const tinted = chance(prod.multiBase ? 0.65 : 0.35);
      if (tinted && prod.chart && fav[prod.chart]?.length) {
        const list = fav[prod.chart];
        const colour = weighted(list, (c) => colourWeight(list.indexOf(c)));
        const tier = suggestTier(colour.hex);
        const sameSize = options.filter((k) => k.label === label);
        const sku = sameSize.find((k) => k.baseName === tier) ?? (!prod.multiBase ? sameSize[0] : undefined) ?? sameSize[sameSize.length - 1];
        return sku ? { sku, tinted: true, colour } : null;
      }
      const white = options.find((k) => k.label === label && k.sellUntinted);
      return white ? { sku: white, tinted: false } : null;
    }
    const sku = options.find((k) => k.label === label) ?? options[0];
    return { sku, tinted: false };
  };

  const description = (k: Sku, tinted: boolean) =>
    [k.product, k.label, k.baseName && (tinted ? `${k.baseName} base` : k.baseName)].filter(Boolean).join(" · ");

  const buildLines = (saleId: string, contractor: boolean, n: number, allowShortage: boolean, t: Date, channel: "store" | "web", tintOnly = false) => {
    const out: (typeof s.saleLines.$inferInsert)[] = [];
    for (let i = 0; i < n * 3 && out.length < n; i++) {
      const p = pickSku(contractor, tintOnly && i === 0);
      if (!p) continue;
      const { sku, tinted, colour } = p;
      if (out.some((l) => l.skuId === sku.id && l.colourId === (colour?.id ?? null))) continue;
      let qty = sku.allowFraction ? int(2, 10) : sku.label === "20L" ? (contractor ? int(1, 3) : 1) : sku.label === "4L" ? int(1, contractor ? 6 : 3) : sku.packUnit === "each" || sku.packUnit === "in" ? int(1, 4) : int(1, 3);
      const have = stock.get(sku.id)!;
      if (have < qty) {
        if (have > 0) qty = have;
        else if (allowShortage && negativesAllowed > 0 && chance(0.3)) negativesAllowed--;
        else continue; // not on the shelf: customer takes something else
      }
      const tintFee = tinted ? sku.tintFee : 0;
      out.push({
        saleId,
        skuId: sku.id,
        description: description(sku, tinted),
        qty,
        unitPrice: sku.price,
        tintFee,
        discount: 0,
        lineTotal: Math.round(qty * (sku.price + tintFee)),
        unitCost: sku.cost,
        colourId: colour?.id ?? null,
        colourChart: colour?.chart ?? null,
        colourCode: colour?.code ?? null,
        colourName: colour?.name ?? null,
        colourHex: colour?.hex ?? null,
        baseName: sku.tintMode === "tint" ? sku.baseName : null,
      });
    }
    // the same bulk prices and deals the till and website apply
    return priceLines(
      out.map((l) => ({ ...l, qty: Number(l.qty) })),
      (l) => {
        const k = skuById.get(l.skuId)!;
        return { skuId: k.id, productId: k.productId, brandId: k.brandId, categoryId: k.categoryId, listPrice: k.price };
      },
      { tiersOf: (id) => pricing.tiers.get(id), deals: pricing.deals, channel, at: t },
    ).map(({ price, ...l }) => ({
      ...l,
      unitPrice: price.unitPrice,
      listPrice: price.listPrice,
      priceRule: price.rule,
      priceNote: price.note,
      dealId: price.dealId,
      lineTotal: Math.round(l.qty * (price.unitPrice + (l.tintFee ?? 0))),
    }));
  };

  for (const c of CUSTOMERS) if (c.openingBalance) balance.set(c.id!, c.openingBalance);

  // opening stock before the first trading day
  deliver(-DAYS - 1, 0, true);

  for (let d = -DAYS; d <= 0; d++) {
    const wd = weekday(d);
    if (wd === 0) continue; // closed Sundays
    if ((d === -32 || d === -21 || d === -11 || d === -4) && wd !== 0) deliver(d, d === -4 ? 0.12 : 0.03);
    const close = wd === 6 ? 15 * 60 : 18 * 60;
    const open = 7 * 60 + 30;
    const lastMinute = d === 0 ? Math.min(close, Math.floor((now.getTime() + EAT - (dayStartUtc(0).getTime() + EAT)) / 60_000) - 5) : close;
    if (lastMinute <= open) continue;
    const nSales = Math.round((wd === 6 ? int(14, 22) : int(10, 19)) * ((lastMinute - open) / (close - open)));
    const times = Array.from({ length: nSales }, () => int(open, lastMinute - 1)).sort((a, b) => a - b);

    for (const minute of times) {
      const t = at(d, Math.floor(minute / 60), minute % 60);
      const cust = chance(0.42) ? weighted(CUSTOMERS, (c) => c.freq) : null;
      const contractor = cust?.kind === "contractor";
      const saleId = randomUUID();
      const nLines = contractor ? int(2, 5) : cust?.kind === "painter" ? int(1, 4) : weighted([1, 2, 3, 4], (x) => [5, 4, 2, 1][x - 1]);
      const saleLines = buildLines(saleId, contractor, nLines, true, t, "store");
      if (!saleLines.length) continue;
      const subtotal = saleLines.reduce((a, l) => a + l.lineTotal, 0);
      const discount = contractor && subtotal > 15000 && chance(0.5) ? roundTo(subtotal * 0.05, 50) : 0;
      const total = subtotal - discount;
      const cashier = weighted([...staff, admin], (u) => (u.id === admin.id ? 1 : 3));

      // payment
      const payments: (typeof s.payments.$inferInsert)[] = [];
      const pay = (method: (typeof s.paymentMethodEnum.enumValues)[number], amount: number, extra: Partial<typeof s.payments.$inferInsert> = {}) =>
        payments.push({ saleId, method, status: "confirmed", amount, confirmedAt: t, createdAt: t, ...extra });
      let preferred: string = cust ? (chance(cust.pays === "credit" ? 0.6 : 0.82) ? cust.pays : pick(["mpesa", "mpesa", "cash", "card"])) : weighted(["mpesa_manual", "cash", "mpesa_stk", "card"], (m) => ({ mpesa_manual: 45, cash: 35, mpesa_stk: 12, card: 8 })[m]!);
      if (preferred === "credit" && cust?.creditLimit != null) {
        const owed = balance.get(cust.id!) ?? 0;
        const room = cust.creditLimit - owed;
        // Rift Valley Contractors goes over its limit (a manager let it through)
        const allowance = cust.name === "Samuel Kiptoo" ? cust.creditLimit * 0.25 : 0;
        const onAccount = Math.max(0, Math.min(total, room + allowance));
        if (onAccount > 0) {
          pay("credit", onAccount, { reference: null });
          balance.set(cust.id!, owed + onAccount);
          ledger.push({ customerId: cust.id!, kind: "charge", amount: onAccount, saleId, note: `Receipt ${till.code}-${String(posNo + 1).padStart(6, "0")}`, userId: cashier.id, createdAt: t });
        }
        if (total - onAccount > 0) pay("mpesa_manual", total - onAccount, { reference: mpesaCode(t) });
      } else {
        if (preferred === "mpesa") preferred = chance(0.35) ? "mpesa_stk" : "mpesa_manual";
        if (preferred === "credit") preferred = "mpesa_manual";
        const split = preferred === "cash" && total > 3000 && chance(0.08);
        const cashPart = split ? roundTo(total * 0.4, 100) : total;
        if (preferred === "cash" || split) {
          const tendered = cashPart <= 0 ? 0 : [100, 500, 1000].map((st) => Math.ceil(cashPart / st) * st).find((x) => x >= cashPart && x - cashPart < 1000) ?? cashPart;
          pay("cash", cashPart, { tendered });
        }
        const rest = preferred === "cash" ? total - cashPart : total;
        if (rest > 0) {
          const method = split ? "mpesa_manual" : (preferred as "mpesa_stk" | "mpesa_manual" | "card");
          if (method === "card") pay("card", rest, { reference: String(int(100000, 999999)) });
          else
            pay(method, rest, {
              reference: mpesaCode(t),
              phone: cust?.phone ?? (method === "mpesa_stk" ? newPhone() : null),
              checkoutRequestId: method === "mpesa_stk" ? `ws_CO_${t.getTime()}${int(1000, 9999)}` : null,
            });
        }
      }

      posNo++;
      const number = `${till.code}-${String(posNo).padStart(6, "0")}`;
      sales.push({
        id: saleId,
        number,
        channel: "pos",
        status: "completed",
        locationId,
        terminalId: till.id,
        cashierId: cashier.id,
        customerId: cust?.id ?? null,
        customerName: cust?.name ?? null,
        customerPhone: cust?.phone ?? null,
        subtotal,
        discount,
        total,
        paid: payments.reduce((a, p) => a + p.amount, 0),
        soldAt: t,
        createdAt: t,
        updatedAt: t,
      });
      for (const l of saleLines) {
        lines.push(l);
        const after = stock.get(l.skuId)! - Number(l.qty);
        stock.set(l.skuId, after);
        moves.push({ t, skuId: l.skuId, delta: -Number(l.qty), reason: "sale", saleId, userId: cashier.id });
        if (after < 0) sales[sales.length - 1].stockWarning = true;
      }
      pays.push(...payments);
      if (cust) {
        const main = [...payments].sort((a, b) => b.amount - a.amount)[0];
        lastMethod.set(cust.id!, main.method.startsWith("mpesa") ? "mpesa" : main.method);
        lastPurchase.set(cust.id!, t);
      }

      // occasional void (wrong colour, changed mind): stock goes back
      if (!cust && chance(0.006)) {
        const sale = sales[sales.length - 1];
        sale.status = "voided";
        sale.note = pick(["Voided: wrong colour code entered", "Voided: customer changed their mind"]);
        const vt = new Date(t.getTime() + int(3, 20) * 60_000);
        for (const l of saleLines) {
          stock.set(l.skuId, stock.get(l.skuId)! + Number(l.qty));
          moves.push({ t: vt, skuId: l.skuId, delta: Number(l.qty), reason: "sale_void", saleId, userId: admin.id, note: sale.note ?? undefined });
        }
      }
    }

    // credit customers pay back now and then
    for (const c of CUSTOMERS.filter((x) => x.creditLimit != null && !x.neverRepays)) {
      const owed = balance.get(c.id!) ?? 0;
      // Samuel stops paying three weeks ago, so he drifts over his limit
      const p = c.name === "Samuel Kiptoo" ? (d < -21 ? 0.15 : 0) : 0.3;
      if (owed > 5000 && wd !== 0 && chance(p)) {
        const amount = Math.min(owed, roundTo(owed * (c.name === "Samuel Kiptoo" ? 0.2 + rand() * 0.2 : 0.5 + rand() * 0.5), 500));
        const t = at(d, int(9, 16), int(0, 59));
        const method = chance(0.7) ? "mpesa" : "cash";
        ledger.push({ customerId: c.id!, kind: "payment", amount: -amount, method, reference: method === "mpesa" ? mpesaCode(t) : null, note: "Account payment", userId: admin.id, createdAt: t });
        balance.set(c.id!, owed - amount);
      }
    }

    // website orders, roughly every other day
    if (chance(0.45)) {
      const t = at(d, int(7, 21), int(0, 59));
      if (t.getTime() < now.getTime()) {
        const buyer = chance(0.6) ? { name: pick(WEB_BUYERS), existing: null as DemoCustomer | null } : { name: "", existing: weighted(CUSTOMERS.filter((c) => c.kind === "home"), (c) => c.freq) };
        const saleId = randomUUID();
        const webLines = buildLines(saleId, false, int(1, 3), false, t, "web", true);
        if (webLines.length) {
          let customerId = buyer.existing?.id;
          const name = buyer.existing?.name ?? buyer.name;
          let phone = buyer.existing?.phone;
          if (!customerId) {
            const [row] = await db
              .insert(s.customers)
              .values({ name, phone: (phone = newPhone()), mpesaPhone: phone, createdAt: t })
              .onConflictDoNothing()
              .returning({ id: s.customers.id });
            customerId = row?.id;
            const nameIdx = WEB_BUYERS.indexOf(name);
            if (nameIdx >= 0) WEB_BUYERS.splice(nameIdx, 1, `${name.split(" ")[0]} ${pick(["Mwende", "Kirui", "Auma", "Gitau", "Nekesa"])}`);
          }
          const total = webLines.reduce((a, l) => a + l.lineTotal, 0);
          const ageDays = -d;
          const status = ageDays >= 3 ? (chance(0.08) ? "cancelled" : "fulfilled") : ageDays >= 1 ? "confirmed" : "open";
          webNo++;
          const paid = status === "fulfilled" || (status === "confirmed" && chance(0.6)) ? total : 0;
          sales.push({
            id: saleId,
            number: `WEB-${String(webNo).padStart(6, "0")}`,
            channel: "web",
            status,
            locationId,
            customerId: customerId ?? null,
            customerName: name,
            customerPhone: phone ?? null,
            deliveryAddress: pick(["Thindigua, Kiambu Road", "Ridgeways, Nairobi", "Ruaka, Kiambu", "Kahawa Sukari", "Runda Estate", "Muthaiga North"]),
            note: status === "cancelled" ? "Cancelled: customer found the paint locally" : null,
            subtotal: total,
            total,
            paid,
            soldAt: t,
            createdAt: t,
            updatedAt: t,
          });
          for (const l of webLines) {
            lines.push(l);
            stock.set(l.skuId, stock.get(l.skuId)! - Number(l.qty));
            moves.push({ t, skuId: l.skuId, delta: -Number(l.qty), reason: "web_order", saleId });
            if (status === "cancelled") {
              const ct = new Date(t.getTime() + 6 * 3600_000);
              stock.set(l.skuId, stock.get(l.skuId)! + Number(l.qty));
              moves.push({ t: ct, skuId: l.skuId, delta: Number(l.qty), reason: "web_order_cancel", saleId, userId: admin.id });
            }
          }
          if (paid) pays.push({ saleId, method: "mpesa_manual", status: "confirmed", amount: paid, reference: mpesaCode(t), createdAt: t, confirmedAt: t });
        }
      }
    }
  }

  // Hilltop Apartments: opening balance from the old credit book, never paid
  for (const c of CUSTOMERS.filter((x) => x.openingBalance)) {
    ledger.push({ customerId: c.id!, kind: "adjustment", amount: c.openingBalance!, note: "Opening balance from the old credit book", userId: admin.id, createdAt: at(-DAYS - 2, 10, 0) });
  }

  // a few recent till-code payments not yet matched to Safaricom (for the M-Pesa check page)
  pays
    .filter((p) => p.method === "mpesa_manual")
    .slice(-3)
    .forEach((p) => {
      p.status = "pending";
      p.confirmedAt = null;
    });

  // a stock take found a damaged tin
  const damaged = skus.find((k) => k.product.includes("Covermatt") && k.label === "4L");
  if (damaged && stock.get(damaged.id)! > 2) {
    stock.set(damaged.id, stock.get(damaged.id)! - 1);
    moves.push({ t: at(-6, 17, 40), skuId: damaged.id, delta: -1, reason: "damage", note: "Dented tin, leaking", userId: admin.id });
  }

  /* ----------------------------- write ------------------------------ */
  console.log(`Writing ${sales.length} sales, ${lines.length} lines, ${pays.length} payments, ${moves.length} stock movements…`);

  const receiptIds = new Map<string, number>();
  const supLedger: (typeof s.supplierLedger.$inferInsert)[] = [];
  for (const r of receipts) {
    if (r.supplier === "opening") {
      // stock already on the shelves when the system started: counted, not bought from anyone
      const [row] = await db
        .insert(s.goodsReceipts)
        .values({ supplierId: null, locationId, reference: r.reference, note: "Opening stock count (demo data)", total: Math.round(r.items.reduce((a, it) => a + it.qty * it.sku.cost, 0)), userId: admin.id, createdAt: r.t })
        .returning({ id: s.goodsReceipts.id });
      receiptIds.set(r.key, row.id);
      continue;
    }
    const terms = SUPPLIERS[r.supplier].terms;
    const total = Math.round(r.items.reduce((a, it) => a + it.qty * it.sku.cost, 0));
    const dueDate = new Date(r.t.getTime() + terms * 86400_000);
    const [row] = await db
      .insert(s.goodsReceipts)
      .values({ supplierId: supplierIds[r.supplier], locationId, reference: r.reference, note: "Delivery (demo data)", total, dueDate, userId: admin.id, createdAt: r.t })
      .returning({ id: s.goodsReceipts.id });
    receiptIds.set(r.key, row.id);
    supLedger.push({ supplierId: supplierIds[r.supplier], kind: "invoice", amount: total, receiptId: row.id, reference: r.reference, dueDate, note: `Delivery #${row.id}`, userId: admin.id, createdAt: r.t });

    // How each supplier gets paid:
    //  Crown: in full a couple of days before the due date
    //  Basco: on time, except the oldest invoice, which is only half paid and now overdue
    //  Hardware: half the deliveries paid on delivery, the rest on terms
    const sup = r.supplier;
    const payOn = (t: Date, amount: number, method: string, note: string) => {
      if (t.getTime() < now.getTime() && amount > 0)
        supLedger.push({ supplierId: supplierIds[sup], kind: "payment", amount: -amount, receiptId: row.id, method, reference: method === "cash" ? null : method === "bank" ? `FT${int(100000000, 999999999)}` : mpesaCode(t), note, userId: admin.id, createdAt: t });
    };
    const firstOfSupplier = receipts.find((x) => x.supplier === sup) === r;
    if (sup === "other" && chance(0.5)) payOn(new Date(r.t.getTime() + 30 * 60_000), total, "cash", `Paid on delivery #${row.id}`);
    else if (sup === "DuraCoat" && firstOfSupplier) payOn(new Date(dueDate.getTime() - 86400_000), roundTo(total / 2, 100), "mpesa", "Part payment");
    else payOn(new Date(dueDate.getTime() - int(1, 3) * 86400_000), total, sup === "Crown" ? "bank" : "mpesa", "Invoice payment");
  }
  await chunked(supLedger, 400, (c) => db.insert(s.supplierLedger).values(c));
  await chunked(sales, 300, (c) => db.insert(s.sales).values(c));
  await chunked(lines, 400, (c) => db.insert(s.saleLines).values(c));
  await chunked(pays, 400, (c) => db.insert(s.payments).values(c));
  await chunked(ledger, 400, (c) => db.insert(s.customerLedger).values(c));

  moves.sort((a, b) => a.t.getTime() - b.t.getTime());
  const running = new Map<number, number>();
  const moveRows = moves.map((m) => {
    const after = (running.get(m.skuId) ?? 0) + m.delta;
    running.set(m.skuId, after);
    const receiptId = (m.reason === "receive" || m.reason === "opening") && m.note ? receiptIds.get(m.note) ?? null : null;
    return {
      skuId: m.skuId,
      locationId,
      qtyDelta: m.delta,
      qtyAfter: after,
      reason: m.reason,
      saleId: m.saleId ?? null,
      receiptId,
      unitCost: m.unitCost ?? null,
      note: receiptId ? receipts.find((r) => receiptIds.get(r.key) === receiptId)?.reference ?? null : m.note ?? null,
      userId: m.userId ?? null,
      createdAt: m.t,
    };
  });
  await chunked(moveRows, 500, (c) => db.insert(s.stockMovements).values(c));
  await demoBatches(moves, skus, locationId, receiptIds);
  const levels = [...running.entries()].map(([skuId, qty]) => ({ skuId, locationId, qty, updatedAt: now }));
  await chunked(levels, 500, (c) => db.insert(s.stockLevels).values(c));

  for (const [id, method] of lastMethod) {
    await db.update(s.customers).set({ preferredMethod: method, lastPurchaseAt: lastPurchase.get(id) ?? null }).where(sql`id = ${id}`);
  }
  await db.execute(sql`insert into counters (key, value) values ('WEB', ${webNo}) on conflict (key) do update set value = excluded.value`);
  await db.execute(sql`insert into counters (key, value) values (${MARKER}, 1) on conflict (key) do update set value = 1`);

  const owed = [...balance.values()].reduce((a, b) => a + b, 0);
  console.log(
    `Demo data loaded: ${posNo} till sales, ${webNo} web orders, ${CUSTOMERS.length} regular customers, ${receipts.length} deliveries, KES ${owed.toLocaleString()} on credit.`,
  );
  console.log(`Demo cashiers: ${DEMO_STAFF.map((u) => `${u.name} (PIN ${u.pin})`).join(", ")}`);
  await backfillAuditFields();
  await backfillTestSignatures();
  await demoStockTake(locationId, admin.id);
}

const mode = process.argv[2] ?? process.env.DEMO_DATA ?? "";
async function reloadDemo() {
  const marked = (await db.execute(sql`select 1 from counters where key = ${MARKER}`)).rows.length > 0;
  if (!marked) {
    console.log("Demo data isn't loaded, so there's nothing to reload. Use load instead.");
    return;
  }
  await clearDemo();
  await loadDemo();
}

(mode === "load"
  ? loadDemo()
  : mode === "reload"
    ? reloadDemo()
    : mode === "clear"
      ? clearDemo()
      : Promise.resolve(console.log("DEMO_DATA not set; skipping demo data.")))
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
