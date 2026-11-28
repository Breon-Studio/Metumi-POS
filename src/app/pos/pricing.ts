import { priceLines, type DealRule, type PricedItem, type PriceTier } from "@/lib/pricing";
import type { CartLine, CatProduct } from "./types";

export type SkuIndex = Map<number, { item: PricedItem; tiers?: PriceTier[] }>;

export function skuIndex(products: CatProduct[]): SkuIndex {
  const m: SkuIndex = new Map();
  for (const p of products)
    for (const k of p.skus) m.set(k.id, { item: { skuId: k.id, productId: p.id, brandId: p.brandId ?? null, categoryId: p.categoryId ?? null, listPrice: k.price }, tiers: k.tiers });
  return m;
}

/**
 * Apply bulk prices and deals to the cart. Lines keep the shelf price they were added at
 * (so an offline till with an older price list still sells at the price it showed).
 */
export function pricedCart(cart: CartLine[], index: SkuIndex, deals: DealRule[], tiers: Record<number, PriceTier[]> | null, at: Date): CartLine[] {
  return priceLines(
    cart,
    (l) => {
      const e = index.get(l.skuId);
      return e ? { ...e.item, listPrice: l.unitPrice } : { skuId: l.skuId, productId: l.productId, brandId: null, categoryId: null, listPrice: l.unitPrice };
    },
    { tiersOf: (id) => tiers?.[id] ?? index.get(id)?.tiers, deals, channel: "store", at },
  ).map(({ price, ...l }) => ({ ...l, unitPrice: price.unitPrice, listPrice: price.listPrice, priceRule: price.rule, priceNote: price.note, dealId: price.dealId }));
}
