import { z } from "zod";
import { checkPin, createSession } from "@/server/auth";
import { currentTerminal } from "@/server/terminal";
import { jsonError, rateLimited } from "@/server/http";

const body = z.object({ username: z.string().min(1), pin: z.string().regex(/^\d{4,6}$/) });

/** PIN login only works on a browser registered as a till. */
export async function POST(req: Request) {
  try {
    const terminal = await currentTerminal();
    if (!terminal) return Response.json({ error: "This device is not registered as a till" }, { status: 403 });
    const { username, pin } = body.parse(await req.json());
    if (rateLimited(`pin:${terminal.id}:${username}`, 5, 5 * 60_000)) {
      return Response.json({ error: "Too many wrong PINs. Wait 5 minutes." }, { status: 429 });
    }
    const u = await checkPin(username, pin);
    if (!u) return Response.json({ error: "Wrong PIN" }, { status: 401 });
    await createSession(u.id);
    return Response.json({ ok: true, name: u.name, role: u.role });
  } catch (e) {
    return jsonError(e);
  }
}
