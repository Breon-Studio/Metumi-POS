import { asc, eq, isNotNull, and } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { currentTerminal } from "@/server/terminal";

/** Names for the till's PIN screen. Only answered on a registered till. */
export async function GET() {
  const t = await currentTerminal();
  if (!t) return Response.json({ terminal: null, users: [] });
  const users = await db
    .select({ username: s.users.username, name: s.users.name })
    .from(s.users)
    .where(and(eq(s.users.active, true), isNotNull(s.users.pinHash)))
    .orderBy(asc(s.users.name));
  return Response.json({ terminal: { code: t.code, name: t.name }, users });
}
