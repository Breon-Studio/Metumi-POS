"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, desc, eq, or } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { getUser, isManager } from "@/server/auth";
import { balanceOf, cleanPhone, createCustomer, customerInput } from "@/server/customers";

async function manager() {
  const u = await getUser();
  if (!u || !isManager(u)) throw new Error("Managers only");
  return u;
}

const bool = z.preprocess((v) => v === "on" || v === "true", z.boolean());

export async function addCustomer(formData: FormData) {
  await manager();
  const f = customerInput
    .extend({ creditAllowed: bool, creditLimit: z.coerce.number().int().min(0).default(0) })
    .parse(Object.fromEntries(formData));
  const { customer, existed } = await createCustomer(f);
  if (!existed) {
    await db.update(s.customers).set({ creditAllowed: f.creditAllowed, creditLimit: f.creditLimit }).where(eq(s.customers.id, customer.id));
  }
  redirect(`/admin/customers/${customer.id}${existed ? "?existed=1" : ""}`);
}

export async function updateCustomer(formData: FormData) {
  await manager();
  const f = customerInput
    .extend({
      id: z.coerce.number().int(),
      creditAllowed: bool,
      creditLimit: z.coerce.number().int().min(0),
      active: bool,
    })
    .parse(Object.fromEntries(formData));
  const phone = cleanPhone(f.phone);
  if (phone) {
    const [clash] = await db.select({ id: s.customers.id, name: s.customers.name }).from(s.customers).where(eq(s.customers.phone, phone));
    if (clash && clash.id !== f.id) throw new Error(`${clash.name} already has that phone number`);
  }
  await db
    .update(s.customers)
    .set({
      name: f.name,
      phone,
      email: f.email || null,
      company: f.company || null,
      kraPin: f.kraPin || null,
      notes: f.notes || null,
      mpesaPhone: cleanPhone(f.mpesaPhone),
      preferredMethod: f.preferredMethod || null,
      creditAllowed: f.creditAllowed,
      creditLimit: f.creditLimit,
      active: f.active,
      updatedAt: new Date(),
    })
    .where(eq(s.customers.id, f.id));
  revalidatePath(`/admin/customers/${f.id}`);
}

const repaymentInput = z.object({
  customerId: z.number().int(),
  amount: z.number().int().positive(),
  method: z.enum(["cash", "mpesa_stk", "mpesa_manual", "card"]),
  reference: z.string().trim().max(64).optional(),
  checkoutRequestId: z.string().max(100).optional(),
  phone: z.string().max(20).optional(),
  note: z.string().trim().max(300).optional(),
});

/** Record money paid against a customer's account. M-Pesa prompts are checked against Safaricom's callback. */
export async function recordRepayment(json: string): Promise<{ ok: true; balance: number } | { ok: false; error: string }> {
  const u = await manager();
  const f = repaymentInput.parse(JSON.parse(json));
  try {
    const balance = await db.transaction(async (tx) => {
      const [c] = await tx.select().from(s.customers).where(eq(s.customers.id, f.customerId)).for("update");
      if (!c) throw new Error("Customer not found");
      let reference = f.reference?.toUpperCase() || null;

      if (f.method === "mpesa_stk") {
        if (!f.checkoutRequestId) throw new Error("Missing M-Pesa request");
        const [cb] = await tx
          .select()
          .from(s.mpesaEvents)
          .where(and(eq(s.mpesaEvents.kind, "stk_callback"), eq(s.mpesaEvents.checkoutRequestId, f.checkoutRequestId)))
          .orderBy(desc(s.mpesaEvents.id))
          .limit(1);
        if (!cb || (cb.payload as { ResultCode?: number }).ResultCode !== 0) throw new Error("M-Pesa payment has not been confirmed");
        if ((cb.amount ?? 0) < f.amount) throw new Error(`M-Pesa confirmed KES ${cb.amount}, not ${f.amount}`);
        reference = cb.transId;
      }
      if (f.method.startsWith("mpesa")) {
        if (!reference || !/^[A-Z0-9]{8,12}$/.test(reference)) throw new Error("Enter the M-Pesa transaction code");
        const usedOnSale = await tx.select({ id: s.payments.id }).from(s.payments).where(eq(s.payments.reference, reference));
        const usedOnAccount = await tx
          .select({ id: s.customerLedger.id })
          .from(s.customerLedger)
          .where(or(eq(s.customerLedger.reference, reference)));
        if (usedOnSale.length || usedOnAccount.length) throw new Error(`M-Pesa code ${reference} has already been used`);
      }

      await tx.insert(s.customerLedger).values({
        customerId: c.id,
        kind: "payment",
        amount: -f.amount,
        method: f.method.startsWith("mpesa") ? "mpesa" : f.method,
        reference,
        note: f.note || null,
        userId: u.id,
      });
      // A repayment doesn't change how they usually buy, but remember the number they paid from.
      if (f.method === "mpesa_stk" && f.phone) {
        const phone = cleanPhone(f.phone);
        if (phone) await tx.update(s.customers).set({ mpesaPhone: phone, updatedAt: new Date() }).where(eq(s.customers.id, c.id));
      }
      return balanceOf(tx, c.id);
    });
    revalidatePath(`/admin/customers/${f.customerId}`);
    revalidatePath("/admin/credit");
    return { ok: true, balance };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Could not record payment" };
  }
}

/** Manual correction (e.g. opening balance from the old credit book). Positive = they owe more. */
export async function adjustBalance(formData: FormData) {
  const u = await manager();
  const f = z
    .object({ customerId: z.coerce.number().int(), amount: z.coerce.number().int().refine((n) => n !== 0, "Amount can't be 0"), note: z.string().trim().min(3).max(300) })
    .parse(Object.fromEntries(formData));
  await db.insert(s.customerLedger).values({ customerId: f.customerId, kind: "adjustment", amount: f.amount, note: f.note, userId: u.id });
  revalidatePath(`/admin/customers/${f.customerId}`);
  revalidatePath("/admin/credit");
}
