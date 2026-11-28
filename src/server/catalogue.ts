import "server-only";
import { asc, eq, sql } from "drizzle-orm";
import { db, schema as s } from "@/db";
import type { PriceTier } from "@/lib/pricing";
import { allTiers } from "./pricing";

export type CatSku = {
  id: number;
  code: string;
  barcode: string | null;
  label: string;
  packQty: number | null;
  packUnit: string | null;
  baseId: number | null;
  price: number;
  tintFee: number;
  allowFraction: boolean;
  reorderLevel: number;
  webVisible: boolean;
  stock: number;
  /** bulk prices, lowest quantity first */
  tiers?: PriceTier[];
};
export type CatBase = { id: number; name: string; tier: number; sellUntinted: boolean };
export type CatProduct = {
  id: number;
  webId: string | null;
  name: string;
  brand: string | null;
  brandDisplay: string | null;
  brandId: number | null;
  category: string | null;
  categoryId: number | null;
  chart: string | null;
  tintMode: "none" | "fixed" | "tint";
  /** KRA eTIMS tax type (B = 16% VAT) */
  taxType: string;
  fixedColours: { name: string; code?: string; hex: string }[] | null;
  description: string;
  image: string | null;
  featured: boolean;
  webVisible: boolean;
  bases: CatBase[];
  skus: CatSku[];
};

/** Full active catalogue with stock at one location. Used by the POS bootstrap and the web feed. */
export async function loadCatalogue(locationId: number): Promise<CatProduct[]> {
  const prods = await db
    .select({
      id: s.products.id,
      webId: s.products.webId,
      name: s.products.name,
      brand: s.brands.name,
      brandDisplay: s.brands.displayName,
      brandChart: s.brands.chartId,
      brandId: s.products.brandId,
      categoryId: s.products.categoryId,
      chart: s.products.chartId,
      category: s.categories.name,
      categorySort: s.categories.sortOrder,
      tintMode: s.products.tintMode,
      taxType: s.products.taxType,
      fixedColours: s.products.fixedColours,
      description: s.products.description,
      image: s.products.image,
      featured: s.products.featured,
      webVisible: s.products.webVisible,
    })
    .from(s.products)
    .leftJoin(s.brands, eq(s.brands.id, s.products.brandId))
    .leftJoin(s.categories, eq(s.categories.id, s.products.categoryId))
    .where(eq(s.products.active, true))
    .orderBy(asc(s.categories.sortOrder), asc(s.products.name));

  const bases = await db.select().from(s.productBases).orderBy(asc(s.productBases.tier));

  // stock for break-bulk SKUs is the parent's stock divided by the factor
  const skuRows = (
    await db.execute(sql`
      select k.id, k.product_id, k.code, k.barcode, k.label, k.pack_qty, k.pack_unit, k.base_id, k.price,
             k.tint_fee, k.allow_fraction, k.reorder_level, k.web_visible,
             coalesce(case when k.stock_from_sku_id is null then own.qty else parent.qty / nullif(k.stock_factor, 0) end, 0) as stock
      from skus k
      left join stock_levels own on own.sku_id = k.id and own.location_id = ${locationId}
      left join stock_levels parent on parent.sku_id = k.stock_from_sku_id and parent.location_id = ${locationId}
      where k.active
      order by k.product_id, k.sort_order, k.id
    `)
  ).rows as Record<string, unknown>[];

  const tiers = await allTiers();
  const byProduct = new Map<number, CatSku[]>();
  for (const r of skuRows) {
    const list = byProduct.get(Number(r.product_id)) ?? [];
    list.push({
      id: Number(r.id),
      code: String(r.code),
      barcode: (r.barcode as string) ?? null,
      label: String(r.label),
      packQty: r.pack_qty == null ? null : Number(r.pack_qty),
      packUnit: (r.pack_unit as string) ?? null,
      baseId: r.base_id == null ? null : Number(r.base_id),
      price: Number(r.price),
      tintFee: Number(r.tint_fee),
      allowFraction: Boolean(r.allow_fraction),
      reorderLevel: Number(r.reorder_level),
      webVisible: Boolean(r.web_visible),
      stock: Number(r.stock),
      ...(tiers.has(Number(r.id)) ? { tiers: tiers.get(Number(r.id)) } : {}),
    });
    byProduct.set(Number(r.product_id), list);
  }

  return prods.map((p) => ({
    id: p.id,
    webId: p.webId,
    name: p.name,
    brand: p.brand,
    brandDisplay: p.brandDisplay,
    brandId: p.brandId,
    category: p.category,
    categoryId: p.categoryId,
    chart: p.chart ?? p.brandChart ?? null,
    tintMode: p.tintMode,
    taxType: p.taxType,
    fixedColours: p.fixedColours,
    description: p.description,
    image: p.image,
    featured: p.featured,
    webVisible: p.webVisible,
    bases: bases
      .filter((b) => b.productId === p.id)
      .map((b) => ({ id: b.id, name: b.name, tier: b.tier, sellUntinted: b.sellUntinted })),
    skus: byProduct.get(p.id) ?? [],
  }));
}

export async function loadColours() {
  return db
    .select({ id: s.colours.id, chart: s.colours.chartId, code: s.colours.code, name: s.colours.name, hex: s.colours.hex, family: s.colours.family })
    .from(s.colours)
    .orderBy(asc(s.colours.chartId), asc(s.colours.id));
}

/** Compact rule list: [colourId, productId|null, baseName, formula|null] */
export async function loadRules() {
  const rows = await db
    .select({ c: s.colourBaseRules.colourId, p: s.colourBaseRules.productId, b: s.colourBaseRules.baseName, f: s.colourBaseRules.formula })
    .from(s.colourBaseRules);
  return rows.map((r) => [r.c, r.p, r.b, r.f ?? null] as const);
}

export async function webLocationId(): Promise<number> {
  const [loc] = await db.select({ id: s.locations.id }).from(s.locations).where(eq(s.locations.isWebFulfilment, true)).limit(1);
  if (!loc) throw new Error("No location is marked as the web fulfilment location");
  return loc.id;
}
