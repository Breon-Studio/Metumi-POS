"use client";

import Image from "next/image";
import { useEffect, useMemo, useRef, useState } from "react";
import { categoryColor, productImageUrl } from "@/lib/brand";
import type { CartLine, CatProduct } from "./types";
import { kes } from "@/lib/units";

/**
 * Search + category browse. A barcode scanner types the code and presses Enter:
 * an exact barcode / SKU code match adds that SKU straight to the sale.
 */
export function ProductPicker({
  products,
  onPick,
  onQuickAdd,
}: {
  products: CatProduct[];
  onPick: (productId: number) => void;
  onQuickAdd: (line: CartLine) => void;
}) {
  const [q, setQ] = useState("");
  const [cat, setCat] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => input.current?.focus(), []);

  const categories = useMemo(() => [...new Set(products.map((p) => p.category ?? "Other"))], [products]);

  const results = useMemo(() => {
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    return products.filter((p) => {
      if (cat && (p.category ?? "Other") !== cat) return false;
      if (!terms.length) return true;
      const hay = `${p.name} ${p.brand ?? ""} ${p.brandDisplay ?? ""} ${p.category ?? ""} ${p.skus.map((k) => `${k.code} ${k.barcode ?? ""}`).join(" ")}`.toLowerCase();
      return terms.every((t) => hay.includes(t));
    });
  }, [products, q, cat]);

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
      <div className="space-y-3 border-b border-line bg-white p-4">
        <input
          ref={input}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && onEnter()}
          placeholder="Search product, brand, SKU or scan a barcode…"
          className="w-full rounded border-2 border-line bg-cream px-4 py-3 text-lg outline-none focus:border-brand-600 focus:bg-white"
        />
        <div className="flex gap-2 overflow-x-auto pb-1">
          <Chip active={!cat} onClick={() => setCat(null)}>
            All
          </Chip>
          {categories.map((c) => (
            <Chip key={c} active={cat === c} onClick={() => setCat(c)}>
              {c}
            </Chip>
          ))}
        </div>
      </div>
      <div className="grid min-h-0 flex-1 auto-rows-min grid-cols-2 gap-3 overflow-y-auto p-4 lg:grid-cols-3 xl:grid-cols-4">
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
                    sizes="(min-width: 1280px) 220px, (min-width: 1024px) 280px, 45vw"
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
              <div className="flex flex-1 flex-col p-3">
                <span className="flex items-center gap-1.5 text-[0.62rem] font-bold uppercase tracking-[0.14em]" style={{ color: categoryColor(p.category) }}>
                  <span className="h-1.5 w-1.5 rounded-full" style={{ background: categoryColor(p.category) }} />
                  {p.brandDisplay ?? p.brand}
                </span>
                <span className="mt-1 font-serif text-[1.05rem] leading-snug">{p.name}</span>
                <span className="mt-auto flex items-end justify-between border-t border-line pt-2 text-sm">
                  <span className="font-semibold">{prices.length ? `from ${kes(Math.min(...prices))}` : ""}</span>
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${stock <= 0 ? "bg-brand-50 text-brand-700" : low ? "bg-amber-100 text-amber-800" : "bg-cream text-stone-600"}`}>
                    {fmtQty(stock)} in stock
                  </span>
                </span>
              </div>
            </button>
          );
        })}
        {results.length === 0 && <p className="col-span-full p-6 text-center text-stone-500">No products match “{q}”.</p>}
      </div>
    </section>
  );
}

const fmtQty = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} className={`whitespace-nowrap rounded-full border px-3 py-1 text-xs font-semibold uppercase tracking-[0.06em] ${active ? "border-brand-600 bg-brand-600 text-white" : "border-line bg-white text-[#444] hover:border-brand-600 hover:text-brand-600"}`}>
      {children}
    </button>
  );
}
