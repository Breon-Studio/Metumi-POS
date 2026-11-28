"use client";

import { useMemo, useRef, useState } from "react";
import { saveCount } from "../../count/actions";

type Line = { id: number; item: string; code: string; barcode: string | null; category: string; counted: number | null; expected: number | null; batches: { batchNo: string | null; expiresOn: string | null; qtyLeft: number }[] };
type Status = "saving" | "saved" | "error";

export function CountScreen({ takeId, lines: initial }: { takeId: number; lines: Line[] }) {
  const [lines, setLines] = useState(initial);
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("All");
  const [onlyLeft, setOnlyLeft] = useState(false);
  const [status, setStatus] = useState<Record<number, Status>>({});
  const [error, setError] = useState<string | null>(null);
  const today = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const inputs = useRef(new Map<number, HTMLInputElement>());

  const cats = useMemo(() => ["All", ...new Set(initial.map((l) => l.category))], [initial]);
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return lines.filter(
      (l) =>
        (cat === "All" || l.category === cat) &&
        (!onlyLeft || l.counted == null) &&
        (!t || l.item.toLowerCase().includes(t) || l.code.toLowerCase().includes(t) || l.barcode === q.trim()),
    );
  }, [lines, q, cat, onlyLeft]);
  const done = lines.filter((l) => l.counted != null).length;

  const save = async (id: number, value: number | null) => {
    setLines((ls) => ls.map((l) => (l.id === id ? { ...l, counted: value } : l)));
    setStatus((s) => ({ ...s, [id]: "saving" }));
    const r = await saveCount(takeId, id, value);
    setStatus((s) => ({ ...s, [id]: r.ok ? "saved" : "error" }));
    if (!r.ok) setError(r.error);
  };

  return (
    <div className="mx-auto max-w-3xl px-3 pb-24 pt-3">
      <div className="sticky top-[57px] z-10 -mx-3 space-y-2 bg-cream px-3 pb-2 pt-1">
        <div className="flex items-center gap-2 text-sm">
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-line">
            <div className="h-full bg-brand-600 transition-all" style={{ width: `${lines.length ? (done / lines.length) * 100 : 0}%` }} />
          </div>
          <span className="whitespace-nowrap font-semibold">
            {done} / {lines.length}
          </span>
        </div>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && shown[0]) {
              e.preventDefault();
              inputs.current.get(shown[0].id)?.focus();
            }
          }}
          placeholder="Search or scan a barcode"
          className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2.5 text-base outline-none focus:border-brand-600"
        />
        <div className="flex gap-2 overflow-x-auto pb-1">
          <button onClick={() => setOnlyLeft((v) => !v)} className={`shrink-0 rounded-full border px-3 py-1 text-xs font-semibold ${onlyLeft ? "border-charcoal bg-charcoal text-white" : "border-line bg-white"}`}>
            Not counted yet
          </button>
          {cats.map((c) => (
            <button key={c} onClick={() => setCat(c)} className={`shrink-0 rounded-full border px-3 py-1 text-xs font-semibold ${cat === c ? "border-brand-600 bg-brand-600 text-white" : "border-line bg-white"}`}>
              {c}
            </button>
          ))}
        </div>
        {error && (
          <p className="rounded bg-brand-50 px-3 py-2 text-sm text-brand-700" onClick={() => setError(null)}>
            {error}
          </p>
        )}
      </div>

      <ul className="space-y-2">
        {shown.map((l) => {
          const st = status[l.id];
          const expired = l.batches.filter((b) => b.expiresOn && b.expiresOn < today);
          return (
            <li key={l.id} className={`rounded-lg border bg-white p-3 shadow-card ${l.counted != null ? "border-emerald-300" : "border-line"}`}>
              <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium leading-snug">{l.item}</div>
                  <div className="font-mono text-[0.7rem] text-stone-500">
                    {l.code}
                    {l.expected != null && <span className="ml-2 font-sans">system: {l.expected}</span>}
                  </div>
                  {l.batches.length > 0 && (
                    <div className="mt-1 flex flex-wrap gap-1">
                      {l.batches.slice(0, 3).map((b, i) => (
                        <span key={i} className={`rounded px-1.5 py-0.5 text-[0.65rem] ${b.expiresOn && b.expiresOn < today ? "bg-brand-600 font-semibold text-white" : "bg-cream text-stone-600"}`}>
                          {b.batchNo ?? "batch"} · exp {b.expiresOn}
                        </span>
                      ))}
                    </div>
                  )}
                  {expired.length > 0 && <div className="mt-1 text-[0.7rem] font-semibold text-brand-700">Expired tins: set them aside and tell a manager</div>}
                </div>
                <div className="flex items-center gap-1">
                  <button onClick={() => save(l.id, Math.max(0, (l.counted ?? 0) - 1))} className="h-11 w-11 rounded border border-line text-xl">
                    −
                  </button>
                  <input
                    ref={(el) => {
                      if (el) inputs.current.set(l.id, el);
                    }}
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step="any"
                    defaultValue={l.counted ?? ""}
                    key={`${l.id}-${l.counted}`}
                    onBlur={(e) => {
                      const v = e.target.value === "" ? null : Number(e.target.value);
                      if (v !== l.counted) save(l.id, v);
                    }}
                    onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                    className="h-11 w-20 rounded border border-stone-300 text-center text-lg font-semibold outline-none focus:border-brand-600"
                    placeholder="—"
                  />
                  <button onClick={() => save(l.id, (l.counted ?? 0) + 1)} className="h-11 w-11 rounded border border-line text-xl">
                    +
                  </button>
                </div>
              </div>
              <div className="mt-1 h-3 text-right text-[0.65rem]">
                {st === "saving" ? <span className="text-stone-400">saving…</span> : st === "saved" ? <span className="text-emerald-700">saved</span> : st === "error" ? <span className="text-brand-700">not saved</span> : null}
              </div>
            </li>
          );
        })}
        {!shown.length && <li className="py-10 text-center text-sm text-stone-500">{onlyLeft ? "Everything here is counted." : "Nothing matches."}</li>}
      </ul>
    </div>
  );
}
