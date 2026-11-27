import { loadCatalogue, webLocationId, type CatProduct } from "@/server/catalogue";
import { corsHeaders, publishStock, untintedSku } from "@/server/web";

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

  const out = products.map((p) => toWeb(p, pub)).filter((p) => p.variants.length);
  const categories = [...new Set(products.map((p) => p.category).filter(Boolean))];
  const brands = [...new Set(products.map((p) => p.brand).filter(Boolean))].sort();
  const updatedAt = new Date().toISOString();

  return Response.json(
    { categories, brands, products: out, updatedAt, _meta: { source: "metumi-stock", updatedAt, productCount: out.length, stockPublished: pub } },
    {
      headers: {
        ...corsHeaders(req),
        "Access-Control-Allow-Origin": corsHeaders(req)["Access-Control-Allow-Origin"] ?? "*",
        "Cache-Control": "public, max-age=30, s-maxage=60, stale-while-revalidate=300",
      },
    },
  );
}

function toWeb(p: CatProduct, pub: boolean) {
  const skus = p.skus.filter((k) => k.webVisible);
  const labels = [...new Set(skus.map((k) => k.label))];
  const baseName = (id: number | null) => p.bases.find((b) => b.id === id)?.name ?? null;
  const tintBases = p.bases.filter((b) => p.bases.length === 1 || !/white/i.test(b.name)).map((b) => b.id);

  const variants: { size: string; price: number; inStock?: boolean; stockQty?: number | null }[] = [];
  for (const label of labels) {
    const white = untintedSku(p, label);
    if (!white) continue;
    const tintedStock = skus.filter((k) => k.label === label && k.baseId != null && tintBases.includes(k.baseId)).reduce((a, k) => a + Math.max(0, k.stock), 0);
    if (p.tintMode === "tint" && p.bases.length === 1 && white.tintFee > 0) {
      // keep the site's existing "20L - Brilliant White" / "20L - Tinted" pair
      variants.push({ size: `${label} - Brilliant White`, price: white.price, ...stock(white.stock, pub) });
      variants.push({ size: `${label} - Tinted`, price: white.price + white.tintFee, ...stock(white.stock, pub) });
    } else {
      variants.push({ size: label, price: white.price, ...stock(Math.max(white.stock, tintedStock), pub) });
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
      price: k.price,
      tintFee: k.tintFee,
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
