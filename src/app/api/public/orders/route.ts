import { randomUUID } from "node:crypto";
import { z } from "zod";
import { db, schema as s } from "@/db";
import { loadCatalogue, webLocationId } from "@/server/catalogue";
import { applyMovement } from "@/server/stock";
import { nextNumber, SaleError } from "@/server/sales";
import { baseForColour, corsHeaders, lookupColour, parseWebSize, untintedSku } from "@/server/web";
import { clientIp, jsonError, rateLimited } from "@/server/http";
import { normalisePhone } from "@/server/mpesa";
import { upsertWebCustomer } from "@/server/customers";
import { inArray } from "drizzle-orm";
import { priceLines, type PricedItem } from "@/lib/pricing";
import { currentDeals } from "@/server/pricing";
import { effectiveTaxType } from "@/lib/tax";
import { etimsConfig } from "@/server/etims/config";
import { currentLicence } from "@/server/licence";

const orderInput = z.object({
  customer: z.object({
    name: z.string().trim().min(2).max(120),
    phone: z.string().trim().min(9).max(20),
    email: z.string().trim().email().max(200).optional().or(z.literal("")),
    address: z.string().trim().max(500).optional(),
  }),
  note: z.string().max(1000).optional(),
  items: z
    .array(
      z.object({
        productId: z.string().max(20),
        size: z.string().max(60),
        qty: z.number().int().positive().max(500),
        colour: z.object({ chart: z.string().max(20).optional(), code: z.string().max(40) }).nullish(),
      }),
    )
    .min(1)
    .max(60),
});

/**
 * Place a web order. Prices are always recalculated here; the site's numbers are ignored.
 * Stock is reserved immediately (status "open") and returned if the order is cancelled.
 */
export async function POST(req: Request) {
  const headers = corsHeaders(req);
  try {
    if (currentLicence()?.status === "locked") {
      return Response.json({ error: "Online ordering is unavailable right now. Call or WhatsApp us to order." }, { status: 503, headers });
    }
    if (rateLimited(`order:${clientIp(req)}`, 10, 60 * 60_000)) {
      return Response.json({ error: "Too many orders from this connection. Call or WhatsApp us." }, { status: 429, headers });
    }
    const input = orderInput.parse(await req.json());
    const phone = normalisePhone(input.customer.phone) ?? input.customer.phone;
    const locationId = await webLocationId();
    const catalogue = await loadCatalogue(locationId);

    const deals = await currentDeals();
    const lines: (typeof s.saleLines.$inferInsert)[] = [];
    const items: PricedItem[] = [];
    const taxTypes = new Map<number, string>();
    const tiersBySku = new Map<number, { minQty: number; price: number }[] | undefined>();
    const warnings: string[] = [];
    for (const item of input.items) {
      const p = catalogue.find((x) => (x.webId === item.productId || `m${x.id}` === item.productId) && x.webVisible);
      if (!p) throw new SaleError(`Product ${item.productId} is not available`);
      const { label, tinted } = parseWebSize(item.size);

      let sku = untintedSku(p, label);
      let colourSnap: Partial<typeof s.saleLines.$inferInsert> = {};
      let tintFee = 0;

      if (item.colour?.code && p.tintMode === "tint") {
        const colour = await lookupColour(item.colour.chart || p.chart || "", item.colour.code);
        if (!colour) throw new SaleError(`Colour ${item.colour.code} is not on the ${p.chart} chart`);
        const r = await baseForColour(p, colour);
        sku = p.skus.find((k) => k.label === label && k.baseId === r.base?.id);
        if (r.upgradeAdvised) warnings.push(`${p.name} ${label} in ${colour.name}: may need a deeper base — staff will confirm`);
        tintFee = sku?.tintFee ?? 0;
        colourSnap = {
          colourId: colour.id,
          colourChart: colour.chartId,
          colourCode: colour.code,
          colourName: colour.name,
          colourHex: colour.hex,
          baseName: r.base?.name ?? null,
          formula: (r.formula as object) ?? null,
        };
      } else if (item.colour?.code && p.tintMode === "fixed") {
        const fc = p.fixedColours?.find((c) => c.name === item.colour!.code || c.code === item.colour!.code);
        if (!fc) throw new SaleError(`${p.name} is not available in ${item.colour.code}`);
        colourSnap = { colourName: fc.name, colourHex: fc.hex, colourCode: fc.code ?? null };
      } else if (tinted) {
        throw new SaleError(`${p.name} ${label}: choose a colour code for tinting`);
      }

      if (!sku) throw new SaleError(`${p.name} is not sold in ${label}`);
      const lineTotal = item.qty * (sku.price + tintFee);
      taxTypes.set(sku.id, effectiveTaxType(p.taxType, etimsConfig().vatRegistered));
      items.push({ skuId: sku.id, productId: p.id, brandId: p.brandId, categoryId: p.categoryId, listPrice: sku.price });
      tiersBySku.set(sku.id, sku.tiers);
      lines.push({
        saleId: "",
        skuId: sku.id,
        description: [p.name, label, colourSnap.baseName && `${colourSnap.baseName} base`].filter(Boolean).join(" · "),
        qty: item.qty,
        unitPrice: sku.price,
        tintFee,
        discount: 0,
        lineTotal,
        ...colourSnap,
      });
    }

    // bulk prices and website deals, worked out here (never trusted from the site)
    const priced = priceLines(
      lines.map((l, i) => ({ ...l, i, skuId: l.skuId, qty: Number(l.qty) })),
      (l) => items[l.i],
      { tiersOf: (id) => tiersBySku.get(id), deals, channel: "web", at: new Date() },
    );
    for (const { i, price } of priced) {
      const l = lines[i];
      l.listPrice = price.listPrice;
      l.unitPrice = price.unitPrice;
      l.priceRule = price.rule;
      l.priceNote = price.note;
      l.dealId = price.dealId;
      l.lineTotal = Math.round(Number(l.qty) * (price.unitPrice + (l.tintFee ?? 0)));
    }
    const subtotal = lines.reduce((a, l) => a + l.lineTotal, 0);
    const id = randomUUID();

    const number = await db.transaction(async (tx) => {
      const n = await nextNumber(tx, "WEB");
      const customerId = await upsertWebCustomer(tx, input.customer.name, input.customer.phone, input.customer.email || null);
      const costs = new Map(
        (await tx.select({ id: s.skus.id, cost: s.skus.cost }).from(s.skus).where(inArray(s.skus.id, lines.map((l) => l.skuId)))).map((r) => [r.id, r.cost]),
      );
      const number = `WEB-${String(n).padStart(6, "0")}`;
      await tx.insert(s.sales).values({
        id,
        number,
        channel: "web",
        status: "open",
        locationId,
        customerId,
        customerName: input.customer.name,
        customerPhone: phone,
        customerEmail: input.customer.email || null,
        deliveryAddress: input.customer.address || null,
        note: [input.note, ...warnings].filter(Boolean).join("\n") || null,
        subtotal,
        total: subtotal,
        soldAt: new Date(),
      });
      await tx.insert(s.saleLines).values(lines.map((l) => ({ ...l, saleId: id, unitCost: costs.get(l.skuId) ?? null, taxType: taxTypes.get(l.skuId) ?? "B" })));
      for (const l of lines) {
        await applyMovement(tx, { skuId: l.skuId, locationId, qtyDelta: -Number(l.qty), reason: "web_order", saleId: id });
      }
      return number;
    });

    return Response.json(
      {
        ok: true,
        orderNumber: number,
        total: subtotal,
        lines: lines.map((l) => ({
          description: l.description,
          colour: l.colourName ?? null,
          qty: l.qty,
          unitPrice: l.unitPrice + (l.tintFee ?? 0),
          wasPrice: l.priceRule ? (l.listPrice ?? l.unitPrice) + (l.tintFee ?? 0) : null,
          deal: l.priceNote ?? null,
          lineTotal: l.lineTotal,
        })),
        saved: lines.reduce((a, l) => a + Math.round(((l.listPrice ?? l.unitPrice) - l.unitPrice) * Number(l.qty)), 0),
        warnings,
      },
      { status: 201, headers },
    );
  } catch (e) {
    const res = jsonError(e);
    for (const [k, v] of Object.entries(headers)) res.headers.set(k, v);
    return res;
  }
}

export async function OPTIONS(req: Request) {
  return new Response(null, { status: 204, headers: corsHeaders(req) });
}
