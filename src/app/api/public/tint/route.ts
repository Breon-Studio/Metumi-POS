import { loadCatalogue, webLocationId } from "@/server/catalogue";
import { baseForColour, corsHeaders, lookupColour, publishStock } from "@/server/web";

/**
 * Which base and price a colour needs in a product.
 * GET /api/public/tint?product=p5&chart=crown&code=AP153-1
 */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const headers = { ...corsHeaders(req), "Cache-Control": "public, max-age=60" };
  const productId = q.get("product") ?? "";
  const chart = q.get("chart") ?? "";
  const code = q.get("code") ?? "";

  const products = await loadCatalogue(await webLocationId());
  const p = products.find((x) => x.webId === productId || `m${x.id}` === productId);
  if (!p || p.tintMode !== "tint") return Response.json({ error: "Not a tintable product" }, { status: 404, headers });
  const colour = await lookupColour(chart || p.chart || "", code);
  if (!colour) return Response.json({ error: "Unknown colour code" }, { status: 404, headers });

  const r = await baseForColour(p, colour);
  const pub = publishStock();
  const skus = p.skus
    .filter((k) => k.baseId === r.base?.id && k.webVisible)
    .map((k) => ({ size: k.label, price: k.price + k.tintFee, ...(pub ? { inStock: k.stock > 0, stockQty: Math.max(0, k.stock) } : {}) }));

  return Response.json(
    {
      product: p.webId,
      colour: { chart: colour.chartId, code: colour.code, name: colour.name, hex: colour.hex },
      base: r.base?.name ?? null,
      // "suggested" means no formula has been loaded for this colour yet; staff confirm on the tinting machine
      confirmed: r.source === "product_rule" || r.source === "chart_rule",
      upgradeAdvised: r.upgradeAdvised,
      sizes: skus,
    },
    { headers },
  );
}

export async function OPTIONS(req: Request) {
  return new Response(null, { status: 204, headers: corsHeaders(req) });
}
