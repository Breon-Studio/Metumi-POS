import { timingSafeEqual } from "node:crypto";
import { recordStkCallback } from "@/server/mpesa";

function secretOk(given: string) {
  const want = process.env.MPESA_CALLBACK_SECRET ?? "";
  if (!want || want === "change-me") return false;
  const a = Buffer.from(given);
  const b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Daraja STK push result. Always answers 200 so Safaricom doesn't retry forever. */
export async function POST(req: Request, ctx: RouteContext<"/api/mpesa/callback/[secret]">) {
  const { secret } = await ctx.params;
  if (!secretOk(secret)) return new Response("not found", { status: 404 });
  try {
    await recordStkCallback(await req.json());
  } catch (e) {
    console.error("STK callback rejected", e);
  }
  return Response.json({ ResultCode: 0, ResultDesc: "Accepted" });
}
