import "server-only";
import { ZodError } from "zod";
import { SaleError } from "./sales";

export function jsonError(e: unknown) {
  if (e instanceof ZodError) {
    return Response.json({ error: "Invalid request", issues: e.issues.map((i) => `${i.path.join(".")}: ${i.message}`) }, { status: 400 });
  }
  if (e instanceof SaleError) return Response.json({ error: e.message }, { status: 422 });
  console.error(e);
  return Response.json({ error: e instanceof Error ? e.message : "Server error" }, { status: 500 });
}

/** Tiny in-memory limiter (per server instance). Good enough to slow PIN guessing on one box. */
const hits = new Map<string, { n: number; reset: number }>();
export function rateLimited(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  const h = hits.get(key);
  if (!h || h.reset < now) {
    hits.set(key, { n: 1, reset: now + windowMs });
    return false;
  }
  h.n++;
  return h.n > max;
}

export function clientIp(req: Request) {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
}
