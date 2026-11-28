"use client";

import { useActionState } from "react";
import { importRules, type ImportResult } from "./actions";
import { btn, input } from "@/components/ui";
import { BRAND } from "@brand/brand";

export function ImportForm() {
  const [state, action, pending] = useActionState<ImportResult | null, FormData>(importRules, null);
  return (
    <form action={action} className="space-y-3">
      <input type="file" name="file" accept=".csv,text/csv" className="block text-sm" />
      <textarea name="csv" rows={5} placeholder={`…or paste CSV here\nchart,code,base,product,colorant1,amount1\n${Object.keys(BRAND.charts)[0] ?? "chart"},AP156-5,Deep,,Red Oxide,12.5`} className={`${input} w-full font-mono`} />
      <button disabled={pending} className={btn}>{pending ? "Importing…" : "Import"}</button>
      {state && (
        <div className="text-sm">
          <p className="text-emerald-700">{state.ok} rules imported.</p>
          {state.skipped.length > 0 && <ul className="mt-1 list-disc pl-5 text-amber-700">{state.skipped.map((x) => <li key={x}>{x}</li>)}</ul>}
        </div>
      )}
    </form>
  );
}
