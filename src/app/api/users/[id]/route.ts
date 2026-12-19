import { z } from "zod";
import { guard } from "@/lib/auth";
import { setDeactivated, setRestricted } from "@/lib/users";

const Body = z.union([z.object({ restricted: z.boolean() }), z.object({ deactivated: z.boolean() })]);

// { restricted }: block an employee from Check out (e.g. until compensation is paid), or lift it.
// { deactivated }: the account can't sign in (instead of deleting it), or reactivate it.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const s = await guard("inventory_manager");
  if (s instanceof Response) return s;
  const raw = (await params).id;
  const p = Body.safeParse(await req.json().catch(() => null));
  if (!p.success || !/^\d{1,9}$/.test(raw)) return Response.json({ error: "restricted or deactivated (true/false) required" }, { status: 400 });
  const id = Number(raw);
  const done = "restricted" in p.data ? await setRestricted(id, p.data.restricted) : await setDeactivated(s, id, p.data.deactivated);
  if (!done) return Response.json({ error: "No account you can change with that id" }, { status: 404 });
  return Response.json(p.data);
}
