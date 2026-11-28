import "server-only";
import { z } from "zod";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db, schema as s, type Tx } from "@/db";
import { applyMovement } from "./stock";
import { balanceOf, cleanPhone, methodFamily } from "./customers";
import { effectiveTaxType } from "@/lib/tax";
import { etimsConfig } from "./etims/config";

const vatRegistered = () => etimsConfig().vatRegistered;

/* ------------------------------------------------------------------ */
/* Input schemas                                                       */
/* ------------------------------------------------------------------ */

const colourSnap = z.object({
  id: z.number().int().optional(),
  chart: z.string(),
  code: z.string(),
  name: z.string(),
  hex: z.string(),
});

export const saleLineInput = z.object({
  skuId: z.number().int(),
  description: z.string().min(1).max(300),
  qty: z.number().positive().max(100000),
  unitPrice: z.number().int().min(0),
  /** shelf price before a bulk price or deal (older tills don't send it) */
  listPrice: z.number().int().min(0).nullish(),
  priceRule: z.enum(["bulk", "deal"]).nullish(),
  priceNote: z.string().max(160).nullish(),
  dealId: z.number().int().nullish(),
  tintFee: z.number().int().min(0).default(0),
  discount: z.number().int().min(0).default(0),
  colour: colourSnap.nullish(),
  baseName: z.string().nullish(),
  formula: z.unknown().optional(),
});

export const paymentInput = z.object({
  method: z.enum(["cash", "mpesa_stk", "mpesa_manual", "card", "credit"]),
  amount: z.number().int().positive(),
  tendered: z.number().int().optional(),
  reference: z.string().max(64).optional(),
  phone: z.string().max(20).optional(),
  checkoutRequestId: z.string().max(100).optional(),
});

export const posSaleInput = z.object({
  id: z.string().uuid(),
  number: z.string().regex(/^[A-Z0-9]{1,6}-\d{1,9}$/),
  terminalCode: z.string(),
  soldAt: z.string().datetime({ offset: true }),
  customerId: z.number().int().nullish(),
  customerName: z.string().max(120).nullish(),
  customerPhone: z.string().max(20).nullish(),
  note: z.string().max(500).nullish(),
  discount: z.number().int().min(0).default(0),
  lines: z.array(saleLineInput).min(1).max(200),
  payments: z.array(paymentInput).min(1).max(10),
});
export type PosSaleInput = z.infer<typeof posSaleInput>;

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

export function lineTotal(l: { qty: number; unitPrice: number; tintFee: number; discount: number }) {
  return Math.round(l.qty * (l.unitPrice + l.tintFee)) - l.discount;
}

export async function nextNumber(tx: Tx, key: string): Promise<number> {
  const res = await tx.execute(sql`
    insert into counters (key, value) values (${key}, 1)
    on conflict (key) do update set value = counters.value + 1
    returning value
  `);
  return Number((res.rows[0] as { value: number }).value);
}

/** Verify a payment against what M-Pesa told us. Returns the status to store. */
async function verifyPayment(tx: Tx, p: z.infer<typeof paymentInput>) {
  if (p.method === "cash" || p.method === "card" || p.method === "credit") {
    return { status: "confirmed" as const, reference: p.reference ?? null, meta: null };
  }
  if (p.method === "mpesa_stk") {
    if (!p.checkoutRequestId) throw new SaleError("M-Pesa payment is missing its checkout request id");
    const [cb] = await tx
      .select()
      .from(s.mpesaEvents)
      .where(and(eq(s.mpesaEvents.kind, "stk_callback"), eq(s.mpesaEvents.checkoutRequestId, p.checkoutRequestId)))
      .orderBy(desc(s.mpesaEvents.id))
      .limit(1);
    const payload = cb?.payload as { ResultCode?: number } | undefined;
    if (!cb || payload?.ResultCode !== 0) throw new SaleError("M-Pesa payment has not been confirmed");
    if ((cb.amount ?? 0) < p.amount) throw new SaleError(`M-Pesa confirmed KES ${cb.amount}, not ${p.amount}`);
    const used = await tx
      .select({ id: s.payments.id })
      .from(s.payments)
      .where(eq(s.payments.checkoutRequestId, p.checkoutRequestId));
    if (used.length) throw new SaleError("That M-Pesa payment is already attached to another sale");
    return { status: "confirmed" as const, reference: cb.transId, meta: null };
  }
  // mpesa_manual: cashier typed the code from the customer's SMS. Confirm if a C2B
  // notification with that code has arrived; otherwise keep it pending for reconciliation.
  const ref = (p.reference ?? "").trim().toUpperCase();
  if (!/^[A-Z0-9]{8,12}$/.test(ref)) throw new SaleError("Enter the M-Pesa transaction code (e.g. SKL3ABCD12)");
  const dup = await tx.select({ id: s.payments.id }).from(s.payments).where(eq(s.payments.reference, ref));
  if (dup.length) throw new SaleError(`M-Pesa code ${ref} has already been used on another sale`);
  const [c2b] = await tx
    .select()
    .from(s.mpesaEvents)
    .where(and(eq(s.mpesaEvents.kind, "c2b_confirmation"), eq(s.mpesaEvents.transId, ref)))
    .limit(1);
  return { status: c2b ? ("confirmed" as const) : ("pending" as const), reference: ref, meta: null };
}

export class SaleError extends Error {}

/* ------------------------------------------------------------------ */
/* POS sale                                                            */
/* ------------------------------------------------------------------ */

/**
 * Record a POS sale. Idempotent on sale.id so an offline till can retry safely.
 * Prices come from the till (it may have been selling offline on an older price list);
 * differences from the current price are kept on the line for review.
 */
export async function recordPosSale(input: PosSaleInput, cashierId: number) {
  const existing = await db.select({ id: s.sales.id, number: s.sales.number }).from(s.sales).where(eq(s.sales.id, input.id));
  if (existing.length) return { id: existing[0].id, number: existing[0].number, duplicate: true };

  return db.transaction(async (tx) => {
    const [terminal] = await tx.select().from(s.terminals).where(eq(s.terminals.code, input.terminalCode));
    if (!terminal || !terminal.active) throw new SaleError(`Unknown till ${input.terminalCode}`);

    const skuIds = [...new Set(input.lines.map((l) => l.skuId))];
    const skuRows = await tx
      .select({ id: s.skus.id, price: s.skus.price, allowFraction: s.skus.allowFraction, cost: s.skus.cost, taxType: s.products.taxType })
      .from(s.skus)
      .innerJoin(s.products, eq(s.products.id, s.skus.productId))
      .where(inArray(s.skus.id, skuIds));
    const skuMap = new Map(skuRows.map((r) => [r.id, r]));

    // only keep deal links that exist (a till could hold a deal that was since deleted)
    const dealIds = [...new Set(input.lines.map((l) => l.dealId).filter((d): d is number => d != null))];
    const knownDeals = new Set(dealIds.length ? (await tx.select({ id: s.deals.id }).from(s.deals).where(inArray(s.deals.id, dealIds))).map((d) => d.id) : []);

    let subtotal = 0;
    for (const l of input.lines) {
      const sku = skuMap.get(l.skuId);
      if (!sku) throw new SaleError(`Unknown product (SKU ${l.skuId}). Refresh the till.`);
      if (!sku.allowFraction && !Number.isInteger(l.qty)) throw new SaleError(`${l.description}: whole quantities only`);
      subtotal += lineTotal(l);
    }
    const total = subtotal - input.discount;
    if (total < 0) throw new SaleError("Discount is larger than the sale");

    const paid = input.payments.reduce((a, p) => a + p.amount, 0);
    if (paid < total) throw new SaleError(`Payments (KES ${paid}) do not cover the total (KES ${total})`);

    // Customer & credit
    const creditAmount = input.payments.filter((p) => p.method === "credit").reduce((a, p) => a + p.amount, 0);
    const customer = input.customerId
      ? (await tx.select().from(s.customers).where(eq(s.customers.id, input.customerId)).for("update"))[0]
      : undefined;
    if (input.customerId && !customer) throw new SaleError("That customer no longer exists. Refresh the till.");
    if (creditAmount > 0) {
      if (!customer) throw new SaleError("Choose a customer to sell on credit");
      if (!customer.creditAllowed) throw new SaleError(`${customer.name} is not set up for credit`);
      // Only enforce the limit for live sales; a sale made offline has already left the shop.
      const fresh = Date.now() - new Date(input.soldAt).getTime() < 10 * 60_000;
      const owed = await balanceOf(tx, customer.id);
      if (fresh && customer.creditLimit > 0 && owed + creditAmount > customer.creditLimit) {
        throw new SaleError(`${customer.name} would owe KES ${(owed + creditAmount).toLocaleString()}, over their KES ${customer.creditLimit.toLocaleString()} limit`);
      }
    }

    const verified = [];
    for (const p of input.payments) verified.push({ ...p, ...(await verifyPayment(tx, p)) });

    // receipt numbers are generated on the till; on a clash keep both by suffixing
    let number = input.number;
    const clash = await tx.select({ id: s.sales.id }).from(s.sales).where(eq(s.sales.number, number));
    if (clash.length) number = `${number}-${input.id.slice(0, 4).toUpperCase()}`;

    await tx.insert(s.sales).values({
      id: input.id,
      number,
      channel: "pos",
      status: "completed",
      locationId: terminal.locationId,
      terminalId: terminal.id,
      cashierId,
      customerId: customer?.id ?? null,
      customerName: input.customerName || customer?.name || null,
      customerPhone: input.customerPhone || customer?.phone || null,
      note: input.note ?? null,
      subtotal,
      discount: input.discount,
      total,
      paid,
      soldAt: new Date(input.soldAt),
    });

    await tx.insert(s.saleLines).values(
      input.lines.map((l) => ({
        saleId: input.id,
        skuId: l.skuId,
        description: l.description,
        qty: l.qty,
        unitPrice: l.unitPrice,
        tintFee: l.tintFee,
        discount: l.discount,
        lineTotal: lineTotal(l),
        listPrice: l.listPrice ?? l.unitPrice,
        priceRule: l.priceRule && (l.listPrice ?? l.unitPrice) > l.unitPrice ? l.priceRule : null,
        priceNote: l.priceRule && (l.listPrice ?? l.unitPrice) > l.unitPrice ? (l.priceNote ?? null) : null,
        dealId: l.priceRule === "deal" && l.dealId != null && knownDeals.has(l.dealId) ? l.dealId : null,
        unitCost: skuMap.get(l.skuId)?.cost ?? null,
        taxType: effectiveTaxType(skuMap.get(l.skuId)?.taxType, vatRegistered()),
        colourId: l.colour?.id ?? null,
        colourChart: l.colour?.chart ?? null,
        colourCode: l.colour?.code ?? null,
        colourName: l.colour?.name ?? null,
        colourHex: l.colour?.hex ?? null,
        baseName: l.baseName ?? null,
        formula: (l.formula as object) ?? null,
      })),
    );

    await tx.insert(s.payments).values(
      verified.map((p) => ({
        saleId: input.id,
        method: p.method,
        status: p.status,
        amount: p.amount,
        tendered: p.tendered ?? null,
        reference: p.reference,
        phone: p.phone ?? null,
        checkoutRequestId: p.checkoutRequestId ?? null,
        confirmedAt: p.status === "confirmed" ? new Date() : null,
      })),
    );

    let negative = false;
    for (const l of input.lines) {
      const r = await applyMovement(tx, {
        skuId: l.skuId,
        locationId: terminal.locationId,
        qtyDelta: -l.qty,
        reason: "sale",
        saleId: input.id,
        userId: cashierId,
      });
      if (r.qtyAfter < 0) negative = true;
    }
    if (negative) await tx.update(s.sales).set({ stockWarning: true }).where(eq(s.sales.id, input.id));

    let customerBalance: number | null = null;
    if (customer) {
      if (creditAmount > 0) {
        await tx.insert(s.customerLedger).values({
          customerId: customer.id,
          kind: "charge",
          amount: creditAmount,
          saleId: input.id,
          note: `Receipt ${number}`,
          userId: cashierId,
        });
      }
      // remember how they like to pay: the method that covered most of this sale
      const main = [...input.payments].sort((a, b) => b.amount - a.amount)[0];
      const stkPhone = cleanPhone(input.payments.find((p) => p.method === "mpesa_stk")?.phone);
      await tx
        .update(s.customers)
        .set({
          preferredMethod: methodFamily(main.method),
          ...(stkPhone ? { mpesaPhone: stkPhone } : {}),
          lastPurchaseAt: new Date(input.soldAt),
          updatedAt: new Date(),
        })
        .where(eq(s.customers.id, customer.id));
      customerBalance = await balanceOf(tx, customer.id);
    }

    await tx.update(s.terminals).set({ lastSeenAt: new Date() }).where(eq(s.terminals.id, terminal.id));
    return { id: input.id, number, duplicate: false, stockWarning: negative, customerBalance };
  });
}

/** Void a completed sale and put the stock back. Managers only (enforced by caller). */
export async function voidSale(saleId: string, userId: number, reason: string) {
  return db.transaction(async (tx) => {
    const [sale] = await tx.select().from(s.sales).where(eq(s.sales.id, saleId)).for("update");
    if (!sale) throw new SaleError("Sale not found");
    if (sale.status === "voided" || sale.status === "cancelled") throw new SaleError("Already voided");
    const lines = await tx.select().from(s.saleLines).where(eq(s.saleLines.saleId, saleId));
    const reasonCode = sale.channel === "web" ? "web_order_cancel" : "sale_void";
    for (const l of lines) {
      await applyMovement(tx, {
        skuId: l.skuId,
        locationId: sale.locationId,
        qtyDelta: Number(l.qty),
        reason: reasonCode,
        saleId,
        userId,
        note: reason,
      });
    }
    // take back anything this sale put on the customer's account
    if (sale.customerId) {
      const r = await tx.execute(sql`select coalesce(sum(amount),0)::int c from customer_ledger where sale_id = ${saleId}`);
      const onAccount = Number((r.rows[0] as { c: number }).c);
      if (onAccount !== 0) {
        await tx.insert(s.customerLedger).values({
          customerId: sale.customerId,
          kind: "adjustment",
          amount: -onAccount,
          saleId,
          note: `Sale ${sale.number} voided: ${reason}`,
          userId,
        });
      }
    }
    await tx
      .update(s.sales)
      .set({
        status: sale.channel === "web" ? "cancelled" : "voided",
        note: [sale.note, `Voided: ${reason}`].filter(Boolean).join("\n"),
        voidedAt: new Date(),
        voidedBy: userId,
        updatedAt: new Date(),
      })
      .where(eq(s.sales.id, saleId));
  });
}
