"use client";

import { useActionState, useMemo, useState } from "react";
import { btn, input } from "@/components/ui";
import { dealCovers, dealLabel, dealPrice, type DealRule } from "@/lib/pricing";
import { saveDeal, type DealFormState } from "./actions";
import { BRAND } from "@brand/brand";

type Option = { id: number; label: string; sub?: string };
export type PreviewSku = { id: number; productId: number; brandId: number | null; categoryId: number | null; label: string; price: number; cost: number | null };
export type DealDraft = {
  id?: number;
  name: string;
  badge: string;
  description: string;
  startsAt: string;
  endsAt: string;
  inStore: boolean;
  onWeb: boolean;
  kind: DealRule["kind"];
  value: number | "";
  minQty: number;
  scope: DealRule["scope"];
  targetIds: number[];
};
export type Preset = { label: string; draft: Partial<DealDraft> };

const SCOPES: [DealRule["scope"], string][] = [
  ["all", "Everything"],
  ["brands", "Brands"],
  ["categories", "Categories"],
  ["products", "Products (all sizes)"],
  ["skus", "Specific items (one size / base)"],
];
const KES = (n: number) => `KES ${n.toLocaleString("en-KE")}`;

export function DealForm({ deal, options, skus, presets }: { deal: DealDraft; options: Record<Exclude<DealRule["scope"], "all">, Option[]>; skus: PreviewSku[]; presets: Preset[] }) {
  const [d, setD] = useState<DealDraft>(deal);
  const [q, setQ] = useState("");
  const [state, action, pending] = useActionState<DealFormState, FormData>(saveDeal, null);
  const set = <K extends keyof DealDraft>(k: K, v: DealDraft[K]) => setD((x) => ({ ...x, [k]: v }));

  const shown = useMemo(() => {
    const list = d.scope === "all" ? [] : options[d.scope];
    const t = q.trim().toLowerCase();
    return (t ? list.filter((o) => `${o.label} ${o.sub ?? ""}`.toLowerCase().includes(t)) : list).slice(0, 300);
  }, [d.scope, options, q]);
  const chosen = new Set(d.targetIds);

  const rule = { kind: d.kind, value: Number(d.value) || 0, minQty: d.minQty, scope: d.scope, targetIds: d.targetIds };
  const covered = skus.filter((k) => dealCovers(rule as DealRule, { skuId: k.id, productId: k.productId, brandId: k.brandId, categoryId: k.categoryId }));
  const belowCost = rule.value ? covered.filter((k) => k.cost != null && dealPrice(rule, k.price) < k.cost) : [];

  return (
    <form action={action} className="grid gap-6 lg:grid-cols-[1fr_22rem]">
      {d.id && <input type="hidden" name="id" value={d.id} />}
      <div className="space-y-6">
        {!d.id && presets.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-stone-500">Start from:</span>
            {presets.map((p) => (
              <button
                type="button"
                key={p.label}
                onClick={() => setD((x) => ({ ...x, ...p.draft }))}
                className="rounded-full border border-line bg-white px-3 py-1 text-xs font-semibold uppercase tracking-[0.06em] hover:border-brand-600 hover:text-brand-600"
              >
                {p.label}
              </button>
            ))}
          </div>
        )}

        <Section n={1} title="Name it">
          <div className="grid gap-3 sm:grid-cols-[1fr_12rem]">
            <label className="text-sm">
              Deal name
              <input name="name" required value={d.name} onChange={(e) => set("name", e.target.value)} placeholder="Black Friday 2026" className={`${input} mt-1 w-full`} />
            </label>
            <label className="text-sm">
              Badge
              <input name="badge" value={d.badge} maxLength={24} onChange={(e) => set("badge", e.target.value)} placeholder="BLACK FRIDAY" className={`${input} mt-1 w-full uppercase`} />
            </label>
          </div>
          <label className="mt-3 block text-sm">
            Line for the website banner (optional)
            <input name="description" value={d.description} onChange={(e) => set("description", e.target.value)} placeholder={BRAND.examples.dealBanner} className={`${input} mt-1 w-full`} />
          </label>
        </Section>

        <Section n={2} title="When and where">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm">
              Starts (Nairobi time)
              <input type="datetime-local" name="startsAt" required value={d.startsAt} onChange={(e) => set("startsAt", e.target.value)} className={`${input} mt-1 w-full`} />
            </label>
            <label className="text-sm">
              Ends
              <input type="datetime-local" name="endsAt" required value={d.endsAt} onChange={(e) => set("endsAt", e.target.value)} className={`${input} mt-1 w-full`} />
            </label>
          </div>
          <div className="mt-3 flex flex-wrap gap-5 text-sm">
            <label className="flex items-center gap-2">
              <input type="checkbox" name="inStore" checked={d.inStore} onChange={(e) => set("inStore", e.target.checked)} /> In the shop (tills)
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" name="onWeb" checked={d.onWeb} onChange={(e) => set("onWeb", e.target.checked)} /> On the website
            </label>
          </div>
        </Section>

        <Section n={3} title="The offer">
          <div className="flex flex-wrap gap-2">
            {(
              [
                ["percent", "% off"],
                ["amount", "KES off each"],
                ["price", "Fixed price"],
              ] as const
            ).map(([k, l]) => (
              <label key={k} className={`cursor-pointer rounded border-2 px-3 py-2 text-sm font-semibold ${d.kind === k ? "border-brand-600 bg-brand-50 text-brand-700" : "border-line"}`}>
                <input type="radio" name="kind" value={k} checked={d.kind === k} onChange={() => set("kind", k)} className="sr-only" />
                {l}
              </label>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap items-end gap-3 text-sm">
            <label>
              {d.kind === "percent" ? "Percent off" : d.kind === "amount" ? "KES off each unit" : "Price each (KES)"}
              <input name="value" type="number" min={1} max={d.kind === "percent" ? 90 : undefined} required value={d.value} onChange={(e) => set("value", e.target.value === "" ? "" : Number(e.target.value))} className={`${input} mt-1 block w-32`} />
            </label>
            <label>
              When they buy at least
              <input name="minQty" type="number" min={1} step="any" value={d.minQty} onChange={(e) => set("minQty", Math.max(1, Number(e.target.value) || 1))} className={`${input} mt-1 block w-24`} />
            </label>
            <span className="pb-2 text-stone-500">{rule.value ? dealLabel(rule) : ""}</span>
          </div>
          {d.kind === "price" && d.scope !== "skus" && <p className="mt-2 text-xs text-brand-700">A fixed price needs specific items (one size each). Choose &quot;Specific items&quot; below.</p>}
        </Section>

        <Section n={4} title="What it covers">
          <select name="scope" value={d.scope} onChange={(e) => setD((x) => ({ ...x, scope: e.target.value as DealRule["scope"], targetIds: [] }))} className={`${input} w-full sm:w-80`}>
            {SCOPES.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
          {d.scope !== "all" && (
            <div className="mt-3 rounded-lg border border-line">
              <div className="flex items-center gap-2 border-b border-line p-2">
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search…" className={`${input} flex-1`} />
                <span className="text-xs text-stone-500">{d.targetIds.length} chosen</span>
                {d.targetIds.length > 0 && (
                  <button type="button" className="text-xs underline" onClick={() => set("targetIds", [])}>
                    clear
                  </button>
                )}
              </div>
              <div className="max-h-72 overflow-y-auto p-1">
                {shown.map((o) => (
                  <label key={o.id} className={`flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-cream ${chosen.has(o.id) ? "bg-brand-50" : ""}`}>
                    <input
                      type="checkbox"
                      checked={chosen.has(o.id)}
                      onChange={(e) => set("targetIds", e.target.checked ? [...d.targetIds, o.id] : d.targetIds.filter((x) => x !== o.id))}
                    />
                    <span className="flex-1">{o.label}</span>
                    {o.sub && <span className="text-xs text-stone-500">{o.sub}</span>}
                  </label>
                ))}
                {!shown.length && <p className="p-3 text-sm text-stone-500">Nothing matches.</p>}
              </div>
            </div>
          )}
          {d.targetIds.map((id) => (
            <input key={id} type="hidden" name="targetIds" value={id} />
          ))}
        </Section>
      </div>

      <aside className="space-y-4 lg:sticky lg:top-6 lg:self-start">
        <div className="rounded-lg border border-line bg-white p-5 shadow-card">
          <div className="eyebrow mb-2">Preview</div>
          {d.badge && (
            <div>
              <span className="mb-2 inline-block rounded bg-brand-600 px-2 py-0.5 text-[0.7rem] font-bold uppercase tracking-[0.08em] text-white">{d.badge}</span>
            </div>
          )}
          <div className="font-serif text-xl">{d.name || "Untitled deal"}</div>
          <div className="text-sm text-stone-600">{rule.value ? dealLabel(rule) : "Set the offer"}</div>
          <div className="mt-3 text-sm">
            Covers <b>{covered.length}</b> item{covered.length === 1 ? "" : "s"} (sizes and bases)
          </div>
          <ul className="mt-3 divide-y divide-line text-sm">
            {covered.slice(0, 8).map((k) => (
              <li key={k.id} className="flex justify-between gap-2 py-1.5">
                <span className="min-w-0 truncate">{k.label}</span>
                <span className="whitespace-nowrap">
                  {rule.value ? (
                    <>
                      <s className="text-stone-400">{KES(k.price)}</s> <b className={k.cost != null && dealPrice(rule, k.price) < k.cost ? "text-brand-700" : ""}>{KES(dealPrice(rule, k.price))}</b>
                    </>
                  ) : (
                    KES(k.price)
                  )}
                </span>
              </li>
            ))}
          </ul>
          {covered.length > 8 && <div className="mt-1 text-xs text-stone-500">…and {covered.length - 8} more</div>}
          {belowCost.length > 0 && (
            <p className="mt-3 rounded bg-brand-50 px-3 py-2 text-xs text-brand-700">
              {belowCost.length} item{belowCost.length === 1 ? "" : "s"} would sell below buying price.
            </p>
          )}
          <p className="mt-3 text-xs text-stone-500">Best price wins: if an item already has a lower bulk price, the customer gets that. Tint fees are charged as normal.</p>
        </div>
        {state?.error && <p className="rounded bg-brand-50 px-3 py-2 text-sm text-brand-700">{state.error}</p>}
        <button disabled={pending} className={`${btn} w-full py-3`}>
          {pending ? "Saving…" : d.id ? "Save changes" : "Create deal"}
        </button>
      </aside>
    </form>
  );
}

function Section({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border border-line bg-white p-5 shadow-card">
      <h2 className="mb-4 flex items-center gap-3 font-serif text-lg">
        <span className="grid h-7 w-7 place-items-center rounded-full bg-brand-600 font-sans text-xs font-bold text-white">{n}</span>
        {title}
      </h2>
      {children}
    </section>
  );
}
