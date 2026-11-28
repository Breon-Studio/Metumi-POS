import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { resolveBase, type BaseResolution } from "@/lib/tint";
import type { CatProduct, CatSku } from "./catalogue";

export const publishStock = () => process.env.WEB_PUBLISH_STOCK === "true";

const TINTED = /\s+-\s+tinted$/i;
const WHITE = /\s+-\s+(brilliant\s+)?white$/i;

/** Map a website "size" label back to the SKU label and whether it's the tinted option. */
export function parseWebSize(size: string) {
  const tinted = TINTED.test(size);
  const label = size.replace(TINTED, "").replace(WHITE, "").trim();
  return { label, tinted };
}

/** CORS for browser calls from the website. */
export function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get("origin") ?? "";
  const allowed = (process.env.WEB_ALLOWED_ORIGINS ?? "").split(",").map((o) => o.trim()).filter(Boolean);
  if (!origin || !allowed.includes(origin)) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    Vary: "Origin",
  };
}

export async function lookupColour(chart: string, code: string) {
  const [c] = await db
    .select()
    .from(s.colours)
    .where(and(eq(s.colours.chartId, chart), eq(s.colours.code, code)));
  return c ?? null;
}

/** Find the base a colour needs in this product, using stored rules first. */
export async function baseForColour(p: CatProduct, colour: { id: number; hex: string }): Promise<BaseResolution> {
  const rules = await db
    .select()
    .from(s.colourBaseRules)
    .where(eq(s.colourBaseRules.colourId, colour.id));
  const productRule = rules.find((r) => r.productId === p.id);
  const chartRule = rules.find((r) => r.productId === null);
  return resolveBase(p.bases, colour.hex, productRule, chartRule);
}

/** The SKU to sell for "size X" of a product, untinted. */
export function untintedSku(p: CatProduct, label: string): CatSku | undefined {
  const sellable = p.bases.filter((b) => b.sellUntinted).map((b) => b.id);
  return p.skus.find((k) => k.label === label && (k.baseId == null || sellable.includes(k.baseId)));
}

export async function productsByWebId(ids: string[]) {
  if (!ids.length) return [];
  return db.select({ id: s.products.id, webId: s.products.webId }).from(s.products).where(inArray(s.products.webId, ids));
}
