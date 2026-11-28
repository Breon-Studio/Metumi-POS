import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { and, eq, gt } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { randomToken, sha256, verifySecret } from "@/lib/auth-crypto";
import { BRAND } from "@brand/brand";

const COOKIE = `${BRAND.storageKey}_session`;
const SESSION_DAYS = 14;

export type Role = (typeof s.roleEnum.enumValues)[number];
export type SessionUser = { id: number; name: string; username: string; role: Role };

export async function createSession(userId: number) {
  const token = randomToken();
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86400_000);
  await db.insert(s.sessions).values({ id: sha256(token), userId, expiresAt });
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });
}

export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await db.delete(s.sessions).where(eq(s.sessions.id, sha256(token)));
  jar.delete(COOKIE);
}

export async function getUser(): Promise<SessionUser | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const [row] = await db
    .select({ id: s.users.id, name: s.users.name, username: s.users.username, role: s.users.role, active: s.users.active })
    .from(s.sessions)
    .innerJoin(s.users, eq(s.users.id, s.sessions.userId))
    .where(and(eq(s.sessions.id, sha256(token)), gt(s.sessions.expiresAt, new Date())));
  if (!row || !row.active) return null;
  return { id: row.id, name: row.name, username: row.username, role: row.role };
}

/** For pages: redirect to login when missing or under-privileged. */
export async function requireUser(roles?: Role[]): Promise<SessionUser> {
  const u = await getUser();
  if (!u) redirect("/login");
  if (roles && !roles.includes(u.role)) redirect("/pos");
  return u;
}

/** For route handlers: returns a user or a 401/403 Response. */
export async function apiUser(roles?: Role[]): Promise<SessionUser | Response> {
  const u = await getUser();
  if (!u) return Response.json({ error: "unauthorised" }, { status: 401 });
  if (roles && !roles.includes(u.role)) return Response.json({ error: "forbidden" }, { status: 403 });
  return u;
}

export async function checkPassword(username: string, password: string) {
  const [u] = await db.select().from(s.users).where(eq(s.users.username, username.trim().toLowerCase()));
  if (!u || !u.active || !verifySecret(password, u.passwordHash)) return null;
  return u;
}

export async function checkPin(username: string, pin: string) {
  const [u] = await db.select().from(s.users).where(eq(s.users.username, username.trim().toLowerCase()));
  if (!u || !u.active || !verifySecret(pin, u.pinHash)) return null;
  return u;
}

export const isManager = (u: SessionUser) => u.role === "admin" || u.role === "manager";
