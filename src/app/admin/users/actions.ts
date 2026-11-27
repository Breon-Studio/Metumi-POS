"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { getUser } from "@/server/auth";
import { hashSecret } from "@/lib/auth-crypto";

async function admin() {
  const u = await getUser();
  if (u?.role !== "admin") throw new Error("Admins only");
  return u;
}

const pin = z.preprocess((v) => (v === "" ? undefined : v), z.string().regex(/^\d{4,6}$/, "PIN must be 4–6 digits").optional());
const password = z.preprocess((v) => (v === "" ? undefined : v), z.string().min(10, "Password must be at least 10 characters").optional());

export async function addUser(formData: FormData) {
  await admin();
  const f = z
    .object({ name: z.string().trim().min(2), username: z.string().trim().toLowerCase().regex(/^[a-z0-9._-]{3,30}$/), role: z.enum(["admin", "manager", "cashier"]), pin, password })
    .parse(Object.fromEntries(formData));
  if (f.role !== "cashier" && !f.password) throw new Error("Managers and admins need a password");
  await db.insert(s.users).values({ name: f.name, username: f.username, role: f.role, pinHash: f.pin ? hashSecret(f.pin) : null, passwordHash: f.password ? hashSecret(f.password) : null });
  revalidatePath("/admin/users");
}

export async function updateUser(formData: FormData) {
  const me = await admin();
  const f = z
    .object({ id: z.coerce.number().int(), role: z.enum(["admin", "manager", "cashier"]), active: z.preprocess((v) => v === "on", z.boolean()), pin, password })
    .parse(Object.fromEntries(formData));
  if (f.id === me.id && (!f.active || f.role !== "admin")) throw new Error("You can't demote or disable yourself");
  await db
    .update(s.users)
    .set({ role: f.role, active: f.active, ...(f.pin ? { pinHash: hashSecret(f.pin) } : {}), ...(f.password ? { passwordHash: hashSecret(f.password) } : {}) })
    .where(eq(s.users.id, f.id));
  if (!f.active) await db.delete(s.sessions).where(eq(s.sessions.userId, f.id));
  revalidatePath("/admin/users");
}
