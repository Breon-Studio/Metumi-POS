import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";

/** True while the sample data from scripts/demo-data.ts is loaded. */
export async function demoDataLoaded(): Promise<boolean> {
  const r = await db.execute(sql`select 1 from counters where key = 'demo_data'`);
  return r.rows.length > 0;
}
