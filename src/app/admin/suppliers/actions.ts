"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { eq, sql } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { getUser, isManager } from "@/server/auth";

async function manager() {
  const u = await getUser();
  if (!u || !isManager(u)) throw new Error("Managers only");
  return u;
}

const opt = z.string().trim().max(500).optional().or(z.literal(""));
const supplierInput = z.object({
  name: z.string().trim().min(2, "Enter the supplier's name").max(120),
  contactName: opt,
  phone: z.string().trim().max(30).optional().or(z.literal("")),
  email: z.string().trim().email().max(200).optional().or(z.literal("")),
  address: opt,
  paymentDetails: opt,
  termsDays: z.coerce.number().int().min(0).max(365).default(30),
  notes: opt,
});
const clean = (f: z.infer<typeof supplierInput>) => ({
  name: f.name,
  contactName: f.contactName || null,
  phone: f.phone || null,
  email: f.email || null,
  address: f.address || null,
  paymentDetails: f.paymentDetails || null,
  termsDays: f.termsDays,
  notes: f.notes || null,
});

export async function addSupplier(formData: FormData) {
  await manager();
  const f = supplierInput.parse(Object.fromEntries(formData));
  const [existing] = await db.select().from(s.suppliers).where(sql`lower(${s.suppliers.name}) = lower(${f.name})`);
  if (existing) {
    if (!existing.active) await db.update(s.suppliers).set({ active: true }).where(eq(s.suppliers.id, existing.id));
    redirect(`/admin/suppliers/${existing.id}`);
  }
  const [row] = await db.insert(s.suppliers).values(clean(f)).returning({ id: s.suppliers.id });
  redirect(`/admin/suppliers/${row.id}`);
}

export async function updateSupplier(formData: FormData) {
  await manager();
  const f = supplierInput.extend({ id: z.coerce.number().int() }).parse(Object.fromEntries(formData));
  const [clash] = await db.select({ id: s.suppliers.id }).from(s.suppliers).where(sql`lower(${s.suppliers.name}) = lower(${f.name}) and ${s.suppliers.id} <> ${f.id}`);
  if (clash) throw new Error("Another supplier already has that name");
  await db.update(s.suppliers).set(clean(f)).where(eq(s.suppliers.id, f.id));
  revalidatePath(`/admin/suppliers/${f.id}`);
  revalidatePath("/admin/suppliers");
}

/**
 * Remove a supplier. One with no deliveries or payments is deleted outright; one with history
 * is archived (hidden from lists and the receive page) so past deliveries keep their supplier.
 * A supplier that is still owed money can't be removed.
 */
export async function removeSupplier(formData: FormData) {
  await manager();
  const id = z.coerce.number().int().parse(formData.get("id"));
  const [{ owed, entries, receipts }] = (
    await db.execute(sql`
      select coalesce((select sum(amount) from supplier_ledger where supplier_id = ${id}), 0)::int owed,
             (select count(*) from supplier_ledger where supplier_id = ${id})::int entries,
             (select count(*) from goods_receipts where supplier_id = ${id})::int receipts`)
  ).rows as { owed: number; entries: number; receipts: number }[];
  if (owed !== 0) throw new Error(`This supplier is still owed KES ${owed.toLocaleString("en-KE")}. Settle or adjust the balance first.`);
  if (entries === 0 && receipts === 0) await db.delete(s.suppliers).where(eq(s.suppliers.id, id));
  else await db.update(s.suppliers).set({ active: false }).where(eq(s.suppliers.id, id));
  revalidatePath("/admin/suppliers");
  redirect("/admin/suppliers");
}

export async function restoreSupplier(formData: FormData) {
  await manager();
  const id = z.coerce.number().int().parse(formData.get("id"));
  await db.update(s.suppliers).set({ active: true }).where(eq(s.suppliers.id, id));
  revalidatePath(`/admin/suppliers/${id}`);
  revalidatePath("/admin/suppliers");
}

export async function paySupplier(formData: FormData) {
  const u = await manager();
  const f = z
    .object({
      supplierId: z.coerce.number().int(),
      amount: z.coerce.number().int().positive("Enter an amount"),
      method: z.enum(["bank", "mpesa", "cash", "cheque"]),
      reference: z.string().trim().max(80).optional(),
      paidOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("")),
      note: z.string().trim().max(300).optional(),
    })
    .parse(Object.fromEntries(formData));
  const when = f.paidOn ? new Date(`${f.paidOn}T12:00:00+03:00`) : new Date();
  await db.insert(s.supplierLedger).values({
    supplierId: f.supplierId,
    kind: "payment",
    amount: -f.amount,
    method: f.method,
    reference: f.reference?.toUpperCase() || null,
    note: f.note || null,
    userId: u.id,
    createdAt: when,
  });
  revalidatePath(`/admin/suppliers/${f.supplierId}`);
  revalidatePath("/admin/suppliers");
}

/** Credit note (returned goods, price correction) or an opening balance. Positive = the business owes more. */
export async function adjustSupplier(formData: FormData) {
  const u = await manager();
  const f = z
    .object({
      supplierId: z.coerce.number().int(),
      amount: z.coerce.number().int().refine((n) => n !== 0, "Amount can't be 0"),
      note: z.string().trim().min(3, "Give a reason").max(300),
    })
    .parse(Object.fromEntries(formData));
  const [sup] = await db.select({ termsDays: s.suppliers.termsDays }).from(s.suppliers).where(eq(s.suppliers.id, f.supplierId));
  await db.insert(s.supplierLedger).values({
    supplierId: f.supplierId,
    kind: "adjustment",
    amount: f.amount,
    note: f.note,
    // an opening balance is due on the supplier's normal terms
    dueDate: f.amount > 0 ? new Date(Date.now() + (sup?.termsDays ?? 30) * 86400_000) : null,
    userId: u.id,
  });
  revalidatePath(`/admin/suppliers/${f.supplierId}`);
  revalidatePath("/admin/suppliers");
}
