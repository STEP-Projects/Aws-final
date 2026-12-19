// Accounts and restrictions (see GLOSSARY.md): who may create whom, who sees whom.
import bcrypt from "bcryptjs";
import type { Role } from "./auth.ts";
import { pool } from "./db.ts";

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
     WHERE $1::boolean OR u.role = 'employee'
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
  const { rowCount } = await pool.query("UPDATE users SET restricted = $2 WHERE id = $1 AND role = 'employee'", [userId, restricted]);
  return rowCount === 1;
}

/** Deactivate an account (it can't sign in; nothing is deleted) or reactivate it. Same rule as creating: an admin
 * manages managers and employees, a manager manages employees; never yourself. False if not allowed or not found. */
export async function setDeactivated(viewer: { id: number; role: Role }, userId: number, deactivated: boolean): Promise<boolean> {
  if (userId === viewer.id) return false;
  const { rowCount } = await pool.query("UPDATE users SET deactivated = $2 WHERE id = $1 AND role = ANY($3)", [userId, deactivated, CAN_CREATE[viewer.role]]);
  return rowCount === 1;
}

/** False for a deactivated or unknown account: every request checks it, so deactivating cuts off an open session too. */
export async function isActive(userId: number): Promise<boolean> {
  const { rows } = await pool.query("SELECT deactivated FROM users WHERE id = $1", [userId]);
  return rows[0]?.deactivated === false;
}

export async function isRestricted(userId: number): Promise<boolean> {
  const { rows } = await pool.query("SELECT restricted FROM users WHERE id = $1", [userId]);
  return !!rows[0]?.restricted;
}
