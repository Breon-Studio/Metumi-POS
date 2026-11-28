import { eq } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { Card, PageHeader, btn, input, td, th } from "@/components/ui";
import { currentTerminal } from "@/server/terminal";
import { RegisterButton } from "./RegisterButton";
import { addTerminal } from "./actions";

export const metadata = { title: "Tills" };

export default async function TillsPage() {
  const [tills, locations, here] = await Promise.all([
    db.select({ t: s.terminals, loc: s.locations.name }).from(s.terminals).innerJoin(s.locations, eq(s.locations.id, s.terminals.locationId)),
    db.select().from(s.locations),
    currentTerminal(),
  ]);
  return (
    <>
      <PageHeader eyebrow="Settings" title="Tills" sub="Each till numbers its own receipts and can keep selling offline. Cashier PINs only work on registered tills." />
      <Card>
        <table className="w-full">
          <thead><tr><th className={th}>Till</th><th className={th}>Location</th><th className={th}>Device</th><th className={th}>Last sale synced</th><th /></tr></thead>
          <tbody className="divide-y">
            {tills.map(({ t, loc }) => (
              <tr key={t.id}>
                <td className={td}><span className="font-mono">{t.code}</span> · {t.name}</td>
                <td className={td}>{loc}</td>
                <td className={td}>{t.deviceKeyHash ? "registered" : "no device yet"}</td>
                <td className={td}>{t.lastSeenAt?.toLocaleString("en-KE", { timeZone: "Africa/Nairobi" }) ?? "—"}</td>
                <td className={`${td} text-right`}><RegisterButton terminalId={t.id} current={here?.id === t.id} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <Card title="Add a till" className="mt-4">
        <form action={addTerminal} className="flex flex-wrap gap-2">
          <input name="code" required placeholder="Code, e.g. T2" pattern="[A-Z0-9]{1,6}" className={`${input} w-32`} />
          <input name="name" required placeholder="Name, e.g. Tint counter" className={input} />
          <select name="locationId" className={input}>{locations.map((l) => <option key={l.id} value={l.id}>{l.name}{l.active ? "" : " (inactive)"}</option>)}</select>
          <button className={btn}>Add till</button>
        </form>
      </Card>
    </>
  );
}
