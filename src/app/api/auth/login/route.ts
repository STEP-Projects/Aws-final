import bcrypt from "bcryptjs";
import { z } from "zod";
import { pool } from "@/lib/db";
import { setSession, type Role } from "@/lib/auth";
import type { MeResponse } from "@/app/api/me/route";

const Body = z.object({ email: z.string().email(), password: z.string().min(1) });

export async function POST(req: Request) {
  const p = Body.safeParse(await req.json().catch(() => null));
  if (!p.success) return Response.json({ error: "Email and password required" }, { status: 400 });
  const { rows } = await pool.query("SELECT * FROM users WHERE email = lower($1)", [p.data.email]);
  const u = rows[0];
  if (!u || !(await bcrypt.compare(p.data.password, u.password_hash)))
    return Response.json({ error: "Wrong email or password" }, { status: 401 });
  await setSession({ id: u.id, name: u.name, role: u.role as Role });
  return Response.json({ id: u.id, name: u.name, role: u.role as Role } satisfies MeResponse);
}
