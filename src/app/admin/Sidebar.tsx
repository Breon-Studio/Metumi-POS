"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Logo } from "@/components/Logo";
import { AdminNav } from "./AdminNav";
import { LogoutButton } from "./LogoutButton";

/** Search box: "/" anywhere on the page jumps into it, like most admin tools. */
function SearchBox({ onSearch }: { onSearch?: () => void }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.key === "/" && !["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName) && !t.isContentEditable && ref.current?.offsetParent) {
        e.preventDefault();
        ref.current.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <form action="/admin/search" onSubmit={onSearch} role="search">
      <input
        ref={ref}
        name="q"
        type="search"
        aria-label="Search everything"
        placeholder="Search…  /"
        className="w-full rounded border border-stone-300 bg-cream/60 px-3 py-1.5 text-sm outline-none placeholder:text-stone-400 focus:border-brand-600 focus:bg-white"
      />
    </form>
  );
}

const posBtn = "block rounded border-2 border-brand-600 bg-brand-600 py-2 text-center text-xs font-semibold uppercase tracking-[0.06em] text-white hover:bg-brand-700";

/** Desktop sidebar. Collapses to a thin rail; the choice is kept in a cookie so the server renders it the same way. */
export function Sidebar({ collapsed: initial, cookie, user }: { collapsed: boolean; cookie: string; user: { name: string; role: string } }) {
  const [collapsed, setCollapsed] = useState(initial);
  const toggle = () => {
    document.cookie = `${cookie}=${collapsed ? "open" : "collapsed"}; path=/admin; max-age=31536000; samesite=lax`;
    setCollapsed(!collapsed);
  };

  if (collapsed)
    return (
      <nav className="sticky top-0 hidden h-screen w-14 shrink-0 flex-col items-center gap-3 border-r border-line bg-white py-5 md:flex">
        <button onClick={toggle} title="Show menu" aria-label="Show menu" className="rounded px-2 py-1 text-lg text-stone-500 hover:bg-cream hover:text-brand-600">
          »
        </button>
        <Link href="/pos" title="Open POS" className="rounded bg-brand-600 px-1.5 py-1 text-[0.6rem] font-bold uppercase text-white hover:bg-brand-700">
          POS
        </Link>
        <Link href="/admin/search" title="Search everything" aria-label="Search everything" className="rounded px-2 py-1 text-lg text-stone-500 hover:bg-cream hover:text-brand-600">
          ⌕
        </Link>
      </nav>
    );

  return (
    <nav className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-line bg-white md:flex">
      <div className="flex items-center justify-between px-5 pb-3 pt-5">
        <Link href="/admin">
          <Logo className="h-12" />
        </Link>
        <button onClick={toggle} title="Hide menu" aria-label="Hide menu" className="rounded px-2 py-1 text-lg text-stone-400 hover:bg-cream hover:text-brand-600">
          «
        </button>
      </div>
      <div className="px-5 pb-3">
        <Link href="/pos" className={posBtn}>
          Open POS
        </Link>
        <div className="mt-3">
          <SearchBox />
        </div>
      </div>
      {/* the menu scrolls on its own, so nothing below it can be pushed off screen */}
      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        <AdminNav />
      </div>
      <div className="border-t border-line px-6 py-4 text-xs text-stone-500">
        <div className="font-medium text-charcoal">{user.name}</div>
        <div className="capitalize">{user.role}</div>
        <LogoutButton />
      </div>
    </nav>
  );
}

/** Phone and tablet header: logo, Open POS, and a Menu button that opens the same grouped menu. */
export function MobileHeader() {
  const [open, setOpen] = useState(false);
  return (
    <div className="sticky top-0 z-20 border-b border-line bg-white md:hidden">
      <div className="flex items-center gap-3 px-4 py-3">
        <Link href="/admin">
          <Logo className="h-9" />
        </Link>
        <Link href="/pos" className="ml-auto rounded bg-brand-600 px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.06em] text-white">
          Open POS
        </Link>
        <button onClick={() => setOpen(!open)} aria-expanded={open} className="rounded border border-line px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.06em]">
          {open ? "Close" : "Menu"}
        </button>
      </div>
      {open && (
        <div className="max-h-[70vh] overflow-y-auto border-t border-line px-3 py-3">
          <div className="px-3 pb-3">
            <SearchBox onSearch={() => setOpen(false)} />
          </div>
          <AdminNav onNavigate={() => setOpen(false)} />
          <div className="px-3 pt-3 text-xs">
            <LogoutButton />
          </div>
        </div>
      )}
    </div>
  );
}
