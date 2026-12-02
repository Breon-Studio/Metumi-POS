import { sql, type SQL } from "drizzle-orm";

/** True when every word of `q` appears somewhere in `text` (any order, any case): "silk 20l deep" finds "Acme Silk Emulsion · 20L · Deep". */
export const allWords = (text: SQL, q: string) =>
  sql`not exists (select 1 from unnest(string_to_array(${q}, ' ')) w where w <> '' and (${text}) not ilike '%' || w || '%')`;
