import { z } from "zod";
import { eq } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { apiUser } from "@/server/auth";
import { registerDevice } from "@/server/terminal";
import { jsonError } from "@/server/http";

const body = z.object({ terminalId: z.number().int() });

export async function POST(req: Request) {
  const u = await apiUser(["admin", "manager"]);
  if (u instanceof Response) return u;
  try {
    const { terminalId } = body.parse(await req.json());
    const [t] = await db.select().from(s.terminals).where(eq(s.terminals.id, terminalId));
    if (!t) return Response.json({ error: "No such till" }, { status: 404 });
    await registerDevice(t.id);
    return Response.json({ ok: true, terminal: t.code });
  } catch (e) {
    return jsonError(e);
  }
}
