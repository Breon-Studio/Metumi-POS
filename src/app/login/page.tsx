import type { Metadata } from "next";
import { LoginForm } from "./LoginForm";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage(props: PageProps<"/login">) {
  const { next } = await props.searchParams;
  const dest = typeof next === "string" && next.startsWith("/") && !next.startsWith("//") ? next : "/admin";
  return (
    <div className="grid min-h-screen place-items-center bg-brand-700 p-6">
      <div className="w-full max-w-sm rounded-2xl bg-white p-8 shadow-xl">
        <h1 className="text-xl font-semibold">Metumi back office</h1>
        <p className="mb-6 text-sm text-stone-500">Managers and admins sign in here. Cashiers use the PIN screen on the till.</p>
        <LoginForm next={dest} />
      </div>
    </div>
  );
}
