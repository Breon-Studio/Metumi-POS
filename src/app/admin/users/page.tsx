import { asc } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { Card, PageHeader, btn, input, td, th } from "@/components/ui";
import { requireUser } from "@/server/auth";
import { addUser, updateUser } from "./actions";

export const metadata = { title: "Users" };

export default async function UsersPage() {
  const me = await requireUser(["admin", "manager"]);
  const users = await db.select().from(s.users).orderBy(asc(s.users.name));
  const isAdmin = me.role === "admin";
  return (
    <>
      <PageHeader eyebrow="Settings" title="Users" sub="Cashiers sign in on the till with a PIN. Managers and admins use a password for the back office." />
      <Card>
        <table className="w-full">
          <thead><tr><th className={th}>Name</th><th className={th}>Username</th><th className={th} colSpan={2}>Role · access</th></tr></thead>
          <tbody className="divide-y">
            {users.map((u) => (
              <tr key={u.id} className={u.active ? "" : "opacity-50"}>
                <td className={td}>{u.name}</td>
                <td className={`${td} font-mono`}>{u.username}</td>
                <td className={td} colSpan={2}>
                  {isAdmin ? (
                    <form action={updateUser} className="flex flex-wrap items-center gap-2">
                      <input type="hidden" name="id" value={u.id} />
                      <select name="role" defaultValue={u.role} className={`${input} py-1`}><option value="cashier">cashier</option><option value="manager">manager</option><option value="admin">admin</option></select>
                      <input name="pin" placeholder={u.pinHash ? "new PIN" : "set PIN"} inputMode="numeric" className={`${input} w-24 py-1`} />
                      <input name="password" type="password" placeholder={u.passwordHash ? "new password" : "set password"} className={`${input} w-36 py-1`} />
                      <label className="text-sm"><input type="checkbox" name="active" defaultChecked={u.active} /> active</label>
                      <button className="text-sm underline">save</button>
                    </form>
                  ) : (
                    u.role
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      {isAdmin && (
        <Card title="Add user" className="mt-4">
          <form action={addUser} className="flex flex-wrap gap-2">
            <input name="name" required placeholder="Full name" className={input} />
            <input name="username" required placeholder="username" className={`${input} w-36`} />
            <select name="role" className={input}><option value="cashier">cashier</option><option value="manager">manager</option><option value="admin">admin</option></select>
            <input name="pin" placeholder="PIN (4–6 digits)" inputMode="numeric" className={`${input} w-36`} />
            <input name="password" type="password" placeholder="Password (managers)" className={input} />
            <button className={btn}>Add</button>
          </form>
        </Card>
      )}
    </>
  );
}
