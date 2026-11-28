import { loadCatalogue, webLocationId, type CatProduct } from "@/server/catalogue";
import { corsHeaders, publishStock, untintedSku } from "@/server/web";
import { currentDeals } from "@/server/pricing";
import { dealLabel, unitPriceFor, type DealRule } from "@/lib/pricing";
import { BRAND } from "@brand/brand";

/**
 * Website catalogue feed.
 * Same shape as the site's current /api/public/catalogue (categories, brands, products[].variants[{size, price}])
 * so the existing site works unchanged, plus:
 *   products[].tint   { mode, chart, bases }
 *   products[].skus   every sellable SKU with base, price, tint fee and stock
 */
export async function GET(req: Request) {
  const loc = await webLocationId();
  const products = (await loadCatalogue(loc)).filter((p) => p.webVisible);
  const pub = publishStock();
  const deals = (await currentDeals()).filter((d) => d.onWeb);
  const now = new Date();
  const live = deals.filter((d) => new Date(d.startsAt) <= now);

  const out = products.map((p) => toWeb(p, pub, live, now)).filter((p) => p.variants.length);
  const categories = [...new Set(products.map((p) => p.category).filter(Boolean))];
  const brands = [...new Set(products.map((p) => p.brand).filter(Boolean))].sort();
  const updatedAt = new Date().toISOString();

  return Response.json(
    {
      categories,
      brands,
      products: out,
      updatedAt,
      // for banners and countdowns; upcoming ones are listed so the site can tease them
      deals: deals.map((d) => ({ id: d.id, name: d.name, badge: d.badge, label: dealLabel(d), startsAt: d.startsAt, endsAt: d.endsAt, live: new Date(d.startsAt) <= now })),
      _meta: { source: `${BRAND.storageKey}-stock`, updatedAt, productCount: out.length, stockPublished: pub } },
    {
      headers: {
        ...corsHeaders(req),
        "Access-Control-Allow-Origin": corsHeaders(req)["Access-Control-Allow-Origin"] ?? "*",
        "Cache-Control": "public, max-age=30, s-maxage=60, stale-while-revalidate=300",
      },
    },
  );
}

function toWeb(p: CatProduct, pub: boolean, deals: DealRule[], now: Date) {
  /** price of one unit today (deal applied), plus what it was and the bulk price list */
  const offer = (k: CatProduct["skus"][number]) => {
    const u = unitPriceFor({ skuId: k.id, productId: p.id, brandId: p.brandId, categoryId: p.categoryId, listPrice: k.price }, 1, { deals, channel: "web", at: now });
    const deal = u.rule === "deal" ? deals.find((d) => d.id === u.dealId) : undefined;
    return {
      price: u.unitPrice,
      wasPrice: u.rule ? k.price : undefined,
      deal: deal ? { name: deal.name, badge: deal.badge, endsAt: deal.endsAt } : undefined,
      bulkPrices: k.tiers?.length ? k.tiers.map((t) => ({ minQty: t.minQty, price: t.price })) : undefined,
    };
  };
  const skus = p.skus.filter((k) => k.webVisible);
  const labels = [...new Set(skus.map((k) => k.label))];
  const baseName = (id: number | null) => p.bases.find((b) => b.id === id)?.name ?? null;
  const tintBases = p.bases.filter((b) => p.bases.length === 1 || !/white/i.test(b.name)).map((b) => b.id);

  const variants: {
    size: string;
    price: number;
    wasPrice?: number;
    deal?: { name: string; badge: string | null; endsAt: string };
    bulkPrices?: { minQty: number; price: number }[];
    inStock?: boolean;
    stockQty?: number | null;
  }[] = [];
  for (const label of labels) {
    const white = untintedSku(p, label);
    if (!white) continue;
    const tintedStock = skus.filter((k) => k.label === label && k.baseId != null && tintBases.includes(k.baseId)).reduce((a, k) => a + Math.max(0, k.stock), 0);
    if (p.tintMode === "tint" && p.bases.length === 1 && white.tintFee > 0) {
      // keep the site's existing "20L - Brilliant White" / "20L - Tinted" pair
      const o = offer(white);
      variants.push({ size: `${label} - Brilliant White`, ...o, ...stock(white.stock, pub) });
      variants.push({
        size: `${label} - Tinted`,
        ...o,
        price: o.price + white.tintFee,
        wasPrice: o.wasPrice != null ? o.wasPrice + white.tintFee : undefined,
        bulkPrices: o.bulkPrices?.map((t) => ({ ...t, price: t.price + white.tintFee })),
        ...stock(white.stock, pub),
      });
    } else {
      variants.push({ size: label, ...offer(white), ...stock(Math.max(white.stock, tintedStock), pub) });
    }
  }
  const prices = variants.map((v) => v.price);
  const total = skus.reduce((a, k) => a + Math.max(0, k.stock), 0);

  return {
    id: p.webId ?? `m${p.id}`,
    name: p.name,
    brand: p.brand ?? "Other",
    category: p.category ?? "Other",
    description: p.description,
    image: p.image,
    sku: skus[0]?.code ?? "",
    inStock: pub ? total > 0 : true,
    stockQty: pub ? total : null,
    featured: p.featured,
    variants,
    minPrice: prices.length ? Math.min(...prices) : 0,
    maxPrice: prices.length ? Math.max(...prices) : 0,
    tint: p.tintMode === "none" ? null : { mode: p.tintMode, chart: p.chart, bases: p.bases.map((b) => b.name), fixedColours: p.fixedColours },
    skus: skus.map((k) => ({
      code: k.code,
      size: k.label,
      base: baseName(k.baseId),
      tintFee: k.tintFee,
      ...offer(k),
      ...stock(k.stock, pub),
    })),
  };
}

function stock(qty: number, pub: boolean) {
  return pub ? { inStock: qty > 0, stockQty: Math.max(0, qty) } : { inStock: true, stockQty: null };
}

export async function OPTIONS(req: Request) {
  return new Response(null, { status: 204, headers: corsHeaders(req) });
}
