import { z } from "zod";
import { guard } from "@/lib/auth";
import { createUser, listPeople, type Person } from "@/lib/users";

export type PeopleResponse = Person[];

// Admins see everyone, managers see employees.
export async function GET() {
  const s = await guard("inventory_manager");
  if (s instanceof Response) return s;
  return Response.json((await listPeople(s)) satisfies PeopleResponse);
}

const Body = z.object({
  name: z.string().trim().min(1).max(80),
  email: z.string().trim().email().max(120),
  role: z.enum(["employee", "inventory_manager"]),
  password: z.string().min(8).max(72), // bcrypt ignores anything past 72 bytes
});

// A manager creates employee accounts; an admin creates manager and employee accounts.
export async function POST(req: Request) {
  const s = await guard("inventory_manager");
  if (s instanceof Response) return s;
  const p = Body.safeParse(await req.json().catch(() => null));
  if (!p.success) return Response.json({ error: "Name, a valid email, a role and a password of 8 to 72 characters required" }, { status: 400 });
  const r = await createUser(s, p.data);
  if (r.ok) return Response.json({ id: r.id }, { status: 201 });
  return r.reason === "exists"
    ? Response.json({ error: "An account with that email already exists" }, { status: 409 })
    : Response.json({ error: "You can't create that kind of account" }, { status: 403 });
}
