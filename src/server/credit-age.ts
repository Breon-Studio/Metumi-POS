import "server-only";
import { sql, type SQL } from "drizzle-orm";

/**
 * Oldest credit sale that payments haven't covered yet, applying payments to the oldest
 * charges first. `customerId` is a SQL expression (a column like c.id, or a bound value).
 */
export function oldestUnpaidSql(customerId: SQL): SQL {
  return sql`(
    select min(ch.created_at) from (
      select created_at, sum(amount) over (order by created_at, id) cum
      from customer_ledger where customer_id = ${customerId} and amount > 0
    ) ch
    where ch.cum > coalesce((select -sum(amount) from customer_ledger where customer_id = ${customerId} and amount < 0), 0)
  )`;
}
