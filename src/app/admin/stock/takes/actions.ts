"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { getUser, isManager } from "@/server/auth";
import { postTake, startTake } from "@/server/stock-take";

async function manager() {
  const u = await getUser();
  if (!u || !isManager(u)) throw new Error("Managers only");
  return u;
}

export async function startTakeAction(formData: FormData) {
  const u = await manager();
  const f = z
    .object({ name: z.string().trim().min(3).max(80), locationId: z.coerce.number().int(), blind: z.boolean(), categoryIds: z.array(z.coerce.number().int()) })
    .parse({ name: formData.get("name"), locationId: formData.get("locationId"), blind: formData.get("blind") === "on", categoryIds: formData.getAll("categoryIds") });
  const id = await startTake({ ...f, userId: u.id });
  redirect(`/admin/stock/takes/${id}`);
}

export async function postTakeAction(formData: FormData) {
  const u = await manager();
  const id = Number(formData.get("id"));
  await postTake(id, u.id);
  revalidatePath(`/admin/stock/takes/${id}`);
  revalidatePath("/admin/stock");
  redirect(`/admin/stock/takes/${id}?posted=1`);
}

export async function cancelTakeAction(formData: FormData) {
  await manager();
  const id = Number(formData.get("id"));
  await db.update(s.stockTakes).set({ status: "cancelled" }).where(eq(s.stockTakes.id, id));
  redirect("/admin/stock/takes");
}
