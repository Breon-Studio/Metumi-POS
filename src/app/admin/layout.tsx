import Link from "next/link";
import { requireUser } from "@/server/auth";
import { LogoutButton } from "./LogoutButton";
import { AdminNav } from "./AdminNav";
import { Logo } from "@/components/Logo";
import { demoDataLoaded } from "@/server/demo";

export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  const user = await requireUser(["admin", "manager"]);
  const demo = await demoDataLoaded();
  return (
    <div className="flex min-h-screen">
      <nav className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-line bg-white px-3 py-5 md:flex">
        <Link href="/admin" className="mb-6 px-3">
          <Logo className="h-14" />
        </Link>
        <AdminNav variant="side" />
        <Link
          href="/pos"
          className="mx-3 mt-6 rounded border-2 border-brand-600 bg-brand-600 px-3 py-2 text-center text-xs font-semibold uppercase tracking-[0.06em] text-white hover:bg-brand-700"
        >
          Open POS
        </Link>
        <div className="mt-auto border-t border-line px-3 pt-4 text-xs text-stone-500">
          <div className="font-medium text-charcoal">{user.name}</div>
          <div className="capitalize">{user.role}</div>
          <LogoutButton />
        </div>
      </nav>
      <div className="min-w-0 flex-1">
        <div className="sticky top-0 z-20 border-b border-line bg-white md:hidden">
          <div className="flex items-center justify-between px-4 py-3">
            <Link href="/admin"><Logo className="h-9" /></Link>
            <Link href="/pos" className="text-xs font-semibold uppercase tracking-[0.06em] text-brand-600">Open POS</Link>
          </div>
          <AdminNav variant="top" />
        </div>
        {demo && (
          <div className="border-b border-gold/40 bg-gold/15 px-4 py-2 text-center text-xs text-charcoal md:px-10">
            <b className="uppercase tracking-[0.08em]">Demo data</b> · The sales, stock, customers and buying prices here are sample data for
            trying the system. Clear them before go-live (set <code>DEMO_DATA=clear</code> and redeploy).
          </div>
        )}
        <main className="mx-auto max-w-6xl p-4 md:p-10">{children}</main>
      </div>
    </div>
  );
}
