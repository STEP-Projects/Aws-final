import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { isActive } from "./users.ts";

export type Role = "employee" | "inventory_manager" | "admin";
export type Session = { id: number; name: string; role: Role };

const key = () => {
  const s = process.env.AUTH_SECRET;
  if (!s || s.length < 16) throw new Error("AUTH_SECRET must be set (16+ chars)");
  return new TextEncoder().encode(s);
};

export async function setSession(s: Session) {
  const token = await new SignJWT({ ...s })
    .setProtectedHeader({ alg: "HS256" })
    .setExpirationTime("12h")
    .sign(key());
  (await cookies()).set("session", token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 12,
  });
}

export async function getSession(): Promise<Session | null> {
  const t = (await cookies()).get("session")?.value;
  if (!t) return null;
  try {
    const { payload } = await jwtVerify(t, key());
    return { id: payload.id as number, name: payload.name as string, role: payload.role as Role };
  } catch {
    return null;
  }
}

/** Returns the session, or a Response (401/403) the route must return. admin passes every check. */
export async function guard(...roles: Role[]): Promise<Session | Response> {
  const s = await getSession();
  if (!s) return Response.json({ error: "Not signed in" }, { status: 401 });
  if (!(await isActive(s.id))) return Response.json({ error: "This account is deactivated" }, { status: 401 });
  if (roles.length && s.role !== "admin" && !roles.includes(s.role))
    return Response.json({ error: "Not allowed" }, { status: 403 });
  return s;
}
