"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { getUser, isManager } from "@/server/auth";
import { voidSale } from "@/server/sales";
import { refundSale, signSale, signSaleWithin } from "@/server/etims";

async function manager() {
  const u = await getUser();
  if (!u || !isManager(u)) throw new Error("Managers only");
  return u;
}

export async function voidSaleAction(formData: FormData) {
  const u = await manager();
  const { id, reason } = z.object({ id: z.string().uuid(), reason: z.string().min(3).max(200) }).parse(Object.fromEntries(formData));
  await voidSale(id, u.id, reason);
  // a sale KRA already signed needs a credit note
  await refundSale(id);
  revalidatePath(`/admin/sales/${id}`);
  revalidatePath("/admin/orders");
}

const STEP = z.enum(["confirmed", "fulfilled"]);

/** Web order workflow: open → confirmed → (payment recorded) → fulfilled. */
export async function setOrderStatus(formData: FormData) {
  await manager();
  const { id, status } = z.object({ id: z.string().uuid(), status: STEP }).parse(Object.fromEntries(formData));
  const [sale] = await db.select().from(s.sales).where(eq(s.sales.id, id));
  if (!sale || sale.channel !== "web") throw new Error("Not a web order");
  if (status === "fulfilled" && sale.paid < sale.total) throw new Error("Record payment before marking as collected/delivered");
  await db.update(s.sales).set({ status, updatedAt: new Date() }).where(eq(s.sales.id, id));
  // a web order becomes a sale for KRA when the customer collects / receives it
  if (status === "fulfilled") await signSaleWithin(id);
  revalidatePath("/admin/orders");
  revalidatePath(`/admin/sales/${id}`);
}

export async function recordOrderPayment(formData: FormData) {
  await manager();
  const f = z
    .object({
      id: z.string().uuid(),
      method: z.enum(["cash", "mpesa_manual", "card"]),
      amount: z.coerce.number().int().positive(),
      reference: z.string().max(64).optional(),
    })
    .parse(Object.fromEntries(formData));
  await db.transaction(async (tx) => {
    const [sale] = await tx.select().from(s.sales).where(eq(s.sales.id, f.id)).for("update");
    if (!sale) throw new Error("Order not found");
    const ref = f.reference?.trim().toUpperCase() || null;
    const [c2b] = ref && f.method === "mpesa_manual" ? await tx.select().from(s.mpesaEvents).where(eq(s.mpesaEvents.transId, ref)) : [];
    const status = f.method === "mpesa_manual" && !c2b ? "pending" : "confirmed";
    await tx.insert(s.payments).values({ saleId: f.id, method: f.method, amount: f.amount, reference: ref, status, confirmedAt: status === "confirmed" ? new Date() : null });
    await tx.update(s.sales).set({ paid: sale.paid + f.amount, status: sale.status === "open" ? "confirmed" : sale.status, updatedAt: new Date() }).where(eq(s.sales.id, f.id));
  });
  revalidatePath(`/admin/sales/${f.id}`);
  revalidatePath("/admin/orders");
}

export async function confirmManualPayment(formData: FormData) {
  await manager();
  const { id } = z.object({ id: z.coerce.number().int() }).parse(Object.fromEntries(formData));
  await db.update(s.payments).set({ status: "confirmed", confirmedAt: new Date(), meta: { confirmedBy: "manager" } }).where(eq(s.payments.id, id));
  revalidatePath("/admin/payments");
}

/** Retry KRA signing for one sale (from the sale page). */
export async function retryEtims(formData: FormData) {
  await manager();
  const id = z.string().uuid().parse(formData.get("id"));
  await signSale(id);
  revalidatePath(`/admin/sales/${id}`);
}
