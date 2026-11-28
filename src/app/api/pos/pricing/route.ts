import { apiUser } from "@/server/auth";
import { allTiers, currentDeals } from "@/server/pricing";

/** Light refresh of deals and bulk prices, polled by the till so a new deal reaches it within a minute. */
export async function GET() {
  const user = await apiUser();
  if (user instanceof Response) return user;
  const [deals, tiers] = await Promise.all([currentDeals(), allTiers()]);
  return Response.json({ at: new Date().toISOString(), deals, tiers: Object.fromEntries(tiers) }, { headers: { "Cache-Control": "no-store" } });
}
