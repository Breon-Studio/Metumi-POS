import "server-only";
import { cookies } from "next/headers";
import { eq } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { randomToken, sha256 } from "@/lib/auth-crypto";
import { BRAND } from "@brand/brand";

const COOKIE = `${BRAND.storageKey}_till`;

/** The till this browser is registered as, if any. */
export async function currentTerminal() {
  const key = (await cookies()).get(COOKIE)?.value;
  if (!key) return null;
  const [t] = await db.select().from(s.terminals).where(eq(s.terminals.deviceKeyHash, sha256(key)));
  return t && t.active ? t : null;
}

/** Register this browser as a till (admin action). Replaces any previous device for that till. */
export async function registerDevice(terminalId: number) {
  const key = randomToken();
  await db.update(s.terminals).set({ deviceKeyHash: sha256(key) }).where(eq(s.terminals.id, terminalId));
  (await cookies()).set(COOKIE, key, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 365 * 5,
  });
}
