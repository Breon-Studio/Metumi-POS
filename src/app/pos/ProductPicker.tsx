"use client";

import { useEffect, useMemo, useRef, useState } from "react";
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
    <section className="flex min-h-0 flex-col">
      <div className="space-y-3 border-b bg-white p-4">
        <input
          ref={input}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && onEnter()}
          placeholder="Search product, brand, SKU or scan a barcode…"
          className="w-full rounded-lg border-2 border-stone-200 px-4 py-3 text-lg outline-none focus:border-brand-500"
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
          return (
            <button
              key={p.id}
              onClick={() => onPick(p.id)}
              className="flex flex-col rounded-xl border border-stone-200 bg-white p-3 text-left shadow-sm hover:border-brand-500 hover:shadow"
            >
              <span className="text-xs uppercase tracking-wide text-stone-500">{p.brandDisplay ?? p.brand}</span>
              <span className="font-medium leading-snug">{p.name}</span>
              <span className="mt-auto flex items-end justify-between pt-2 text-sm">
                <span className="font-semibold text-brand-700">{prices.length ? `from ${kes(Math.min(...prices))}` : ""}</span>
                <span className="flex gap-1">
                  {p.tintMode === "tint" && <Badge className="bg-gradient-to-r from-rose-200 via-amber-100 to-sky-200">tint</Badge>}
                  <Badge className={stock <= 0 ? "bg-red-100 text-red-700" : low ? "bg-amber-100 text-amber-800" : "bg-stone-100 text-stone-600"}>{fmtQty(stock)}</Badge>
                </span>
              </span>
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
    <button onClick={onClick} className={`whitespace-nowrap rounded-full px-3 py-1 text-sm ${active ? "bg-brand-600 text-white" : "bg-stone-100 text-stone-700 hover:bg-stone-200"}`}>
      {children}
    </button>
  );
}

function Badge({ className, children }: { className?: string; children: React.ReactNode }) {
  return <span className={`rounded px-1.5 py-0.5 text-xs ${className}`}>{children}</span>;
}
