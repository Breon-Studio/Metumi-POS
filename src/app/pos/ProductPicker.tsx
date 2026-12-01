"use client";

import Image from "next/image";
import { useEffect, useMemo, useRef, useState } from "react";
import { categoryColor, productImageUrl } from "@/lib/brand";
import type { CartLine, CatProduct } from "./types";
import { kes } from "@/lib/units";
import { BRAND } from "@brand/brand";

/**
 * Search + category browse. A barcode scanner types the code and presses Enter:
 * an exact barcode / SKU code match adds that SKU straight to the sale.
 */
export function ProductPicker({
  products,
  popular,
  onPick,
  onQuickAdd,
}: {
  products: CatProduct[];
  /** product ids, best seller first */
  popular: number[];
  onPick: (productId: number) => void;
  onQuickAdd: (line: CartLine) => void;
}) {
  const [q, setQ] = useState("");
  const [cat, setCat] = useState<string | null>(popular.length ? POPULAR : null);
  const [brand, setBrand] = useState<BrandTab>("all");
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => input.current?.focus(), []);

  const inBrand = (p: CatProduct, b: BrandTab) => b === "all" || brandTab(p) === b;
  const brandCounts = useMemo(() => {
    const c: Record<BrandTab, number> = { all: products.length, other: 0 };
    for (const t of BRAND.tillBrandTabs) c[t.id] = 0;
    for (const p of products) c[brandTab(p)]++;
    return c;
  }, [products]);
  const categories = useMemo(
    () => [...new Set(products.filter((p) => inBrand(p, brand)).map((p) => p.category ?? "Other"))],
    [products, brand],
  );

  const results = useMemo(() => {
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    // Popular: best sellers in rank order; typing a search looks through everything instead
    if (cat === POPULAR && !terms.length) {
      const rank = new Map(popular.map((id, i) => [id, i]));
      return products.filter((p) => rank.has(p.id) && inBrand(p, brand)).sort((a, b) => rank.get(a.id)! - rank.get(b.id)!);
    }
    return products.filter((p) => {
      if (!inBrand(p, brand)) return false;
      if (cat && cat !== POPULAR && (p.category ?? "Other") !== cat) return false;
      if (!terms.length) return true;
      const hay = `${p.name} ${p.brand ?? ""} ${p.brandDisplay ?? ""} ${p.category ?? ""} ${p.skus.map((k) => `${k.code} ${k.barcode ?? ""}`).join(" ")}`.toLowerCase();
      return terms.every((t) => hay.includes(t));
    });
  }, [products, popular, q, cat, brand]);

  const onEnter = () => {
    const code = q.trim().toUpperCase();
    for (const p of products) {
      const sku = p.skus.find((k) => k.barcode?.toUpperCase() === code || k.code.toUpperCase() === code);
      if (sku) {
        const base = p.bases.find((b) => b.id === sku.baseId);
        if (p.tintMode === "none" || (base && base.sellUntinted && p.tintMode === "tint")) {
          onQuickAdd({
            key: `${sku.id}`,
            skuId: sku.id,
            productId: p.id,
            description: [p.name, sku.label, base && base.name].filter(Boolean).join(" · "),
            qty: 1,
            unitPrice: sku.price,
            tintFee: 0,
            discount: 0,
            allowFraction: sku.allowFraction,
          });
        } else onPick(p.id);
        setQ("");
        return;
      }
    }
    if (results.length === 1) {
      onPick(results[0].id);
      setQ("");
    }
  };

  return (
    <section className="flex min-h-0 min-w-0 flex-col">
      <div className="space-y-4 border-b border-line bg-white px-6 pb-3 pt-5">
        <div className="flex flex-wrap items-center gap-3">
          <input
            ref={input}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && onEnter()}
            placeholder="Search products or scan a barcode…"
            className="min-w-64 flex-1 rounded border-2 border-line bg-cream px-4 py-3 text-base outline-none focus:border-brand-600 focus:bg-white"
          />
          <div role="tablist" aria-label="Brand" className="flex rounded border-2 border-line bg-cream p-1">
            {BRAND_TABS.map(([id, label]) => (
              <button
                key={id}
                role="tab"
                aria-selected={brand === id}
                onClick={() => {
                  setBrand(id);
                  setCat(popular.length ? POPULAR : null);
                }}
                className={`rounded-sm px-3.5 py-2 text-xs font-semibold uppercase tracking-[0.06em] transition ${brand === id ? "bg-white text-brand-600 shadow-card" : "text-[#444] hover:text-brand-600"}`}
              >
                {label} <span className="ml-0.5 font-normal text-stone-400">{brandCounts[id]}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="chip-scroll -mx-6 flex gap-2 overflow-x-auto px-6 pb-3.5">
          {popular.length > 0 && (
            <Chip active={cat === POPULAR} onClick={() => setCat(POPULAR)}>
              ★ Popular
            </Chip>
          )}
          <Chip active={!cat} onClick={() => setCat(null)}>
            All categories
          </Chip>
          {categories.map((c) => (
            <Chip key={c} active={cat === c} onClick={() => setCat(c)}>
              {c}
            </Chip>
          ))}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-6">
        <div className="mb-4 text-xs font-semibold uppercase tracking-[0.12em] text-stone-500">
          {results.length} product{results.length === 1 ? "" : "s"}
          {cat === POPULAR ? (q.trim() ? " · searching everything" : " · best sellers, last 60 days") : cat ? ` · ${cat}` : ""}
        </div>
        <div className="grid auto-rows-min grid-cols-[repeat(auto-fill,minmax(13.5rem,1fr))] gap-5">
        {results.map((p) => {
          const prices = p.skus.map((k) => k.price);
          const stock = p.skus.reduce((a, k) => a + Math.max(0, k.stock), 0);
          const low = p.skus.some((k) => k.stock <= k.reorderLevel);
          const img = productImageUrl(p.image);
          return (
            <button
              key={p.id}
              onClick={() => onPick(p.id)}
              className="group flex flex-col overflow-hidden rounded-lg border border-line bg-white text-left shadow-card transition hover:-translate-y-0.5 hover:shadow-lift"
            >
              <div className="relative aspect-[4/3] w-full overflow-hidden bg-cream">
                {img && (
                  <Image
                    src={img}
                    alt=""
                    fill
                    sizes="(min-width: 768px) 280px, 50vw"
                    className="object-cover transition duration-300 group-hover:scale-105"
                    onError={(e) => ((e.target as HTMLImageElement).style.display = "none")}
                  />
                )}
                {p.tintMode === "tint" && (
                  <span className="absolute left-2 top-2 rounded-full bg-white/90 px-2 py-0.5 text-[0.62rem] font-bold uppercase tracking-[0.12em] text-charcoal shadow-card">
                    <span className="mr-1 inline-block h-2 w-2 rounded-full bg-gradient-to-r from-brand-600 via-gold to-mblue align-middle" />
                    Tint
                  </span>
                )}
              </div>
              <div className="flex flex-1 flex-col gap-1 p-4">
                <span className="flex items-center gap-1.5 text-[0.62rem] font-bold uppercase tracking-[0.14em]" style={{ color: categoryColor(p.category) }}>
                  <span className="h-1.5 w-1.5 rounded-full" style={{ background: categoryColor(p.category) }} />
                  {p.brandDisplay ?? p.brand}
                </span>
                <span className="font-serif text-lg leading-snug">{p.name}</span>
                <span className="mt-auto flex items-center justify-between gap-2 border-t border-line pt-3 text-sm">
                  <span className="font-semibold">{prices.length ? `from ${kes(Math.min(...prices))}` : ""}</span>
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${stock <= 0 ? "bg-brand-50 text-brand-700" : low ? "bg-amber-100 text-amber-800" : "bg-cream text-stone-600"}`}>
                    {fmtQty(stock)} in stock
                  </span>
                </span>
              </div>
            </button>
          );
        })}
          {results.length === 0 && <p className="col-span-full p-6 text-center text-stone-500">No products match{q ? ` “${q}”` : ""}.</p>}
        </div>
      </div>
    </section>
  );
}

/** quick brand filters from brand/brand.ts, plus All and Other */
type BrandTab = string;
const BRAND_TABS: [BrandTab, string][] = [["all", "All"], ...BRAND.tillBrandTabs.map((t) => [t.id, t.label] as [string, string]), ...(BRAND.tillBrandTabs.length ? [["other", "Other"] as [string, string]] : [])];
function brandTab(p: CatProduct): BrandTab {
  const b = `${p.brandDisplay ?? ""} ${p.brand ?? ""}`.toLowerCase();
  return BRAND.tillBrandTabs.find((t) => t.match.some((m) => b.includes(m)))?.id ?? "other";
}

const POPULAR = "popular";

const fmtQty = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} className={`whitespace-nowrap rounded-full border px-3.5 py-1.5 text-xs font-semibold uppercase tracking-[0.06em] ${active ? "border-brand-600 bg-brand-600 text-white" : "border-line bg-white text-[#444] hover:border-brand-600 hover:text-brand-600"}`}>
      {children}
    </button>
  );
}
