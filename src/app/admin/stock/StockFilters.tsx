"use client";

import Link from "next/link";
import { input, btnGhost } from "@/components/ui";
import { SORTS } from "./sorts";

type Opt = { id: number; name: string };

/** GET form that re-submits as soon as a dropdown changes, so filters apply instantly. */
export function StockFilters({
  q,
  brand,
  category,
  level,
  sort,
  brands,
  categories,
}: {
  q: string;
  brand: string;
  category: string;
  level: string;
  sort: string;
  brands: Opt[];
  categories: Opt[];
}) {
  const submit = (e: React.ChangeEvent<HTMLSelectElement>) => e.currentTarget.form?.requestSubmit();
  const active = q || brand || category;
  return (
    <form className="mb-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-[minmax(14rem,2fr)_1fr_1fr_1fr_auto]">
      <input type="hidden" name="level" value={level} />
      <input name="q" defaultValue={q} placeholder="Search product, SKU code or barcode" className={input} />
      <select name="brand" defaultValue={brand} onChange={submit} className={input} aria-label="Brand">
        <option value="">All brands</option>
        {brands.map((b) => (
          <option key={b.id} value={b.id}>
            {b.name}
          </option>
        ))}
      </select>
      <select name="category" defaultValue={category} onChange={submit} className={input} aria-label="Category">
        <option value="">All categories</option>
        {categories.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
      <select name="sort" defaultValue={sort} onChange={submit} className={input} aria-label="Sort by">
        {SORTS.map(([v, label]) => (
          <option key={v} value={v}>
            Sort: {label}
          </option>
        ))}
      </select>
      <div className="flex gap-2">
        <button className={btnGhost}>Search</button>
        {active && (
          <Link href={`/admin/stock?level=${level}&sort=${sort}`} className="self-center text-xs font-semibold uppercase tracking-[0.06em] text-brand-600 hover:underline">
            Clear
          </Link>
        )}
      </div>
    </form>
  );
}
