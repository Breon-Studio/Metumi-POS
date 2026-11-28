import { timingSafeEqual } from "node:crypto";
import { recordC2B } from "@/server/mpesa";

function secretOk(given: string) {
  const want = process.env.MPESA_CALLBACK_SECRET ?? "";
  if (!want || want === "change-me") return false;
  const a = Buffer.from(given);
  const b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * C2B URLs to register with Daraja for the till:
 *   validation:   /api/mpesa/c2b/<secret>/validation
 *   confirmation: /api/mpesa/c2b/<secret>/confirmation
 */
export async function POST(req: Request, ctx: RouteContext<"/api/mpesa/c2b/[secret]/[kind]">) {
  const { secret, kind } = await ctx.params;
  if (!secretOk(secret)) return new Response("not found", { status: 404 });
  if (kind === "confirmation") {
    try {
      await recordC2B(await req.json());
    } catch (e) {
      console.error("C2B confirmation rejected", e);
    }
  }
  return Response.json({ ResultCode: 0, ResultDesc: "Accepted" });
}
