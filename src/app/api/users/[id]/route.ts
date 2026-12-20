import { z } from "zod";
import { guard } from "@/lib/auth";
import { deleteUser, setDeactivated, setEmail, setPassword, setRestricted } from "@/lib/users";

const Body = z.union([
  z.object({ restricted: z.boolean() }),
  z.object({ deactivated: z.boolean() }),
  z.object({ email: z.string().trim().email().max(120) }),
  z.object({ password: z.string().min(8).max(72) }), // bcrypt ignores anything past 72 bytes
  z.object({ deleted: z.literal(true) }),
]);
const notFound = () => Response.json({ error: "No account you can change with that id" }, { status: 404 });

// { restricted }: block an employee from Check out (e.g. until compensation is paid), or lift it.
// { deactivated }: the account can't sign in, or reactivate it.
// { password } (reset): an admin for managers and employees, a manager for employees.
// Admin only, managers' and employees' accounts: { email }, { deleted: true } (data kept).
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const s = await guard("inventory_manager");
  if (s instanceof Response) return s;
  const raw = (await params).id;
  const p = Body.safeParse(await req.json().catch(() => null));
  if (!p.success || !/^\d{1,9}$/.test(raw))
    return Response.json({ error: "One of: restricted, deactivated, a valid email, a password of 8 to 72 characters, deleted" }, { status: 400 });
  const id = Number(raw);
  const b = p.data;
  if ("email" in b) {
    const r = await setEmail(s, id, b.email);
    if (r === "exists") return Response.json({ error: "An account with that email already exists" }, { status: 409 });
    return r === "ok" ? Response.json({ email: b.email.toLowerCase() }) : notFound();
  }
  if ("password" in b) return (await setPassword(s, id, b.password)) ? Response.json({ password: "changed" }) : notFound();
  if ("deleted" in b) {
    const r = await deleteUser(s, id);
    if (r === "open_trip") return Response.json({ error: "They still have an open Trip: Return or write off their Items first" }, { status: 409 });
    return r === "ok" ? Response.json({ deleted: true }) : notFound();
  }
  const done = "restricted" in b ? await setRestricted(id, b.restricted) : await setDeactivated(s, id, b.deactivated);
  return done ? Response.json(b) : notFound();
}
