import { eq, sql } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { apiUser } from "@/server/auth";
import { currentTerminal } from "@/server/terminal";
import { loadCatalogue, loadColours, loadRules } from "@/server/catalogue";
import { mpesaMode } from "@/server/mpesa";
import { loadPosCustomers } from "@/server/customers";
import { demoDataLoaded } from "@/server/demo";
import { receiptBusiness } from "@/server/etims/config";
import { currentDeals } from "@/server/pricing";
import { popularForTill } from "@/server/reports";
import { currentLicence } from "@/server/licence";

/** Everything the till needs to sell offline. Cached on the device. */
export async function GET() {
  const user = await apiUser();
  if (user instanceof Response) return user;
  const terminal = await currentTerminal();
  if (!terminal) return Response.json({ error: "This device is not registered as a till" }, { status: 403 });

  const [location] = await db.select().from(s.locations).where(eq(s.locations.id, terminal.locationId));
  const [products, colours, rules, last, customers, demo, deals, popular] = await Promise.all([
    loadCatalogue(terminal.locationId),
    loadColours(),
    loadRules(),
    db.execute(sql`
      select coalesce(max((regexp_match(number, '^[A-Z0-9]+-(\\d+)'))[1]::int), 0) as n
      from sales where terminal_id = ${terminal.id}
    `),
    loadPosCustomers(),
    demoDataLoaded(),
    currentDeals(),
    popularForTill(),
  ]);

  return Response.json({
    generatedAt: new Date().toISOString(),
    user,
    terminal: { id: terminal.id, code: terminal.code, name: terminal.name },
    location: { id: location.id, code: location.code, name: location.name },
    lastNumber: Number((last.rows[0] as { n: number }).n),
    mpesa: mpesaMode(),
    products,
    colours,
    rules,
    customers,
    demo,
    business: receiptBusiness(),
    deals,
    popular,
    licence: currentLicence(),
  });
}
