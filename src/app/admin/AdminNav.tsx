"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { BRAND } from "@brand/brand";

type Item = readonly [href: string, label: string];
const GROUPS: { label: string; items: Item[] }[] = [
  { label: "Selling", items: [["/admin/sales", "Sales"], ["/admin/orders", "Web orders"], ["/admin/deals", "Deals"]] },
  { label: "Customers", items: [["/admin/customers", "Customers"], ["/admin/credit", "Credit tracker"]] },
  {
    label: "Stock",
    items: [["/admin/stock", "Stock levels"], ["/admin/stock/receive", "Receive stock"], ["/admin/stock/deliveries", "Deliveries"], ["/admin/stock/history", "Stock history"], ["/admin/stock/takes", "Stock takes"], ["/admin/stock/expiry", "Shelf life"], ["/admin/suppliers", "Suppliers"]],
  },
  { label: "Catalogue", items: [["/admin/products", "Products"], ...(BRAND.features.tinting ? ([["/admin/colours", "Tint formulas"]] as Item[]) : [])] },
  { label: "Money & tax", items: [["/admin/reports", "Reports"], ["/admin/payments", "Payments"], ["/admin/etims", "KRA eTIMS"]] },
  { label: "Settings", items: [["/admin/tills", "Tills"], ["/admin/users", "Users"]] },
];
const ALL = ["/admin", ...GROUPS.flatMap((g) => g.items.map(([h]) => h))];

/** Longest matching prefix wins, so /admin/stock/receive doesn't also light up Stock levels. */
const activeHref = (path: string) => ALL.filter((h) => path === h || path.startsWith(h + "/")).sort((a, b) => b.length - a.length)[0];

/** Grouped menu: the group holding the current page starts open; the others open on click. */
export function AdminNav({ onNavigate }: { onNavigate?: () => void }) {
  const active = activeHref(usePathname());
  const current = GROUPS.find((g) => g.items.some(([h]) => h === active))?.label;
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const isOpen = (g: string) => open[g] ?? g === current;

  const link = ([href, label]: Item, nested = false) => (
    <Link
      key={href}
      href={href}
      onClick={onNavigate}
      aria-current={href === active ? "page" : undefined}
      className={`block rounded px-3 py-1.5 transition ${nested ? "pl-6" : "font-medium"} ${href === active ? "bg-brand-50 font-semibold text-brand-600" : "text-[#444] hover:bg-cream hover:text-brand-600"}`}
    >
      {label}
    </Link>
  );

  return (
    <div className="flex flex-col gap-1 text-sm">
      {link(["/admin", "Dashboard"])}
      {GROUPS.map((g) => (
        <div key={g.label}>
          <button
            type="button"
            onClick={() => setOpen((o) => ({ ...o, [g.label]: !isOpen(g.label) }))}
            aria-expanded={isOpen(g.label)}
            className={`flex w-full items-center justify-between rounded px-3 py-1.5 text-left font-medium hover:bg-cream ${g.label === current ? "text-brand-600" : "text-charcoal"}`}
          >
            {g.label}
            <span aria-hidden className={`text-xs text-stone-400 transition-transform ${isOpen(g.label) ? "rotate-90" : ""}`}>
              ▶
            </span>
          </button>
          {isOpen(g.label) && <div className="mt-0.5 flex flex-col gap-0.5">{g.items.map((i) => link(i, true))}</div>}
        </div>
      ))}
    </div>
  );
}
