import Link from "next/link";

export function PageHeader({ title, sub, actions, eyebrow }: { title: string; sub?: React.ReactNode; actions?: React.ReactNode; eyebrow?: string }) {
  return (
    <div className="mb-8 flex flex-wrap items-end gap-3">
      <div>
        {eyebrow && <div className="eyebrow mb-2">{eyebrow}</div>}
        <h1 className="font-serif text-3xl leading-tight md:text-4xl">{title}</h1>
        {sub && <p className="mt-1 text-sm text-stone-600">{sub}</p>}
      </div>
      <div className="ml-auto flex gap-2">{actions}</div>
    </div>
  );
}

export function Card({ title, children, className = "" }: { title?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`rounded-lg border border-line bg-white shadow-card ${className}`}>
      {title && <h2 className="border-b border-line px-5 py-3.5 font-serif text-lg">{title}</h2>}
      <div className="p-5">{children}</div>
    </section>
  );
}

export function Stat({ label, value, sub }: { label: string; value: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-line bg-white p-5 shadow-card">
      <div className="text-[0.68rem] font-bold uppercase tracking-[0.15em] text-stone-500">{label}</div>
      <div className="mt-2 font-serif text-3xl">{value}</div>
      {sub && <div className="text-xs text-stone-500">{sub}</div>}
    </div>
  );
}

const btnBase = "inline-flex items-center justify-center gap-2 rounded border-2 px-4 py-2 text-xs font-semibold uppercase tracking-[0.06em] transition disabled:opacity-40";
export const btn = `${btnBase} border-brand-600 bg-brand-600 text-white hover:border-brand-700 hover:bg-brand-700 hover:shadow-lift`;
export const btnGhost = `${btnBase} border-charcoal bg-transparent text-charcoal hover:bg-charcoal hover:text-white`;
export const input = "rounded border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-brand-600";
export const th = "px-3 py-2.5 text-left text-[0.68rem] font-bold uppercase tracking-[0.12em] text-stone-500";
export const td = "px-3 py-2 text-sm";

export function LinkBtn({ href, children, ghost }: { href: string; children: React.ReactNode; ghost?: boolean }) {
  return (
    <Link href={href} className={ghost ? btnGhost : btn}>
      {children}
    </Link>
  );
}

export function StatusPill({ status }: { status: string }) {
  const c: Record<string, string> = {
    completed: "bg-emerald-100 text-emerald-800",
    confirmed: "bg-sky-100 text-sky-800",
    fulfilled: "bg-emerald-100 text-emerald-800",
    open: "bg-amber-100 text-amber-800",
    pending: "bg-amber-100 text-amber-800",
    pending_payment: "bg-amber-100 text-amber-800",
    voided: "bg-stone-200 text-stone-600",
    cancelled: "bg-stone-200 text-stone-600",
    failed: "bg-red-100 text-red-700",
  };
  return <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${c[status] ?? "bg-stone-100"}`}>{status.replace("_", " ")}</span>;
}
