import { cookies } from "next/headers";
import { requireUser } from "@/server/auth";
import { demoDataLoaded } from "@/server/demo";
import { currentLicence } from "@/server/licence";
import { LicenceBanner } from "@/components/LicenceBanner";
import { BRAND } from "@brand/brand";
import { MobileHeader, Sidebar } from "./Sidebar";

const NAV_COOKIE = `${BRAND.storageKey}_nav`;

export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  const user = await requireUser(["admin", "manager"]);
  const demo = await demoDataLoaded();
  const collapsed = (await cookies()).get(NAV_COOKIE)?.value === "collapsed";
  return (
    <div className="flex min-h-screen">
      <Sidebar collapsed={collapsed} cookie={NAV_COOKIE} user={{ name: user.name, role: user.role }} />
      <div className="min-w-0 flex-1">
        <MobileHeader />
        <LicenceBanner licence={currentLicence()} />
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
