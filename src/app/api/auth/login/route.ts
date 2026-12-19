import bcrypt from "bcryptjs";
import { z } from "zod";
import { pool } from "@/lib/db";
import { setSession, type Role } from "@/lib/auth";
import { allowAttempt, clearAttempts, clientIp, WINDOW_MINUTES } from "@/lib/login-limit";
import type { MeResponse } from "@/app/api/me/route";

// Hash of a random throwaway password, same cost as real ones: an unknown email takes as long as a wrong
// password, so response time doesn't reveal which accounts exist.
const NO_USER_HASH = "$2b$10$5JRVtSCsUu6wBw/Ev130huvTEuEgMfmepieo3sWh2gtHgMGzu4evu";

const Body = z.object({ email: z.string().email(), password: z.string().min(1) });

export async function POST(req: Request) {
  const p = Body.safeParse(await req.json().catch(() => null));
  if (!p.success) return Response.json({ error: "Email and password required" }, { status: 400 });
  const email = p.data.email.toLowerCase();
  if (!(await allowAttempt(email, clientIp(req))))
    return Response.json(
      { error: `Too many sign-in attempts. Try again in ${WINDOW_MINUTES} minutes.` },
      { status: 429, headers: { "Retry-After": String(WINDOW_MINUTES * 60) } },
    );
  const { rows } = await pool.query("SELECT id, name, role, restricted, deactivated, password_hash FROM users WHERE email = $1", [email]);
  const u = rows[0];
  const ok = await bcrypt.compare(p.data.password, u?.password_hash ?? NO_USER_HASH);
  if (!u || !ok)
    return Response.json({ error: "Wrong email or password" }, { status: 401 });
  // only said after a correct password, so it doesn't reveal which accounts exist
  if (u.deactivated) return Response.json({ error: "This account is deactivated. Ask a manager." }, { status: 403 });
  await clearAttempts(email);
  await setSession({ id: u.id, name: u.name, role: u.role as Role });
  return Response.json({ id: u.id, name: u.name, role: u.role as Role, restricted: u.restricted } satisfies MeResponse);
}
