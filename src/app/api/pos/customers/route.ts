import { apiUser } from "@/server/auth";
import { createCustomer, customerInput, loadPosCustomers } from "@/server/customers";
import { jsonError } from "@/server/http";

/** Customer list for the till (refresh without a full reload). */
export async function GET() {
  const user = await apiUser();
  if (user instanceof Response) return user;
  return Response.json({ customers: await loadPosCustomers() });
}

/**
 * Quick-add from the till. Cashiers can add customers but cannot grant credit;
 * a manager switches credit on in the back office.
 */
export async function POST(req: Request) {
  const user = await apiUser();
  if (user instanceof Response) return user;
  try {
    const input = customerInput.parse(await req.json());
    const { customer, existed } = await createCustomer(input);
    const all = await loadPosCustomers();
    return Response.json({ customer: all.find((c) => c.id === customer.id), existed }, { status: existed ? 200 : 201 });
  } catch (e) {
    return jsonError(e);
  }
}
