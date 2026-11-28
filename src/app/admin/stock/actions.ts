"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db, schema as s } from "@/db";
import { getUser, isManager } from "@/server/auth";
import { applyMovement, setCount } from "@/server/stock";
import { eq, sql } from "drizzle-orm";

async function manager() {
  const u = await getUser();
  if (!u || !isManager(u)) throw new Error("Managers only");
  return u;
}

const adjustSchema = z.object({
  skuId: z.coerce.number().int(),
  locationId: z.coerce.number().int(),
  mode: z.enum(["count", "add", "remove"]),
  qty: z.coerce.number().min(0),
  reason: z.enum(["count", "adjustment", "damage", "return"]),
  note: z.string().max(300).optional(),
});

export async function adjustStock(formData: FormData) {
  const u = await manager();
  const f = adjustSchema.parse(Object.fromEntries(formData));
  await db.transaction(async (tx) => {
    if (f.mode === "count") await setCount(tx, f.skuId, f.locationId, f.qty, u.id, f.note);
    else
      await applyMovement(tx, {
        skuId: f.skuId,
        locationId: f.locationId,
        qtyDelta: f.mode === "add" ? f.qty : -f.qty,
        reason: f.reason === "count" ? "adjustment" : f.reason,
        userId: u.id,
        note: f.note,
      });
  });
  revalidatePath(`/admin/stock/${f.skuId}`);
}

const receiveSchema = z.object({
  locationId: z.number().int(),
  /** an existing supplier, or a new one typed in on the receive page */
  supplierId: z.number().int().nullable(),
  newSupplier: z
    .object({ name: z.string().trim().min(2).max(120), phone: z.string().trim().max(30).optional(), termsDays: z.number().int().min(0).max(365) })
    .nullable()
    .optional(),
  reference: z.string().max(120).optional(),
  note: z.string().max(500).optional(),
  updateCost: z.boolean().default(true),
  /** "account" = pay later on the supplier's terms; "paid" = paid on delivery */
  settlement: z.enum(["account", "paid"]).default("account"),
  payMethod: z.enum(["bank", "mpesa", "cash", "cheque"]).optional(),
  payReference: z.string().max(80).optional(),
  lines: z
    .array(
      z.object({
        skuId: z.number().int(),
        qty: z.number().positive(),
        unitCost: z.number().int().min(0).nullable(),
        batchNo: z.string().trim().max(60).optional(),
        expiresOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("")),
      }),
    )
    .min(1),
});

export async function receiveStock(json: string) {
  const u = await manager();
  const f = receiveSchema.parse(JSON.parse(json));
  const id = await db.transaction(async (tx) => {
    let supplierId = f.supplierId;
    if (!supplierId && f.newSupplier) {
      const [existing] = await tx.select().from(s.suppliers).where(sql`lower(${s.suppliers.name}) = lower(${f.newSupplier.name})`);
      supplierId =
        existing?.id ??
        (
          await tx
            .insert(s.suppliers)
            .values({ name: f.newSupplier.name, phone: f.newSupplier.phone || null, termsDays: f.newSupplier.termsDays })
            .returning({ id: s.suppliers.id })
        )[0].id;
      if (existing && !existing.active) await tx.update(s.suppliers).set({ active: true }).where(eq(s.suppliers.id, existing.id));
    }
    const [sup] = supplierId ? await tx.select().from(s.suppliers).where(eq(s.suppliers.id, supplierId)) : [];
    if (supplierId && !sup) throw new Error("That supplier no longer exists");

    const total = Math.round(f.lines.reduce((a, l) => a + l.qty * (l.unitCost ?? 0), 0));
    const dueDate = sup ? new Date(Date.now() + sup.termsDays * 86400_000) : null;
    const [gr] = await tx
      .insert(s.goodsReceipts)
      .values({ supplierId, locationId: f.locationId, reference: f.reference || null, note: f.note || null, total, dueDate, userId: u.id })
      .returning();
    for (const l of f.lines) {
      await applyMovement(tx, { skuId: l.skuId, locationId: f.locationId, qtyDelta: l.qty, reason: "receive", receiptId: gr.id, unitCost: l.unitCost, userId: u.id, note: f.reference || null, batch: { batchNo: l.batchNo || null, expiresOn: l.expiresOn || null } });
      if (f.updateCost && l.unitCost != null) await tx.update(s.skus).set({ cost: l.unitCost }).where(eq(s.skus.id, l.skuId));
    }

    // what the business now owes the supplier
    if (sup && total > 0) {
      await tx.insert(s.supplierLedger).values({
        supplierId: sup.id,
        kind: "invoice",
        amount: total,
        receiptId: gr.id,
        reference: f.reference || null,
        dueDate,
        note: `Delivery #${gr.id}`,
        userId: u.id,
      });
      if (f.settlement === "paid") {
        await tx.insert(s.supplierLedger).values({
          supplierId: sup.id,
          kind: "payment",
          amount: -total,
          receiptId: gr.id,
          method: f.payMethod ?? "cash",
          reference: f.payReference?.toUpperCase() || null,
          note: `Paid on delivery #${gr.id}`,
          userId: u.id,
        });
      }
    }
    return gr.id;
  });
  revalidatePath("/admin/stock");
  revalidatePath("/admin/suppliers");
  redirect(`/admin/stock?received=${id}`);
}

/** Take one batch off the shelf (expired, leaking, damaged). */
export async function writeOffBatch(formData: FormData) {
  const u = await manager();
  const f = z
    .object({ batchId: z.coerce.number().int(), qty: z.coerce.number().positive(), reason: z.enum(["expired", "damage"]), note: z.string().max(300).optional() })
    .parse(Object.fromEntries(formData));
  await db.transaction(async (tx) => {
    const [b] = await tx.select().from(s.stockBatches).where(eq(s.stockBatches.id, f.batchId)).for("update");
    if (!b) throw new Error("Batch not found");
    if (f.qty > Number(b.qtyLeft)) throw new Error(`Only ${b.qtyLeft} left in this batch`);
    await applyMovement(tx, {
      skuId: b.skuId,
      locationId: b.locationId,
      qtyDelta: -f.qty,
      reason: f.reason,
      batchId: b.id,
      userId: u.id,
      note: [`Batch ${b.batchNo ?? `#${b.id}`}${b.expiresOn ? `, expiry ${b.expiresOn}` : ""}`, f.note].filter(Boolean).join(": "),
    });
  });
  revalidatePath("/admin/stock/expiry");
  revalidatePath(`/admin/stock/batches/${f.batchId}`);
}
