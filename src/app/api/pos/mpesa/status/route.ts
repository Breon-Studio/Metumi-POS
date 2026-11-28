import { apiUser } from "@/server/auth";
import { stkStatus } from "@/server/mpesa";

export async function GET(req: Request) {
  const user = await apiUser();
  if (user instanceof Response) return user;
  const id = new URL(req.url).searchParams.get("checkoutRequestId");
  if (!id) return Response.json({ error: "checkoutRequestId required" }, { status: 400 });
  return Response.json(await stkStatus(id));
}
