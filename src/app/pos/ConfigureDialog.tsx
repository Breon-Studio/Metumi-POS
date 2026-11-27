"use client";

import { useMemo, useState } from "react";
import type { CartLine, CatProduct, Colour, Rule } from "./types";
import { resolveBase } from "@/lib/tint";
import { kes } from "@/lib/units";

const CHART_LABEL: Record<string, string> = { crown: "Crown", duracoat: "DuraCoat" };

export function ConfigureDialog({
  product: p,
  colours,
  rules,
  onAdd,
  onClose,
}: {
  product: CatProduct;
  colours: Colour[];
  rules: Rule[];
  onAdd: (line: CartLine) => void;
  onClose: () => void;
}) {
  const labels = useMemo(() => [...new Set(p.skus.map((k) => k.label))], [p]);
  const canWhite = p.tintMode !== "tint" || p.bases.some((b) => b.sellUntinted);
  const [label, setLabel] = useState(labels[0]);
  const [tinted, setTinted] = useState(p.tintMode === "tint" && !canWhite);
  const [chart, setChart] = useState(p.chart ?? "crown");
  const [search, setSearch] = useState("");
  const [colour, setColour] = useState<Colour | null>(null);
  const [baseOverride, setBaseOverride] = useState<number | null>(null);
  const [fixed, setFixed] = useState<{ name: string; code?: string; hex: string } | null>(p.fixedColours?.[0] ?? null);
  const [qty, setQty] = useState(1);

  const chartColours = useMemo(() => colours.filter((c) => c.chart === chart), [colours, chart]);
  const matches = useMemo(() => {
    const t = search.trim().toLowerCase();
    if (!t) return chartColours.slice(0, 48);
    const exact = chartColours.filter((c) => c.code.toLowerCase() === t);
    const rest = chartColours.filter((c) => c.code.toLowerCase() !== t && (c.code.toLowerCase().includes(t) || c.name.toLowerCase().includes(t)));
    return [...exact, ...rest].slice(0, 48);
  }, [chartColours, search]);

  const resolution = useMemo(() => {
    if (!tinted || !colour) return null;
    const productRule = rules.find((r) => r[0] === colour.id && r[1] === p.id);
    const chartRule = rules.find((r) => r[0] === colour.id && r[1] === null);
    return resolveBase(
      p.bases,
      colour.hex,
      productRule ? { baseName: productRule[2], formula: productRule[3] } : null,
      chartRule ? { baseName: chartRule[2], formula: chartRule[3] } : null,
    );
  }, [tinted, colour, rules, p]);

  const base = baseOverride != null ? p.bases.find((b) => b.id === baseOverride) ?? null : tinted ? resolution?.base ?? null : p.bases.find((b) => b.sellUntinted) ?? null;

  const skuFor = (lbl: string) =>
    p.tintMode === "tint" ? p.skus.find((k) => k.label === lbl && k.baseId === base?.id) : p.skus.find((k) => k.label === lbl);
  const sku = skuFor(label);
  const unit = sku ? sku.price + (tinted ? sku.tintFee : 0) : 0;
  const ready = !!sku && (!tinted || !!colour) && (p.tintMode !== "fixed" || !!fixed || !p.fixedColours?.length);

  const add = () => {
    if (!sku) return;
    const colourSnap = tinted && colour ? { id: colour.id, chart: colour.chart, code: colour.code, name: colour.name, hex: colour.hex } : p.tintMode === "fixed" && fixed ? { chart: "", code: fixed.code ?? fixed.name, name: fixed.name, hex: fixed.hex } : null;
    const baseName = p.tintMode === "tint" ? base?.name ?? null : null;
    onAdd({
      key: [sku.id, colourSnap?.chart, colourSnap?.code, tinted ? "t" : "w"].join("|"),
      skuId: sku.id,
      productId: p.id,
      description: [p.name, label, baseName && (tinted ? `${baseName} base` : baseName)].filter(Boolean).join(" · "),
      qty,
      unitPrice: sku.price,
      tintFee: tinted ? sku.tintFee : 0,
      discount: 0,
      allowFraction: sku.allowFraction,
      colour: colourSnap,
      baseName,
      formula: tinted ? resolution?.formula : undefined,
      baseConfirmed: tinted ? baseOverride != null || resolution?.source !== "suggested" : undefined,
    });
  };

  return (
    <div className="fixed inset-0 z-40 grid place-items-center bg-black/40 p-4" onClick={onClose}>
      <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-lg bg-white shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between border-b px-5 py-4">
          <div>
            <div className="eyebrow">{p.brandDisplay ?? p.brand} · {p.category}</div>
            <h2 className="mt-1 font-serif text-2xl">{p.name}</h2>
          </div>
          <button onClick={onClose} className="text-2xl leading-none text-stone-400 hover:text-stone-700" aria-label="Close">×</button>
        </div>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {/* size */}
          <div>
            <h3 className="mb-2 text-[0.68rem] font-bold uppercase tracking-[0.15em] text-stone-500">Size</h3>
            <div className="flex flex-wrap gap-2">
              {labels.map((l) => {
                const k = skuFor(l);
                return (
                  <button key={l} onClick={() => setLabel(l)} className={`rounded-lg border-2 px-3 py-2 text-left ${label === l ? "border-brand-600 bg-brand-50" : "border-stone-200"}`}>
                    <div className="font-semibold">{l}</div>
                    <div className="text-xs text-stone-500">
                      {k ? `${kes(k.price + (tinted ? k.tintFee : 0))} · ${fmt(k.stock)} in stock` : "not in this base"}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* colour */}
          {p.tintMode === "tint" && (
            <div>
              <div className="mb-2 flex gap-2">
                {canWhite && (
                  <button onClick={() => { setTinted(false); setBaseOverride(null); }} className={`rounded-lg border-2 px-3 py-1.5 text-sm ${!tinted ? "border-brand-600 bg-brand-50" : "border-stone-200"}`}>
                    {p.bases.find((b) => b.sellUntinted)?.name ?? "White"} (untinted)
                  </button>
                )}
                <button onClick={() => setTinted(true)} className={`rounded-lg border-2 px-3 py-1.5 text-sm ${tinted ? "border-brand-600 bg-brand-50" : "border-stone-200"}`}>
                  Tint to a colour
                </button>
              </div>

              {tinted && (
                <div className="space-y-3">
                  <div className="flex gap-2">
                    <select value={chart} onChange={(e) => { setChart(e.target.value); setColour(null); }} className="rounded border px-2">
                      {[...new Set(colours.map((c) => c.chart))].map((c) => (
                        <option key={c} value={c}>{CHART_LABEL[c] ?? c} chart</option>
                      ))}
                    </select>
                    <input autoFocus value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Colour code or name, e.g. AP153-1 or Sunray" className="flex-1 rounded border px-3 py-2" />
                  </div>
                  <div className="grid grid-cols-6 gap-2 sm:grid-cols-8">
                    {matches.map((c) => (
                      <button
                        key={c.id}
                        title={`${c.code} ${c.name}`}
                        onClick={() => { setColour(c); setBaseOverride(null); }}
                        className={`flex flex-col overflow-hidden rounded-lg border-2 text-left ${colour?.id === c.id ? "border-brand-600" : "border-transparent"}`}
                      >
                        <span className="h-10 w-full" style={{ background: c.hex }} />
                        <span className="truncate px-1 text-[10px] font-medium">{c.code}</span>
                      </button>
                    ))}
                    {!matches.length && <p className="col-span-full text-sm text-stone-500">No colour matches.</p>}
                  </div>

                  {colour && resolution && (
                    <div className="flex items-center gap-4 rounded-lg border border-line bg-cream p-3">
                      <span className="h-14 w-14 shrink-0 rounded-lg border" style={{ background: colour.hex }} />
                      <div className="flex-1 text-sm">
                        <div className="font-semibold">{CHART_LABEL[colour.chart]} {colour.code} · {colour.name}</div>
                        <div className="mt-1 flex flex-wrap items-center gap-2">
                          <span>Base:</span>
                          <select value={base?.id ?? ""} onChange={(e) => setBaseOverride(Number(e.target.value))} className="rounded border px-2 py-1">
                            {p.bases.map((b) => (
                              <option key={b.id} value={b.id}>{b.name}</option>
                            ))}
                          </select>
                          {baseOverride == null && resolution.source === "suggested" && (
                            <span className="rounded bg-amber-100 px-2 py-0.5 text-xs text-amber-800">suggested from the colour: confirm on the tinting machine</span>
                          )}
                          {baseOverride == null && (resolution.source === "product_rule" || resolution.source === "chart_rule") && (
                            <span className="rounded bg-emerald-100 px-2 py-0.5 text-xs text-emerald-800">from formula list</span>
                          )}
                        </div>
                        {resolution.upgradeAdvised && baseOverride == null && (
                          <div className="mt-1 text-xs text-red-700">
                            This is a {resolution.wanted.toLowerCase()} shade. {p.name} may not reach it: suggest a product with a {resolution.wanted} base.
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {p.tintMode === "fixed" && p.fixedColours?.length ? (
            <div>
              <h3 className="mb-2 text-[0.68rem] font-bold uppercase tracking-[0.15em] text-stone-500">Colour</h3>
              <div className="flex flex-wrap gap-2">
                {p.fixedColours.map((c) => (
                  <button key={c.name} onClick={() => setFixed(c)} className={`flex items-center gap-2 rounded-lg border-2 px-3 py-2 ${fixed?.name === c.name ? "border-brand-600" : "border-stone-200"}`}>
                    <span className="h-5 w-5 rounded border" style={{ background: c.hex }} /> {c.name}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>

        <div className="flex items-center gap-3 border-t border-line bg-cream px-5 py-4">
          <div className="flex items-center gap-2">
            <button className="h-10 w-10 rounded border bg-white text-lg" onClick={() => setQty((q) => Math.max(sku?.allowFraction ? 0.5 : 1, q - 1))}>−</button>
            <input type="number" value={qty} onChange={(e) => setQty(Math.max(0, Number(e.target.value)))} className="h-10 w-16 rounded border text-center" />
            <button className="h-10 w-10 rounded border bg-white text-lg" onClick={() => setQty((q) => q + 1)}>+</button>
          </div>
          <div className="ml-auto text-right">
            <div className="text-xs text-stone-500">{tinted && sku?.tintFee ? `incl. ${kes(sku.tintFee)} tinting` : ""}</div>
            <div className="font-serif text-2xl">{kes(unit * qty)}</div>
          </div>
          <button disabled={!ready || qty <= 0} onClick={add} className="rounded bg-brand-600 px-6 py-3 text-sm font-semibold uppercase tracking-[0.08em] text-white hover:bg-brand-700 disabled:opacity-40">
            Add to sale
          </button>
        </div>
      </div>
    </div>
  );
}

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
