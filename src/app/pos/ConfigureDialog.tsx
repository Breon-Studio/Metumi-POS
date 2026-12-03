"use client";

import { useMemo, useState } from "react";
import type { CartLine, CatProduct, Colour, Rule } from "./types";
import { resolveBase } from "@/lib/tint";
import { kes } from "@/lib/units";
import { BRAND } from "@brand/brand";

const CHART_LABEL: Record<string, string> = BRAND.charts;

export function ConfigureDialog({
  product: p,
  colours,
  popularColours,
  rules,
  onAdd,
  onClose,
}: {
  product: CatProduct;
  colours: Colour[];
  /** colour ids, most-mixed first */
  popularColours: number[];
  rules: Rule[];
  onAdd: (line: CartLine) => void;
  onClose: () => void;
}) {
  const labels = useMemo(() => [...new Set(p.skus.map((k) => k.label))], [p]);
  const canWhite = p.tintMode !== "tint" || p.bases.some((b) => b.sellUntinted);
  const [label, setLabel] = useState(labels[0]);
  const [tinted, setTinted] = useState(p.tintMode === "tint" && !canWhite);
  const [chart, setChart] = useState(p.chart ?? Object.keys(BRAND.charts)[0] ?? "");
  const [search, setSearch] = useState("");
  const rank = useMemo(() => new Map(popularColours.map((id, i) => [id, i])), [popularColours]);
  const hasPopular = (ch: string) => colours.some((c) => c.chart === ch && rank.has(c.id));
  const [family, setFamily] = useState<string | null>(() => (hasPopular(chart) ? POPULAR : null));
  const [colour, setColour] = useState<Colour | null>(null);
  const [baseOverride, setBaseOverride] = useState<number | null>(null);
  const [fixed, setFixed] = useState<{ name: string; code?: string; hex: string } | null>(p.fixedColours?.[0] ?? null);
  const [qty, setQty] = useState(1);
  const [mixAnyway, setMixAnyway] = useState(false);

  const chartColours = useMemo(() => colours.filter((c) => c.chart === chart), [colours, chart]);
  const families = useMemo(() => {
    const present = [...new Set(chartColours.map((c) => c.family ?? ""))].filter(Boolean);
    return present.sort((x, y) => familyRank(x) - familyRank(y));
  }, [chartColours]);
  const { matches, total } = useMemo(() => {
    const t = search.trim().toLowerCase();
    // Popular shades: most-mixed first; typing a name searches the whole chart instead
    const pool =
      family === POPULAR
        ? t
          ? chartColours
          : chartColours.filter((c) => rank.has(c.id)).sort((a, b) => rank.get(a.id)! - rank.get(b.id)!)
        : family
          ? chartColours.filter((c) => c.family === family)
          : chartColours;
    if (!t) return { matches: pool.slice(0, SHOW), total: pool.length };
    // names first: starts-with, then contains; an exact chart code still jumps to the top
    const score = (c: Colour) => {
      const n = c.name.toLowerCase();
      const code = c.code.toLowerCase();
      if (code === t) return 0;
      if (n === t) return 1;
      if (n.startsWith(t)) return 2;
      if (n.split(/\s+/).some((w) => w.startsWith(t))) return 3;
      if (n.includes(t)) return 4;
      if (code.includes(t)) return 5;
      return 9;
    };
    const hits = pool.map((c) => [score(c), c] as const).filter(([sc]) => sc < 9).sort((x, y) => x[0] - y[0]).map(([, c]) => c);
    return { matches: hits.slice(0, SHOW), total: hits.length };
  }, [chartColours, search, family, rank]);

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
  /** Before a colour (and so a base) is chosen, show the cheapest base price for that size. */
  const fromPrice = (lbl: string) => {
    const prices = p.skus.filter((k) => k.label === lbl).map((k) => k.price + k.tintFee);
    return prices.length ? `from ${kes(Math.min(...prices))} · pick a colour` : "";
  };
  const unit = sku ? sku.price + (tinted ? sku.tintFee : 0) : 0;
  // another maker's chart: its formulas are for that maker's bases, so block unless overridden
  const wrongChart = tinted && !!p.chart && chart !== p.chart;
  const ready = !!sku && (!tinted || !!colour) && (!wrongChart || mixAnyway) && (p.tintMode !== "fixed" || !!fixed || !p.fixedColours?.length);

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
      <div className="flex max-h-[94vh] w-full max-w-4xl flex-col overflow-hidden rounded-lg bg-white shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between border-b border-line px-6 py-5">
          <div>
            <div className="eyebrow">{p.brandDisplay ?? p.brand} · {p.category}</div>
            <h2 className="mt-1 font-serif text-2xl">{p.name}</h2>
          </div>
          <button onClick={onClose} className="text-2xl leading-none text-stone-400 hover:text-stone-700" aria-label="Close">×</button>
        </div>

        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-6 py-5">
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
                      {k
                        ? `${kes(k.price + (tinted ? k.tintFee : 0))} · ${fmt(k.stock)} in stock`
                        : tinted && !colour
                          ? fromPrice(l)
                          : "not in this base"}
                    </div>
                    {k?.tiers?.length ? (
                      <div className="mt-0.5 text-[0.68rem] font-semibold text-mblue">
                        {k.tiers.map((t) => `${t.minQty}+ @ ${kes(t.price + (tinted ? k.tintFee : 0))}`).join(" · ")}
                      </div>
                    ) : null}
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
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center gap-3">
                    <div role="tablist" aria-label="Colour chart" className="flex rounded border-2 border-line bg-cream p-1">
                      {[...new Set(colours.map((c) => c.chart))].map((c) => (
                        <button
                          key={c}
                          role="tab"
                          aria-selected={chart === c}
                          onClick={() => { setChart(c); setColour(null); setMixAnyway(false); setFamily(hasPopular(c) ? POPULAR : null); }}
                          className={`rounded-sm px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.06em] ${chart === c ? "bg-white text-brand-600 shadow-card" : "text-[#444]"}`}
                        >
                          {CHART_LABEL[c] ?? c} chart
                        </button>
                      ))}
                    </div>
                    <input
                      autoFocus
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Search colour name, e.g. Sunray, Drama Red, Florence Blue"
                      className="min-w-64 flex-1 rounded border-2 border-line px-3 py-2 outline-none focus:border-brand-600"
                    />
                  </div>
                  {(families.length > 1 || hasPopular(chart)) && (
                    <div className="flex flex-wrap gap-2">
                      {hasPopular(chart) && (
                        <FamilyChip active={family === POPULAR} onClick={() => setFamily(POPULAR)}>★ Popular shades</FamilyChip>
                      )}
                      <FamilyChip active={!family} onClick={() => setFamily(null)}>All colours</FamilyChip>
                      {/* one family is the whole chart, so its chip would repeat "All colours" */}
                      {families.length > 1 &&
                        families.map((f) => (
                          <FamilyChip key={f} active={family === f} onClick={() => setFamily(f)}>{f}</FamilyChip>
                        ))}
                    </div>
                  )}
                  {wrongChart && p.chart && (
                    <div role="alert" className="rounded-lg border-2 border-red-300 bg-red-50 p-3 text-sm text-red-800">
                      <div className="font-semibold">
                        {CHART_LABEL[chart] ?? chart} colours can&apos;t be mixed in {p.brandDisplay ?? p.brand} bases.
                      </div>
                      <div className="mt-0.5">The formulas are made for that maker&apos;s own bases, so the shade won&apos;t match. Pick from the {CHART_LABEL[p.chart] ?? p.chart} chart.</div>
                      <div className="mt-2 flex flex-wrap items-center gap-4">
                        <button
                          onClick={() => { setChart(p.chart!); setColour(null); setMixAnyway(false); setFamily(hasPopular(p.chart!) ? POPULAR : null); }}
                          className="rounded bg-red-700 px-4 py-2 text-xs font-semibold uppercase tracking-[0.06em] text-white hover:bg-red-800"
                        >
                          Use the {CHART_LABEL[p.chart] ?? p.chart} chart
                        </button>
                        {mixAnyway ? (
                          <span className="text-xs text-stone-500">Mixing anyway: match it by eye on the machine.</span>
                        ) : (
                          <button onClick={() => setMixAnyway(true)} className="text-[11px] text-stone-400 underline hover:text-stone-600">
                            mix anyway
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] gap-3">
                    {matches.map((c) => (
                      <button
                        key={c.id}
                        title={`${c.name} (${CHART_LABEL[c.chart] ?? ""} ${c.code})`}
                        onClick={() => { setColour(c); setBaseOverride(null); }}
                        className={`flex flex-col overflow-hidden rounded-lg border-2 bg-white text-left transition hover:shadow-lift ${colour?.id === c.id ? "border-brand-600 shadow-lift" : "border-line"}`}
                      >
                        <span className="h-16 w-full" style={{ background: c.hex }} />
                        <span className="px-2 pt-1.5 text-sm font-medium leading-tight line-clamp-2">{c.name}</span>
                        <span className="px-2 pb-1.5 text-[11px] text-stone-500">{c.code}</span>
                      </button>
                    ))}
                    {!matches.length && <p className="col-span-full text-sm text-stone-500">No colour called “{search}” on the {CHART_LABEL[chart] ?? chart} chart.</p>}
                  </div>
                  {total > matches.length && (
                    <p className="text-xs text-stone-500">
                      Showing {matches.length} of {total.toLocaleString()} colours. Type a name{families.length > 1 ? " or pick a family" : ""} to narrow it down.
                    </p>
                  )}

                  {colour && resolution && (
                    <div className="flex items-center gap-4 rounded-lg border border-line bg-cream p-3">
                      <span className="h-16 w-16 shrink-0 rounded-lg border border-line" style={{ background: colour.hex }} />
                      <div className="flex-1 text-sm">
                        <div className="font-serif text-xl leading-tight">{colour.name}</div>
                        <div className="text-xs text-stone-500">{CHART_LABEL[colour.chart]} chart · {colour.code}{colour.family ? ` · ${colour.family}` : ""}</div>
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

        <div className="flex items-center gap-3 border-t border-line bg-cream px-6 py-4">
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

const SHOW = 60;
const POPULAR = "__popular__";
const FAMILY_ORDER = ["Whites", "Pastels", "Neutral & Natural", "Soft & Muted", "Clean & Bright", "Accents"];
const familyRank = (f: string) => {
  const i = FAMILY_ORDER.indexOf(f);
  return i === -1 ? 99 : i;
};

function FamilyChip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={`rounded-full border px-3 py-1 text-xs font-semibold ${active ? "border-brand-600 bg-brand-600 text-white" : "border-line bg-white text-[#444] hover:border-brand-600 hover:text-brand-600"}`}
    >
      {children}
    </button>
  );
}

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
