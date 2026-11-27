"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, asc, eq, sql } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { getUser, isManager } from "@/server/auth";
import { parsePack } from "@/lib/units";

async function manager() {
  const u = await getUser();
  if (!u || !isManager(u)) throw new Error("Managers only");
  return u;
}
const bool = z.preprocess((v) => v === "on" || v === "true", z.boolean());
const optInt = z.preprocess((v) => (v === "" || v == null ? null : Number(v)), z.number().int().nullable());

const productSchema = z.object({
  name: z.string().trim().min(2).max(160),
  brandId: optInt,
  categoryId: optInt,
  tintMode: z.enum(["none", "fixed", "tint"]),
  chartId: z.preprocess((v) => (v === "" ? null : v), z.string().nullable()),
  description: z.string().max(4000).default(""),
  webVisible: bool,
  featured: bool,
  active: bool,
});

export async function createProduct(formData: FormData) {
  await manager();
  const f = productSchema.parse(Object.fromEntries(formData));
  const [p] = await db.insert(s.products).values({ ...f }).returning();
  redirect(`/admin/products/${p.id}`);
}

export async function updateProduct(formData: FormData) {
  await manager();
  const id = Number(formData.get("id"));
  const f = productSchema.parse(Object.fromEntries(formData));
  await db.update(s.products).set({ ...f, updatedAt: new Date() }).where(eq(s.products.id, id));
  revalidatePath(`/admin/products/${id}`);
}

const skuSchema = z.object({
  id: z.coerce.number().int(),
  label: z.string().trim().min(1).max(40),
  price: z.coerce.number().int().min(0),
  tintFee: z.coerce.number().int().min(0),
  cost: optInt,
  barcode: z.preprocess((v) => (typeof v === "string" && v.trim() ? v.trim() : null), z.string().max(64).nullable()),
  reorderLevel: z.coerce.number().min(0),
  webVisible: bool,
  active: bool,
});

export async function updateSku(formData: FormData) {
  await manager();
  const f = skuSchema.parse(Object.fromEntries(formData));
  const pack = parsePack(f.label);
  const [sku] = await db
    .update(s.skus)
    .set({ ...f, packQty: pack.qty, packUnit: pack.unit, updatedAt: new Date() })
    .where(eq(s.skus.id, f.id))
    .returning({ productId: s.skus.productId });
  revalidatePath(`/admin/products/${sku.productId}`);
}

/** Apply one price to the same size in every base (handy when bases share a price). */
export async function setSizePrice(formData: FormData) {
  await manager();
  const f = z.object({ productId: z.coerce.number().int(), label: z.string(), price: z.coerce.number().int().min(0) }).parse(Object.fromEntries(formData));
  await db.update(s.skus).set({ price: f.price, updatedAt: new Date() }).where(and(eq(s.skus.productId, f.productId), eq(s.skus.label, f.label)));
  revalidatePath(`/admin/products/${f.productId}`);
}

async function skuCode(productId: number, baseName: string | null, label: string) {
  const [p] = await db.select({ webId: s.products.webId, brand: s.brands.name }).from(s.products).leftJoin(s.brands, eq(s.brands.id, s.products.brandId)).where(eq(s.products.id, productId));
  const prefix = (p?.brand ?? "GEN").replace(/[^A-Za-z]/g, "").slice(0, 3).toUpperCase();
  const base = baseName ? `-${baseName.replace(/[^A-Za-z]/g, "").slice(0, 2).toUpperCase()}` : "";
  const size = label.toUpperCase().replace(/"/g, "IN").replace(/[^A-Z0-9]+/g, "");
  let code = `${prefix}-${(p?.webId ?? `M${productId}`).toUpperCase()}${base}-${size || "EA"}`;
  for (let n = 2; (await db.select({ id: s.skus.id }).from(s.skus).where(eq(s.skus.code, code))).length; n++) code = `${code.replace(/-\d+$/, "")}-${n}`;
  return code;
}

/** Add a size. Tintable products get one SKU per base. */
export async function addSize(formData: FormData) {
  await manager();
  const f = z.object({ productId: z.coerce.number().int(), label: z.string().trim().min(1).max(40), price: z.coerce.number().int().min(0), tintFee: z.coerce.number().int().min(0).default(0) }).parse(Object.fromEntries(formData));
  const pack = parsePack(f.label);
  const bases = await db.select().from(s.productBases).where(eq(s.productBases.productId, f.productId)).orderBy(asc(s.productBases.tier));
  const targets = bases.length ? bases : [null];
  for (const b of targets) {
    await db.insert(s.skus).values({
      productId: f.productId, baseId: b?.id ?? null, label: pack.label, packQty: pack.qty, packUnit: pack.unit,
      code: await skuCode(f.productId, b?.name ?? null, pack.label), price: f.price, tintFee: f.tintFee,
      allowFraction: pack.unit === "m" || pack.unit === "ft",
    });
  }
  revalidatePath(`/admin/products/${f.productId}`);
}

/** Add a tint base. Copies every existing size (and price) from the product's first base. */
export async function addBase(formData: FormData) {
  await manager();
  const f = z.object({ productId: z.coerce.number().int(), name: z.string().trim().min(2).max(40), sellUntinted: bool }).parse(Object.fromEntries(formData));
  await db.transaction(async (tx) => {
    const existing = await tx.select().from(s.productBases).where(eq(s.productBases.productId, f.productId)).orderBy(asc(s.productBases.tier));
    const [b] = await tx.insert(s.productBases).values({ productId: f.productId, name: f.name, tier: (existing.at(-1)?.tier ?? 0) + 1, sellUntinted: f.sellUntinted }).returning();
    const template = existing[0]
      ? await tx.select().from(s.skus).where(and(eq(s.skus.productId, f.productId), eq(s.skus.baseId, existing[0].id)))
      : await tx.select().from(s.skus).where(and(eq(s.skus.productId, f.productId), sql`${s.skus.baseId} is null`));
    for (const t of template) {
      await tx.insert(s.skus).values({
        productId: f.productId, baseId: b.id, label: t.label, packQty: t.packQty, packUnit: t.packUnit,
        code: await skuCode(f.productId, b.name, t.label), price: t.price, tintFee: t.tintFee, sortOrder: t.sortOrder,
      });
    }
    // un-based SKUs become this base's SKUs when a product turns tintable
    if (!existing.length) {
      for (const t of template) await tx.update(s.skus).set({ active: false }).where(eq(s.skus.id, t.id));
    }
  });
  revalidatePath(`/admin/products/${f.productId}`);
}

export async function updateBase(formData: FormData) {
  await manager();
  const f = z.object({ id: z.coerce.number().int(), productId: z.coerce.number().int(), name: z.string().trim().min(2).max(40), tier: z.coerce.number().int(), sellUntinted: bool }).parse(Object.fromEntries(formData));
  await db.update(s.productBases).set({ name: f.name, tier: f.tier, sellUntinted: f.sellUntinted }).where(eq(s.productBases.id, f.id));
  revalidatePath(`/admin/products/${f.productId}`);
}
