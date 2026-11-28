"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { eq, sql } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { getUser, isManager } from "@/server/auth";
import { fromLocal } from "@/server/deals";

async function manager() {
  const u = await getUser();
  if (!u || !isManager(u)) throw new Error("Managers only");
  return u;
}

const when = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Pick a date and time");
const dealInput = z
  .object({
    id: z.coerce.number().int().optional(),
    name: z.string().trim().min(2, "Give the deal a name").max(80),
    badge: z.string().trim().max(24).optional().default(""),
    description: z.string().trim().max(500).optional().default(""),
    startsAt: when,
    endsAt: when,
    inStore: z.boolean(),
    onWeb: z.boolean(),
    kind: z.enum(["percent", "amount", "price"]),
    value: z.coerce.number().int("Whole numbers only").positive("Enter how much off"),
    minQty: z.coerce.number().min(1).max(10000).default(1),
    scope: z.enum(["all", "brands", "categories", "products", "skus"]),
    targetIds: z.array(z.coerce.number().int()).default([]),
  })
  .superRefine((d, ctx) => {
    const bad = (message: string, path: string) => ctx.addIssue({ code: "custom", message, path: [path] });
    if (fromLocal(d.endsAt) <= fromLocal(d.startsAt)) bad("The deal must end after it starts", "endsAt");
    if (!d.inStore && !d.onWeb) bad("Run it in the shop, on the website, or both", "inStore");
    if (d.kind === "percent" && d.value > 90) bad("Percent off can be at most 90%", "value");
    if (d.kind === "price" && d.scope !== "skus") bad("A fixed price only works on specific items (sizes). Choose 'Specific items'.", "kind");
    if (d.scope !== "all" && !d.targetIds.length) bad("Choose what the deal covers", "targetIds");
  });

export type DealFormState = { error?: string } | null;

export async function saveDeal(_: DealFormState, formData: FormData): Promise<DealFormState> {
  const u = await manager();
  const raw = Object.fromEntries(formData);
  const parsed = dealInput.safeParse({
    ...raw,
    id: raw.id || undefined,
    inStore: formData.get("inStore") === "on",
    onWeb: formData.get("onWeb") === "on",
    targetIds: formData.getAll("targetIds"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the form" };
  const f = parsed.data;
  const values = {
    name: f.name,
    badge: f.badge ? f.badge.toUpperCase() : null,
    description: f.description,
    startsAt: fromLocal(f.startsAt),
    endsAt: fromLocal(f.endsAt),
    inStore: f.inStore,
    onWeb: f.onWeb,
    kind: f.kind,
    value: f.value,
    minQty: f.minQty,
    scope: f.scope,
    targetIds: f.scope === "all" ? [] : [...new Set(f.targetIds)],
    updatedAt: new Date(),
  };
  let id = f.id;
  if (id) {
    await db.update(s.deals).set(values).where(eq(s.deals.id, id));
  } else {
    [{ id }] = await db.insert(s.deals).values({ ...values, createdBy: u.id }).returning({ id: s.deals.id });
  }
  revalidatePath("/admin/deals");
  redirect(`/admin/deals/${id}?saved=1`);
}

export async function setDealActive(formData: FormData) {
  await manager();
  const id = Number(formData.get("id"));
  await db.update(s.deals).set({ active: formData.get("active") === "true", updatedAt: new Date() }).where(eq(s.deals.id, id));
  revalidatePath(`/admin/deals/${id}`);
  revalidatePath("/admin/deals");
}

export async function endDealNow(formData: FormData) {
  await manager();
  const id = Number(formData.get("id"));
  await db.update(s.deals).set({ endsAt: new Date(), updatedAt: new Date() }).where(eq(s.deals.id, id));
  revalidatePath(`/admin/deals/${id}`);
  revalidatePath("/admin/deals");
}

/** Copy a deal (e.g. run last year's Black Friday again); opens the copy for new dates. */
export async function duplicateDeal(formData: FormData) {
  const u = await manager();
  const [d] = await db.select().from(s.deals).where(eq(s.deals.id, Number(formData.get("id"))));
  if (!d) throw new Error("Deal not found");
  const length = d.endsAt.getTime() - d.startsAt.getTime();
  const start = new Date(Math.max(Date.now(), d.startsAt.getTime()) + 7 * 86400_000);
  const [{ id }] = await db
    .insert(s.deals)
    .values({ ...d, id: undefined, name: `${d.name} (copy)`, active: false, startsAt: start, endsAt: new Date(start.getTime() + length), createdBy: u.id, createdAt: new Date(), updatedAt: new Date() })
    .returning({ id: s.deals.id });
  redirect(`/admin/deals/${id}?copied=1`);
}

/** Only deals that were never used on a sale can be deleted; used ones stay for the records. */
export async function deleteDeal(formData: FormData) {
  await manager();
  const id = Number(formData.get("id"));
  const used = await db.execute(sql`select 1 from sale_lines where deal_id = ${id} limit 1`);
  if (used.rows.length) throw new Error("This deal is on past sales, so it is kept for the records. End it instead.");
  await db.delete(s.deals).where(eq(s.deals.id, id));
  revalidatePath("/admin/deals");
  redirect("/admin/deals");
}
