"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db, schema as s } from "@/db";
import { getUser, isManager } from "@/server/auth";
import { applyMovement, setCount } from "@/server/stock";
import { eq } from "drizzle-orm";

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
  supplier: z.string().max(120).optional(),
  reference: z.string().max(120).optional(),
  note: z.string().max(500).optional(),
  updateCost: z.boolean().default(true),
  lines: z.array(z.object({ skuId: z.number().int(), qty: z.number().positive(), unitCost: z.number().int().min(0).nullable() })).min(1),
});

export async function receiveStock(json: string) {
  const u = await manager();
  const f = receiveSchema.parse(JSON.parse(json));
  const id = await db.transaction(async (tx) => {
    let supplierId: number | null = null;
    if (f.supplier?.trim()) {
      const [sup] = await tx
        .insert(s.suppliers)
        .values({ name: f.supplier.trim() })
        .onConflictDoUpdate({ target: s.suppliers.name, set: { name: f.supplier.trim() } })
        .returning();
      supplierId = sup.id;
    }
    const [gr] = await tx
      .insert(s.goodsReceipts)
      .values({ supplierId, locationId: f.locationId, reference: f.reference || null, note: f.note || null, userId: u.id })
      .returning();
    for (const l of f.lines) {
      await applyMovement(tx, { skuId: l.skuId, locationId: f.locationId, qtyDelta: l.qty, reason: "receive", receiptId: gr.id, unitCost: l.unitCost, userId: u.id, note: f.reference || null });
      if (f.updateCost && l.unitCost != null) await tx.update(s.skus).set({ cost: l.unitCost }).where(eq(s.skus.id, l.skuId));
    }
    return gr.id;
  });
  revalidatePath("/admin/stock");
  redirect(`/admin/stock?received=${id}`);
}
