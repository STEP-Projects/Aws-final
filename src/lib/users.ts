// Accounts and restrictions (see GLOSSARY.md): who may create whom, who sees whom.
import bcrypt from "bcryptjs";
import type { Role } from "./auth.ts";
import { pool, tx } from "./db.ts";

export type Person = {
  id: number; name: string; email: string; role: Role; restricted: boolean; deactivated: boolean;
  // the open Trip, if any
  destination: string | null; due_at: string | null; overdue: boolean | null;
  out: number; missing: number;
};

/** Roles each role may create accounts for: an admin creates managers and employees, a manager creates employees. */
export const CAN_CREATE: Record<Role, Role[]> = { admin: ["inventory_manager", "employee"], inventory_manager: ["employee"], employee: [] };

/** Admins see everyone; managers see employees. With their open Trip, Items still out and Missing ones. */
export async function listPeople(viewer: { role: Role }): Promise<Person[]> {
  const { rows } = await pool.query<Person>(
    `SELECT u.id, u.name, u.email, u.role, u.restricted, u.deactivated, t.destination, t.due_at, (t.due_at < now()) AS overdue,
       (SELECT count(*) FROM trip_items ti JOIN trips o ON o.id = ti.trip_id WHERE o.user_id = u.id AND ti.returned_at IS NULL)::int AS out,
       (SELECT count(*) FROM trip_items ti JOIN trips o ON o.id = ti.trip_id JOIN items i ON i.id = ti.item_id
         WHERE o.user_id = u.id AND ti.returned_at IS NULL AND i.status = 'missing')::int AS missing
     FROM users u
     LEFT JOIN LATERAL (SELECT destination, due_at FROM trips WHERE user_id = u.id AND closed_at IS NULL ORDER BY out_at LIMIT 1) t ON true
     WHERE u.deleted_at IS NULL AND ($1::boolean OR u.role = 'employee')
     ORDER BY u.deactivated, u.role, u.name`,
    [viewer.role === "admin"],
  );
  return rows;
}

export type CreateUserResult = { ok: true; id: number } | { ok: false; reason: "not_allowed" | "exists" };

export async function createUser(viewer: { role: Role }, input: { name: string; email: string; role: Role; password: string }): Promise<CreateUserResult> {
  if (!CAN_CREATE[viewer.role].includes(input.role)) return { ok: false, reason: "not_allowed" };
  const { rows } = await pool.query(
    "INSERT INTO users (name, email, password_hash, role) VALUES ($1, lower($2), $3, $4) ON CONFLICT (email) DO NOTHING RETURNING id",
    [input.name, input.email, await bcrypt.hash(input.password, 10), input.role],
  );
  return rows[0] ? { ok: true, id: rows[0].id } : { ok: false, reason: "exists" };
}

/** Restrict an employee from Check out, or lift it. Only employees can be restricted; false if there is no such employee. */
export async function setRestricted(userId: number, restricted: boolean): Promise<boolean> {
  const { rowCount } = await pool.query("UPDATE users SET restricted = $2 WHERE id = $1 AND role = 'employee' AND deleted_at IS NULL", [userId, restricted]);
  return rowCount === 1;
}

/** Deactivate an account (it can't sign in; nothing is deleted) or reactivate it. Same rule as creating: an admin
 * manages managers and employees, a manager manages employees; never yourself. False if not allowed or not found. */
export async function setDeactivated(viewer: { id: number; role: Role }, userId: number, deactivated: boolean): Promise<boolean> {
  if (userId === viewer.id) return false;
  const { rowCount } = await pool.query("UPDATE users SET deactivated = $2 WHERE id = $1 AND role = ANY($3) AND deleted_at IS NULL", [userId, deactivated, CAN_CREATE[viewer.role]]);
  return rowCount === 1;
}

/** Only an admin changes emails or deletes, and only managers' and employees' accounts, never their own.
 * (A super admin who manages admins is future scope.) */
const adminTarget = (viewer: { id: number; role: Role }, userId: number) => viewer.role === "admin" && userId !== viewer.id;
const MANAGED = ["inventory_manager", "employee"];

export async function setEmail(viewer: { id: number; role: Role }, userId: number, email: string): Promise<"ok" | "not_found" | "exists"> {
  if (!adminTarget(viewer, userId)) return "not_found";
  try {
    const { rowCount } = await pool.query("UPDATE users SET email = lower($2) WHERE id = $1 AND role = ANY($3) AND deleted_at IS NULL", [userId, email, MANAGED]);
    return rowCount === 1 ? "ok" : "not_found";
  } catch (e) {
    if ((e as { code?: string }).code === "23505") return "exists"; // unique email
    throw e;
  }
}

/** Reset someone's password (they forgot it): an admin for managers and employees, a manager for employees; never your own.
 * A session they already have keeps working until it expires (12 h); to sign someone out now, deactivate them.
 * shortcut: no session revocation; add a sessions_valid_after column if resets are used for stolen accounts. */
export async function setPassword(viewer: { id: number; role: Role }, userId: number, password: string): Promise<boolean> {
  if (userId === viewer.id) return false;
  const { rowCount } = await pool.query("UPDATE users SET password_hash = $2 WHERE id = $1 AND role = ANY($3) AND deleted_at IS NULL",
    [userId, await bcrypt.hash(password, 10), CAN_CREATE[viewer.role]]);
  return rowCount === 1;
}

/** Delete an account but keep its data: it disappears from People, can't sign in, and its email is renamed so a new
 * account can use it; its Trips and history keep the name. Refused while the person still has an open Trip. */
export async function deleteUser(viewer: { id: number; role: Role }, userId: number): Promise<"ok" | "not_found" | "open_trip"> {
  if (!adminTarget(viewer, userId)) return "not_found";
  return tx(async (c) => {
    // the same row lock Check out takes, so a Check out at the same moment either finishes first (and is seen) or is refused
    const { rows } = await c.query("SELECT 1 FROM users WHERE id = $1 AND role = ANY($2) AND deleted_at IS NULL FOR UPDATE", [userId, MANAGED]);
    if (!rows.length) return "not_found";
    const { rows: open } = await c.query("SELECT 1 FROM trips WHERE user_id = $1 AND closed_at IS NULL LIMIT 1", [userId]);
    if (open.length) return "open_trip";
    await c.query("UPDATE users SET deleted_at = now(), deactivated = true, email = email || '#deleted-' || id WHERE id = $1", [userId]);
    return "ok";
  });
}

/** False for a deactivated or unknown account: every request checks it, so deactivating cuts off an open session too. */
export async function isActive(userId: number): Promise<boolean> {
  const { rows } = await pool.query("SELECT deactivated, deleted_at FROM users WHERE id = $1", [userId]);
  return rows[0]?.deactivated === false && rows[0].deleted_at === null;
}

export async function isRestricted(userId: number): Promise<boolean> {
  const { rows } = await pool.query("SELECT restricted FROM users WHERE id = $1", [userId]);
  return !!rows[0]?.restricted;
}
