"use server";

import { revalidatePath } from "next/cache";
import { getUser, isManager } from "@/server/auth";
import { retryPending } from "@/server/etims";

export async function retryAllEtims() {
  const u = await getUser();
  if (!u || !isManager(u)) throw new Error("Managers only");
  await retryPending(100);
  revalidatePath("/admin/etims");
}
