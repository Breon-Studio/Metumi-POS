import "server-only";
import { z } from "zod";
import { eq, sql } from "drizzle-orm";
import { db, schema as s, type Tx } from "@/db";
import { normalisePhone } from "./mpesa";

export type PosCustomer = {
  id: number;
  name: string;
  phone: string | null;
  company: string | null;
  kraPin: string | null;
  preferredMethod: string | null;
  mpesaPhone: string | null;
  creditAllowed: boolean;
  creditLimit: number;
  balance: number;
};

/** Kenyan mobiles are stored as 2547XXXXXXXX so "0712…", "+254712…" and "712…" are one customer. */
export function cleanPhone(raw: string | null | undefined): string | null {
  const t = (raw ?? "").trim();
  if (!t) return null;
  return normalisePhone(t) ?? t.replace(/\s+/g, "");
}

/** 254712345678 → 0712 345 678 */
export function displayPhone(p: string | null | undefined): string {
  if (!p) return "";
  const m = p.match(/^254(\d{3})(\d{3})(\d{3})$/);
  return m ? `0${m[1]} ${m[2]} ${m[3]}` : p;
}

/** Map a POS payment method onto the four the customer record remembers. */
export const methodFamily = (m: string) => (m.startsWith("mpesa") ? "mpesa" : m);

export async function balanceOf(tx: Tx | typeof db, customerId: number): Promise<number> {
  const r = await tx.execute(sql`select coalesce(sum(amount),0)::int b from customer_ledger where customer_id = ${customerId}`);
  return Number((r.rows[0] as { b: number }).b);
}

/** Active customers with their balance, for the till (cached on the device for offline use). */
export async function loadPosCustomers(): Promise<PosCustomer[]> {
  const rows = (
    await db.execute(sql`
      select c.id, c.name, c.phone, c.company, c.kra_pin, c.preferred_method, c.mpesa_phone, c.credit_allowed, c.credit_limit,
             coalesce((select sum(amount) from customer_ledger l where l.customer_id = c.id), 0)::int balance
      from customers c where c.active
      order by c.last_purchase_at desc nulls last, c.name`)
  ).rows as Record<string, unknown>[];
  return rows.map((r) => ({
    id: Number(r.id),
    name: String(r.name),
    phone: (r.phone as string) ?? null,
    company: (r.company as string) ?? null,
    kraPin: (r.kra_pin as string) ?? null,
    preferredMethod: (r.preferred_method as string) ?? null,
    mpesaPhone: (r.mpesa_phone as string) ?? null,
    creditAllowed: Boolean(r.credit_allowed),
    creditLimit: Number(r.credit_limit),
    balance: Number(r.balance),
  }));
}

export const customerInput = z.object({
  name: z.string().trim().min(2, "Enter the customer's name").max(120),
  phone: z.string().trim().max(20).optional().or(z.literal("")),
  email: z.string().trim().email().max(200).optional().or(z.literal("")),
  company: z.string().trim().max(120).optional().or(z.literal("")),
  kraPin: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[AP]\d{9}[A-Z]$/, "KRA PIN looks like P051234567X")
    .optional()
    .or(z.literal("")),
  notes: z.string().trim().max(1000).optional().or(z.literal("")),
  mpesaPhone: z.string().trim().max(20).optional().or(z.literal("")),
  preferredMethod: z.enum(["cash", "mpesa", "card", "credit"]).optional().or(z.literal("")),
});

export class CustomerError extends Error {}

/** Create a customer, or return the existing one with the same phone number. */
export async function createCustomer(input: z.infer<typeof customerInput>) {
  const phone = cleanPhone(input.phone);
  if (phone) {
    const [existing] = await db.select().from(s.customers).where(eq(s.customers.phone, phone));
    if (existing) return { customer: existing, existed: true };
  }
  const mpesa = cleanPhone(input.mpesaPhone) ?? (phone && /^254[17]\d{8}$/.test(phone) ? phone : null);
  const [c] = await db
    .insert(s.customers)
    .values({
      name: input.name,
      phone,
      email: input.email || null,
      company: input.company || null,
      kraPin: input.kraPin || null,
      notes: input.notes || null,
      mpesaPhone: mpesa,
      preferredMethod: input.preferredMethod || null,
    })
    .returning();
  return { customer: c, existed: false };
}

/**
 * Web orders: find the customer by phone or create them, so online buyers land in the same database.
 * Never overwrites a name staff have already set.
 */
export async function upsertWebCustomer(tx: Tx, name: string, rawPhone: string, email: string | null) {
  const phone = cleanPhone(rawPhone);
  if (!phone) return null;
  const [existing] = await tx.select().from(s.customers).where(eq(s.customers.phone, phone));
  if (existing) {
    if (email && !existing.email) await tx.update(s.customers).set({ email }).where(eq(s.customers.id, existing.id));
    return existing.id;
  }
  const [c] = await tx
    .insert(s.customers)
    .values({ name, phone, email, mpesaPhone: /^254[17]\d{8}$/.test(phone) ? phone : null })
    .returning({ id: s.customers.id });
  return c.id;
}
