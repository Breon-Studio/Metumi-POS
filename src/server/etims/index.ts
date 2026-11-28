import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db, schema as s } from "@/db";
import type { EtimsSignature } from "@/db/schema";
import { allocateDiscount, effectiveTaxType, splitInclusive, TAX_TYPES, type TaxType } from "@/lib/tax";
import { etimsConfig, receiptBusiness } from "./config";
import { EtimsError, kraDate, kraDateTime, paymentTypeCode, provider, type OscuItem, type OscuSale } from "./oscu";
import { BRAND } from "@brand/brand";

/**
 * KRA eTIMS signing.
 *
 * Every completed till sale and every fulfilled web order is sent to eTIMS. KRA's reply
 * (control unit id, receipt number, internal data, signature) is saved on the sale and
 * printed on the receipt with a QR code customers can scan to verify it.
 *
 * Signing happens right after the sale is saved. If eTIMS can't be reached the sale is
 * still recorded and marked "pending"; it is retried automatically (on the next sale and
 * from the eTIMS page), and the receipt can be reprinted once it is signed.
 */

const SIGNABLE = ["completed", "fulfilled"] as const;
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Default KRA item classification by category (UNSPSC-based). Confirm with the integrator; editable per product. */
const CLASS_BY_CATEGORY: Record<string, string> = {
  "Interior Emulsion": "3121150000",
  "Exterior Paint": "3121150000",
  "Gloss & Enamel": "3121150000",
  "Primers, Sealers & Undercoats": "3121150000",
  "Specialty & Decorative": "3121150000",
  "Wood Finishes & Varnishes": "3121170000",
  Waterproofing: "3121150000",
  "Fillers & Skimcoats": "3016150000",
  "Adhesives & Grouts": "3116150000",
  "Thinners & Solvents": "1219170000",
  "Accessories & Tools": "2711170000",
};

const itemCodeFor = (skuId: number) => `KE2NTU${String(skuId).padStart(7, "0")}`;

async function nextInvoiceNo(): Promise<number> {
  const r = await db.execute(sql`
    insert into counters (key, value) values ('ETIMS_INVC', 1)
    on conflict (key) do update set value = counters.value + 1 returning value`);
  return Number((r.rows[0] as { value: number }).value);
}

type Loaded = Awaited<ReturnType<typeof loadSale>>;
async function loadSale(saleId: string) {
  const [sale] = await db.select().from(s.sales).where(eq(s.sales.id, saleId));
  if (!sale) return null;
  const lines = await db
    .select({
      l: s.saleLines,
      sku: { id: s.skus.id, code: s.skus.code, barcode: s.skus.barcode, label: s.skus.label, price: s.skus.price, etimsItemCode: s.skus.etimsItemCode, etimsRegisteredAt: s.skus.etimsRegisteredAt },
      product: { name: s.products.name, taxType: s.products.taxType, classCode: s.products.etimsClassCode },
      category: s.categories.name,
    })
    .from(s.saleLines)
    .innerJoin(s.skus, eq(s.skus.id, s.saleLines.skuId))
    .innerJoin(s.products, eq(s.products.id, s.skus.productId))
    .leftJoin(s.categories, eq(s.categories.id, s.products.categoryId))
    .where(eq(s.saleLines.saleId, saleId))
    .orderBy(s.saleLines.id);
  const pays = await db.select({ method: s.payments.method }).from(s.payments).where(eq(s.payments.saleId, saleId));
  const [cust] = sale.customerId ? await db.select({ kraPin: s.customers.kraPin, name: s.customers.name, phone: s.customers.phone }).from(s.customers).where(eq(s.customers.id, sale.customerId)) : [];
  const [cashier] = sale.cashierId ? await db.select({ name: s.users.name, username: s.users.username }).from(s.users).where(eq(s.users.id, sale.cashierId)) : [];
  return { sale, lines, pays, cust, cashier };
}

/** Make sure every item on the sale is registered with KRA (once per SKU). */
async function ensureItems(data: NonNullable<Loaded>) {
  const p = provider()!;
  const vat = etimsConfig().vatRegistered;
  const todo = data.lines.filter((x) => !x.sku.etimsRegisteredAt);
  if (!todo.length) return;
  await p.registerItems(
    todo.map((x) => ({
      itemCd: x.sku.etimsItemCode ?? itemCodeFor(x.sku.id),
      itemClsCd: x.product.classCode ?? CLASS_BY_CATEGORY[x.category ?? ""] ?? "3121150000",
      itemNm: `${x.product.name} ${x.sku.label}`.slice(0, 200),
      pkgUnitCd: "NT",
      qtyUnitCd: "U",
      taxTyCd: effectiveTaxType(x.product.taxType, vat),
      dftPrc: x.sku.price,
    })),
  );
  for (const x of todo) {
    await db
      .update(s.skus)
      .set({ etimsItemCode: x.sku.etimsItemCode ?? itemCodeFor(x.sku.id), etimsRegisteredAt: new Date() })
      .where(eq(s.skus.id, x.sku.id));
  }
}

function buildPayload(data: NonNullable<Loaded>, invoiceNo: number, kind: "S" | "R", original?: EtimsSignature): OscuSale {
  const { sale, lines, pays, cust, cashier } = data;
  const c = etimsConfig();
  const biz = receiptBusiness();
  const withNet = allocateDiscount(
    lines.map((x) => ({ ...x, lineTotal: x.l.lineTotal })),
    sale.discount,
  );
  const items: OscuItem[] = withNet.map((x, i) => {
    const taxTyCd = effectiveTaxType(x.product.taxType, c.vatRegistered);
    const qty = Number(x.l.qty);
    // shelf price, so a deal or bulk price is reported to KRA as a discount on the item
    const prc = Math.max(x.l.listPrice ?? x.l.unitPrice, x.l.unitPrice) + x.l.tintFee;
    const splyAmt = r2(qty * prc);
    const dcAmt = r2(splyAmt - x.net);
    const { taxable, tax } = splitInclusive(x.net, taxTyCd);
    return {
      itemSeq: i + 1,
      itemCd: x.sku.etimsItemCode ?? itemCodeFor(x.sku.id),
      itemClsCd: x.product.classCode ?? CLASS_BY_CATEGORY[x.category ?? ""] ?? "3121150000",
      itemNm: x.l.description.slice(0, 200),
      bcd: x.sku.barcode,
      pkgUnitCd: "NT",
      pkg: qty,
      qtyUnitCd: "U",
      qty,
      prc,
      splyAmt,
      dcRt: splyAmt ? r2((dcAmt / splyAmt) * 100) : 0,
      dcAmt,
      isrccCd: null,
      isrccNm: null,
      isrcRt: null,
      isrcAmt: null,
      taxTyCd,
      taxblAmt: taxable,
      taxAmt: tax,
      totAmt: r2(x.net),
    };
  });
  const sum = (t: TaxType, f: "taxblAmt" | "taxAmt") => r2(items.filter((i) => i.taxTyCd === t).reduce((a, i) => a + i[f], 0));
  const now = new Date();
  const soldAt = new Date(sale.soldAt);
  return {
    tin: c.pin,
    bhfId: c.branchId,
    invcNo: invoiceNo,
    orgInvcNo: kind === "R" ? (original?.invoiceNo ?? 0) : 0,
    custTin: cust?.kraPin ?? null,
    custNm: (cust?.name ?? sale.customerName) || null,
    salesTyCd: "N",
    rcptTyCd: kind,
    pmtTyCd: paymentTypeCode(pays.map((p) => p.method)),
    salesSttsCd: "02",
    cfmDt: kraDateTime(kind === "R" ? now : soldAt),
    salesDt: kraDate(soldAt),
    stockRlsDt: kraDateTime(soldAt),
    cnclReqDt: null,
    cnclDt: null,
    rfdDt: kind === "R" ? kraDateTime(now) : null,
    rfdRsnCd: kind === "R" ? "06" : null, // 06 = refund
    totItemCnt: items.length,
    taxblAmtA: sum("A", "taxblAmt"),
    taxblAmtB: sum("B", "taxblAmt"),
    taxblAmtC: sum("C", "taxblAmt"),
    taxblAmtD: sum("D", "taxblAmt"),
    taxblAmtE: sum("E", "taxblAmt"),
    taxRtA: TAX_TYPES.A.rate,
    taxRtB: TAX_TYPES.B.rate,
    taxRtC: TAX_TYPES.C.rate,
    taxRtD: TAX_TYPES.D.rate,
    taxRtE: TAX_TYPES.E.rate,
    taxAmtA: sum("A", "taxAmt"),
    taxAmtB: sum("B", "taxAmt"),
    taxAmtC: sum("C", "taxAmt"),
    taxAmtD: sum("D", "taxAmt"),
    taxAmtE: sum("E", "taxAmt"),
    totTaxblAmt: r2(items.reduce((a, i) => a + i.taxblAmt, 0)),
    totTaxAmt: r2(items.reduce((a, i) => a + i.taxAmt, 0)),
    totAmt: r2(items.reduce((a, i) => a + i.totAmt, 0)),
    prchrAcptcYn: "N",
    remark: kind === "R" ? `Credit note for ${sale.number}` : sale.number,
    regrId: cashier?.username ?? `${BRAND.storageKey}-pos`,
    regrNm: cashier?.name ?? BRAND.tillAppName,
    modrId: cashier?.username ?? `${BRAND.storageKey}-pos`,
    modrNm: cashier?.name ?? BRAND.tillAppName,
    receipt: {
      custTin: cust?.kraPin ?? null,
      custMblNo: (cust?.phone ?? sale.customerPhone) || null,
      rptNo: invoiceNo,
      rcptPbctDt: kraDateTime(now),
      trdeNm: biz.name,
      adrs: biz.address,
      topMsg: `${biz.name}, ${biz.address}`,
      btmMsg: "Thank you for shopping with us",
      prchrAcptcYn: "N",
    },
    itemList: items,
  };
}

const qrUrl = (signature: string) => {
  const c = etimsConfig();
  return `${c.qrBase}${c.pin}${c.branchId}${signature}`;
};

export type SignOutcome = { status: string; data?: EtimsSignature | null; error?: string | null };

/**
 * Sign one sale with eTIMS. Safe to call repeatedly: a signed sale is left alone and two callers
 * can't sign the same sale at once.
 */
export async function signSale(saleId: string): Promise<SignOutcome> {
  const c = etimsConfig();
  const p = provider();
  const [current] = await db.select({ status: s.sales.status, etimsStatus: s.sales.etimsStatus, etimsData: s.sales.etimsData }).from(s.sales).where(eq(s.sales.id, saleId));
  if (!current) return { status: "missing" };
  if (!p || !(SIGNABLE as readonly string[]).includes(current.status)) return { status: current.etimsStatus, data: current.etimsData };
  if (current.etimsStatus === "signed") return { status: "signed", data: current.etimsData };

  // claim it (a stuck "signing" older than 2 minutes can be reclaimed)
  const claimed = await db.execute(sql`
    update sales set etims_status = 'signing', etims_attempts = etims_attempts + 1, updated_at = now()
    where id = ${saleId} and (etims_status in ('off','pending','failed') or (etims_status = 'signing' and updated_at < now() - interval '2 minutes'))
    returning etims_invoice_no`);
  if (!claimed.rows.length) return { status: "signing" };

  try {
    const data = await loadSale(saleId);
    if (!data) throw new EtimsError("Sale not found", false);
    let invoiceNo = (claimed.rows[0] as { etims_invoice_no: number | null }).etims_invoice_no;
    if (!invoiceNo) {
      invoiceNo = await nextInvoiceNo();
      await db.update(s.sales).set({ etimsInvoiceNo: invoiceNo }).where(eq(s.sales.id, saleId));
    }
    await ensureItems(data);
    const fresh = (await loadSale(saleId))!; // reload item codes just registered
    const signed = await p.signSale(buildPayload(fresh, invoiceNo, "S"));
    const etimsData: EtimsSignature = { ...signed, invoiceNo, qrUrl: qrUrl(signed.signature), mode: c.mode === "live" ? "live" : "test" };
    await db.update(s.sales).set({ etimsStatus: "signed", etimsData, etimsError: null }).where(eq(s.sales.id, saleId));
    return { status: "signed", data: etimsData };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const retryable = !(e instanceof EtimsError) || e.retryable;
    await db.update(s.sales).set({ etimsStatus: retryable ? "pending" : "failed", etimsError: msg.slice(0, 500) }).where(eq(s.sales.id, saleId));
    return { status: retryable ? "pending" : "failed", error: msg };
  }
}

/** Mark a new sale as waiting for eTIMS (when eTIMS is on). */
export async function queueSale(saleId: string) {
  if (etimsConfig().mode === "off") return;
  await db.update(s.sales).set({ etimsStatus: "pending" }).where(and(eq(s.sales.id, saleId), eq(s.sales.etimsStatus, "off")));
}

/** Sign within a time limit so the till isn't kept waiting; anything slower carries on in the background. */
export async function signSaleWithin(saleId: string, ms = 8000): Promise<SignOutcome> {
  if (etimsConfig().mode === "off") return { status: "off" };
  await queueSale(saleId);
  const work = signSale(saleId);
  const timeout = new Promise<SignOutcome>((r) => setTimeout(() => r({ status: "pending" }), ms));
  return Promise.race([work, timeout]);
}

/** Retry everything still waiting (oldest first). */
export async function retryPending(limit = 25) {
  if (etimsConfig().mode === "off") return { tried: 0, signed: 0 };
  const rows = await db
    .select({ id: s.sales.id })
    .from(s.sales)
    .where(and(inArray(s.sales.etimsStatus, ["pending", "signing"]), inArray(s.sales.status, [...SIGNABLE])))
    .orderBy(s.sales.soldAt)
    .limit(limit);
  let signed = 0;
  for (const r of rows) if ((await signSale(r.id)).status === "signed") signed++;
  return { tried: rows.length, signed };
}

/** A signed sale that is voided needs a credit note in eTIMS. */
export async function refundSale(saleId: string): Promise<SignOutcome> {
  const p = provider();
  const c = etimsConfig();
  const data = await loadSale(saleId);
  if (!p || !data?.sale.etimsData || data.sale.etimsRefund) return { status: data?.sale.etimsRefund ? "refunded" : "skipped" };
  try {
    const invoiceNo = await nextInvoiceNo();
    const signed = await p.signSale(buildPayload(data, invoiceNo, "R", data.sale.etimsData));
    const refund: EtimsSignature = { ...signed, invoiceNo, qrUrl: qrUrl(signed.signature), mode: c.mode === "live" ? "live" : "test" };
    await db.update(s.sales).set({ etimsRefund: refund, etimsError: null }).where(eq(s.sales.id, saleId));
    return { status: "refunded", data: refund };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await db.update(s.sales).set({ etimsError: `Credit note not issued: ${msg}`.slice(0, 500) }).where(eq(s.sales.id, saleId));
    return { status: "failed", error: msg };
  }
}

/** Counts for the eTIMS page and dashboard. */
export async function etimsCounts() {
  const r = await db.execute(sql`
    select count(*) filter (where etims_status = 'signed')::int signed,
           count(*) filter (where etims_status in ('pending','signing'))::int pending,
           count(*) filter (where etims_status = 'failed')::int failed,
           count(*) filter (where etims_status = 'signed' and (sold_at at time zone 'Africa/Nairobi')::date = (now() at time zone 'Africa/Nairobi')::date)::int signed_today,
           count(*) filter (where etims_refund is not null)::int credit_notes
    from sales where status in ('completed','fulfilled','voided','cancelled')`);
  const items = await db.execute(sql`select count(*) filter (where etims_registered_at is not null)::int registered, count(*)::int total from skus where active`);
  return { ...(r.rows[0] as { signed: number; pending: number; failed: number; signed_today: number; credit_notes: number }), ...(items.rows[0] as { registered: number; total: number }) };
}

