"use server";

import { getUser } from "@/server/auth";
import { recordCount } from "@/server/stock-take";

/** Save one count from the counting screen (any signed-in staff member can count). */
export async function saveCount(takeId: number, lineId: number, qty: number | null): Promise<{ ok: true } | { ok: false; error: string }> {
  const u = await getUser();
  if (!u) return { ok: false, error: "Signed out: sign in again" };
  try {
    await recordCount(takeId, lineId, qty, u.id);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Could not save" };
  }
}
