/**
 * Price rules shared by the till (works offline) and the server (web orders, reports).
 *
 * A line's unit price is the lowest of:
 *   - the shelf (list) price
 *   - the bulk price for the quantity of that SKU in the sale
 *   - any deal running right now on this channel that covers the item
 * Rules never stack: the customer simply gets the best of them. The tint fee is charged on top
 * unchanged, and a cashier's manual discount still comes off after this.
 */

export type PriceTier = { minQty: number; price: number };

export type DealRule = {
  id: number;
  name: string;
  badge: string | null;
  startsAt: string;
  endsAt: string;
  inStore: boolean;
  onWeb: boolean;
  kind: "percent" | "amount" | "price";
  value: number;
  minQty: number;
  scope: "all" | "brands" | "categories" | "products" | "skus";
  targetIds: number[];
  active: boolean;
};

export type PricedItem = { skuId: number; productId: number; brandId: number | null; categoryId: number | null; listPrice: number };

export type UnitPrice = {
  unitPrice: number;
  listPrice: number;
  rule: "bulk" | "deal" | null;
  dealId: number | null;
  /** e.g. "Black Friday · 20% off" or "Bulk price (5+)" */
  note: string | null;
};

export type Channel = "store" | "web";

export function dealIsLive(d: DealRule, channel: Channel, at: Date) {
  const t = at.getTime();
  return d.active && (channel === "store" ? d.inStore : d.onWeb) && t >= new Date(d.startsAt).getTime() && t < new Date(d.endsAt).getTime();
}

export function dealCovers(d: DealRule, item: Pick<PricedItem, "skuId" | "productId" | "brandId" | "categoryId">) {
  switch (d.scope) {
    case "all":
      return true;
    case "brands":
      return item.brandId != null && d.targetIds.includes(item.brandId);
    case "categories":
      return item.categoryId != null && d.targetIds.includes(item.categoryId);
    case "products":
      return d.targetIds.includes(item.productId);
    case "skus":
      return d.targetIds.includes(item.skuId);
  }
}

export function dealPrice(d: Pick<DealRule, "kind" | "value">, listPrice: number) {
  const p = d.kind === "percent" ? Math.round((listPrice * (100 - d.value)) / 100) : d.kind === "amount" ? listPrice - d.value : d.value;
  return Math.max(0, Math.min(listPrice, p));
}

export function dealLabel(d: Pick<DealRule, "kind" | "value" | "minQty">) {
  const what = d.kind === "percent" ? `${d.value}% off` : d.kind === "amount" ? `KES ${d.value.toLocaleString("en-KE")} off` : `now KES ${d.value.toLocaleString("en-KE")}`;
  return d.minQty > 1 ? `${what} when you buy ${d.minQty}+` : what;
}

export function tierFor(tiers: PriceTier[] | undefined, qty: number): PriceTier | null {
  let best: PriceTier | null = null;
  for (const t of tiers ?? []) if (qty >= t.minQty && (!best || t.price < best.price)) best = t;
  return best;
}

/**
 * @param qty how many of this SKU are in the whole sale (summed across lines)
 */
export function unitPriceFor(item: PricedItem, qty: number, ctx: { tiers?: PriceTier[]; deals: DealRule[]; channel: Channel; at: Date }): UnitPrice {
  let out: UnitPrice = { unitPrice: item.listPrice, listPrice: item.listPrice, rule: null, dealId: null, note: null };

  const tier = tierFor(ctx.tiers, qty);
  if (tier && tier.price < out.unitPrice) {
    out = { ...out, unitPrice: tier.price, rule: "bulk", note: `Bulk price (${tier.minQty}+)` };
  }
  for (const d of ctx.deals) {
    if (!dealIsLive(d, ctx.channel, ctx.at) || qty < d.minQty || !dealCovers(d, item)) continue;
    const p = dealPrice(d, item.listPrice);
    if (p < out.unitPrice) out = { ...out, unitPrice: p, rule: "deal", dealId: d.id, note: `${d.badge || d.name} · ${dealLabel(d)}` };
  }
  return out;
}

/** Price every line of a sale, adding up each SKU's quantity across lines first. */
export function priceLines<L extends { skuId: number; qty: number }>(
  lines: L[],
  itemOf: (l: L) => PricedItem | undefined,
  ctx: { tiersOf: (skuId: number) => PriceTier[] | undefined; deals: DealRule[]; channel: Channel; at: Date },
): (L & { price: UnitPrice })[] {
  const qtyBySku = new Map<number, number>();
  for (const l of lines) qtyBySku.set(l.skuId, (qtyBySku.get(l.skuId) ?? 0) + l.qty);
  return lines.map((l) => {
    const item = itemOf(l);
    if (!item) return { ...l, price: { unitPrice: 0, listPrice: 0, rule: null, dealId: null, note: null } };
    return { ...l, price: unitPriceFor(item, qtyBySku.get(l.skuId) ?? l.qty, { tiers: ctx.tiersOf(l.skuId), deals: ctx.deals, channel: ctx.channel, at: ctx.at }) };
  });
}
