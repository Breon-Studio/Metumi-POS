import Link from "next/link";
import { requireUser } from "@/server/auth";
import { LogoutButton } from "./LogoutButton";

const NAV = [
  ["/admin", "Dashboard"],
  ["/admin/stock", "Stock"],
  ["/admin/stock/receive", "Receive stock"],
  ["/admin/sales", "Sales"],
  ["/admin/orders", "Web orders"],
  ["/admin/products", "Products"],
  ["/admin/colours", "Tint formulas"],
  ["/admin/payments", "M-Pesa check"],
  ["/admin/tills", "Tills"],
  ["/admin/users", "Users"],
] as const;

export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  const user = await requireUser(["admin", "manager"]);
  return (
    <div className="flex min-h-screen">
      <nav className="hidden w-56 shrink-0 flex-col bg-brand-700 p-4 text-sm text-brand-100 md:flex">
        <div className="mb-6 text-lg font-semibold text-white">Metumi</div>
        {NAV.map(([href, label]) => (
          <Link key={href} href={href} className="rounded px-2 py-1.5 hover:bg-white/10 hover:text-white">
            {label}
          </Link>
        ))}
        <Link href="/pos" className="mt-4 rounded bg-white/10 px-2 py-1.5 text-white hover:bg-white/20">
          Open POS →
        </Link>
        <div className="mt-auto pt-6 text-xs">
          {user.name} · {user.role}
          <LogoutButton />
        </div>
      </nav>
      <div className="min-w-0 flex-1">
        <div className="flex gap-3 overflow-x-auto bg-brand-700 px-4 py-2 text-sm text-white md:hidden">
          {NAV.map(([href, label]) => (
            <Link key={href} href={href} className="whitespace-nowrap">
              {label}
            </Link>
          ))}
        </div>
        <main className="mx-auto max-w-6xl p-4 md:p-8">{children}</main>
      </div>
    </div>
  );
}
