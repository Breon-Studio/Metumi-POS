import { z } from "zod";
import { apiUser } from "@/server/auth";
import { stkPush } from "@/server/mpesa";
import { jsonError } from "@/server/http";
import { BRAND } from "@brand/brand";

const body = z.object({ phone: z.string(), amount: z.number().int().positive().max(250000), reference: z.string().min(1) });

export async function POST(req: Request) {
  const user = await apiUser();
  if (user instanceof Response) return user;
  try {
    const b = body.parse(await req.json());
    return Response.json(await stkPush({ ...b, description: BRAND.mpesaDescription }));
  } catch (e) {
    if (e instanceof Error && !(e instanceof z.ZodError)) return Response.json({ error: e.message }, { status: 502 });
    return jsonError(e);
  }
}
