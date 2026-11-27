"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { db, schema as s } from "@/db";
import { getUser } from "@/server/auth";

export async function addTerminal(formData: FormData) {
  const u = await getUser();
  if (u?.role !== "admin") throw new Error("Admins only");
  const f = z.object({ code: z.string().trim().regex(/^[A-Z0-9]{1,6}$/), name: z.string().trim().min(2), locationId: z.coerce.number().int() }).parse(Object.fromEntries(formData));
  await db.insert(s.terminals).values(f);
  revalidatePath("/admin/tills");
}
