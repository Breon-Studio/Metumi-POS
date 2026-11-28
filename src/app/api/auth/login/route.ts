import { z } from "zod";
import { checkPassword, createSession } from "@/server/auth";
import { clientIp, jsonError, rateLimited } from "@/server/http";

const body = z.object({ username: z.string().min(1), password: z.string().min(1) });

export async function POST(req: Request) {
  try {
    const { username, password } = body.parse(await req.json());
    if (rateLimited(`login:${clientIp(req)}`, 10, 15 * 60_000)) {
      return Response.json({ error: "Too many attempts. Wait 15 minutes." }, { status: 429 });
    }
    const u = await checkPassword(username, password);
    if (!u) return Response.json({ error: "Wrong username or password" }, { status: 401 });
    await createSession(u.id);
    return Response.json({ ok: true, role: u.role });
  } catch (e) {
    return jsonError(e);
  }
}
