import type { Metadata } from "next";
import { LoginForm } from "./LoginForm";
import { Logo } from "@/components/Logo";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage(props: PageProps<"/login">) {
  const { next } = await props.searchParams;
  const dest = typeof next === "string" && next.startsWith("/") && !next.startsWith("//") ? next : "/admin";
  return (
    <div className="grid min-h-screen place-items-center bg-cream p-6">
      <div className="w-full max-w-sm rounded-lg border border-line bg-white p-8 shadow-lift">
        <Logo className="mb-6 h-14" />
        <div className="eyebrow mb-2">Staff only</div>
        <h1 className="font-serif text-3xl">Back office</h1>
        <p className="mb-6 mt-1 text-sm text-stone-600">Managers and admins sign in here. Cashiers use the PIN screen on the till.</p>
        <LoginForm next={dest} />
      </div>
    </div>
  );
}
