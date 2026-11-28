"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BRAND } from "@brand/brand";

const NAV = [
  ["/admin", "Dashboard"],
  ["/admin/stock", "Stock"],
  ["/admin/stock/receive", "Receive stock"],
  ["/admin/stock/takes", "Stock takes"],
  ["/admin/stock/expiry", "Shelf life"],
  ["/admin/suppliers", "Suppliers"],
  ["/admin/sales", "Sales"],
  ["/admin/orders", "Web orders"],
  ["/admin/reports", "Reports"],
  ["/admin/customers", "Customers"],
  ["/admin/credit", "Credit tracker"],
  ["/admin/products", "Products"],
  ["/admin/deals", "Deals"],
  ...(BRAND.features.tinting ? ([["/admin/colours", "Tint formulas"]] as const) : []),
  ["/admin/payments", "M-Pesa check"],
  ["/admin/etims", "KRA eTIMS"],
  ["/admin/tills", "Tills"],
  ["/admin/users", "Users"],
] as const;

/** Longest matching prefix wins, so /admin/stock/receive doesn't also light up Stock. */
function activeHref(path: string) {
  return NAV.map(([h]) => h)
    .filter((h) => path === h || path.startsWith(h + "/"))
    .sort((a, b) => b.length - a.length)[0];
}

export function AdminNav({ variant }: { variant: "side" | "top" }) {
  const active = activeHref(usePathname());
  if (variant === "top") {
    return (
      <div className="flex gap-5 overflow-x-auto px-4 pb-3 pt-1 text-sm">
        {NAV.map(([href, label]) => (
          <Link key={href} href={href} aria-current={href === active ? "page" : undefined} className="navlink whitespace-nowrap">
            {label}
          </Link>
        ))}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-0.5 text-sm">
      {NAV.map(([href, label]) => {
        const on = href === active;
        return (
          <Link
            key={href}
            href={href}
            aria-current={on ? "page" : undefined}
            className={`border-l-2 px-3 py-2 font-medium transition ${on ? "border-brand-600 bg-brand-50 text-brand-600" : "border-transparent text-[#444] hover:text-brand-600"}`}
          >
            {label}
          </Link>
        );
      })}
    </div>
  );
}
