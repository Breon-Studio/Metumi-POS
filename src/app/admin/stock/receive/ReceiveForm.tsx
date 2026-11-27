"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { receiveStock } from "../actions";
import { btn, btnGhost, input } from "@/components/ui";
import { kes } from "@/lib/units";

type Sku = { id: number; code: string; barcode: string | null; label: string; cost: number | null };
type Line = { skuId: number; qty: number; unitCost: number | null };

export function ReceiveForm({ locations, suppliers, skus }: { locations: { id: number; name: string }[]; suppliers: string[]; skus: Sku[] }) {
  const [locationId, setLocationId] = useState(locations[0]?.id);
  const [supplier, setSupplier] = useState("");
  const [reference, setReference] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [q, setQ] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const byId = useMemo(() => new Map(skus.map((k) => [k.id, k])), [skus]);

  const matches = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (t.length < 2) return [];
    return skus.filter((k) => k.label.toLowerCase().includes(t) || k.code.toLowerCase().includes(t) || k.barcode === q.trim()).slice(0, 12);
  }, [q, skus]);

  const add = (k: Sku) => {
    setLines((ls) => (ls.some((l) => l.skuId === k.id) ? ls : [...ls, { skuId: k.id, qty: 1, unitCost: k.cost }]));
    setQ("");
  };
  const total = lines.reduce((a, l) => a + l.qty * (l.unitCost ?? 0), 0);

  return (
    <div className="space-y-4">
      <div className="grid gap-2 rounded-lg border border-line bg-white shadow-card p-4 sm:grid-cols-3">
        <select value={locationId} onChange={(e) => setLocationId(Number(e.target.value))} className={input}>
          {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
        </select>
        <input list="suppliers" value={supplier} onChange={(e) => setSupplier(e.target.value)} placeholder="Supplier (e.g. Crown Paints, Basco)" className={input} />
        <datalist id="suppliers">{suppliers.map((x) => <option key={x} value={x} />)}</datalist>
        <input value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Invoice / delivery note no." className={input} />
      </div>

      <div className="relative rounded-lg border border-line bg-white shadow-card p-4">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (matches[0]) add(matches[0]); } }}
          placeholder="Type a product, SKU code or scan a barcode to add a line"
          className={`${input} w-full`}
        />
        {matches.length > 0 && (
          <ul className="absolute left-4 right-4 z-10 mt-1 max-h-72 overflow-y-auto rounded-lg border bg-white shadow-lg">
            {matches.map((k) => (
              <li key={k.id}>
                <button onClick={() => add(k)} className="flex w-full justify-between px-3 py-2 text-left text-sm hover:bg-stone-50">
                  <span>{k.label}</span><span className="font-mono text-xs text-stone-500">{k.code}</span>
                </button>
              </li>
            ))}
          </ul>
        )}

        <table className="mt-4 w-full text-sm">
          <thead><tr className="text-left text-xs uppercase text-stone-500"><th className="py-1">Item</th><th className="w-28">Qty</th><th className="w-36">Unit cost (KES)</th><th className="w-28 text-right">Line</th><th className="w-8" /></tr></thead>
          <tbody className="divide-y">
            {lines.map((l, i) => (
              <tr key={l.skuId}>
                <td className="py-2">{byId.get(l.skuId)?.label}</td>
                <td><input type="number" min="0" step="any" value={l.qty} onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, qty: Number(e.target.value) } : x)))} className={`${input} w-24`} /></td>
                <td><input type="number" min="0" value={l.unitCost ?? ""} onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, unitCost: e.target.value === "" ? null : Number(e.target.value) } : x)))} className={`${input} w-32`} /></td>
                <td className="text-right">{l.unitCost != null ? kes(l.qty * l.unitCost) : "—"}</td>
                <td className="text-right"><button onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))} className="text-red-600">×</button></td>
              </tr>
            ))}
            {!lines.length && <tr><td colSpan={5} className="py-6 text-center text-stone-500">No lines yet.</td></tr>}
          </tbody>
        </table>
        {lines.length > 0 && <div className="mt-3 text-right font-semibold">Delivery value {kes(total)}</div>}
      </div>

      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="flex gap-2">
        <button
          disabled={!lines.length || pending || lines.some((l) => !(l.qty > 0))}
          onClick={() =>
            start(async () => {
              setError(null);
              try {
                await receiveStock(JSON.stringify({ locationId, supplier, reference, lines, updateCost: true }));
              } catch (e) {
                if (e instanceof Error && e.message.includes("NEXT_REDIRECT")) throw e;
                setError(e instanceof Error ? e.message : "Failed");
              }
            })
          }
          className={btn}
        >
          {pending ? "Saving…" : `Receive ${lines.length} line(s)`}
        </button>
        <Link href="/admin/stock" className={btnGhost}>Cancel</Link>
      </div>
    </div>
  );
}
