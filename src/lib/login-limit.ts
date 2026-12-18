// Limits password guessing on POST /api/auth/login, per email and per client IP.
// Kept in Postgres, not in memory: Amplify runs several server instances that share nothing else.
import { pool } from "./db.ts";

export const WINDOW_MINUTES = 15;
export const MAX_PER_EMAIL = 5;
// Higher than per email: one office or event Wi-Fi shares an IP. Catches one IP trying many accounts.
export const MAX_PER_IP = 50;

/**
 * The client IP as our own proxy saw it: the last X-Forwarded-For entry. Caddy and CloudFront (Amplify)
 * append the address they received the request from, so a client can only add entries to the left of it.
 * Null when there is no proxy (local `next dev`); then only the per-email limit applies.
 */
export function clientIp(req: Request): string | null {
  const last = req.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim();
  return last || null;
}

/**
 * Records one login attempt, then says whether it may go ahead. Recording first means parallel
 * requests count each other, so firing many at once can't slip past the limit. A refused attempt
 * is removed again, so hammering a locked account doesn't keep it locked past the window.
 */
export async function allowAttempt(email: string, ip: string | null): Promise<boolean> {
  const { rows: [row] } = await pool.query<{ id: string }>(
    "INSERT INTO login_attempts (email, ip) VALUES ($1, $2) RETURNING id",
    [email, ip],
  );
  const { rows: [n] } = await pool.query<{ by_email: number; by_ip: number }>(
    `SELECT count(*) FILTER (WHERE email = $1)::int AS by_email,
            count(*) FILTER (WHERE ip = $2)::int AS by_ip
     FROM login_attempts
     WHERE at > now() - make_interval(mins => $3) AND (email = $1 OR ip = $2)`,
    [email, ip, WINDOW_MINUTES],
  );
  if (n.by_email <= MAX_PER_EMAIL && n.by_ip <= MAX_PER_IP) return true;
  await pool.query("DELETE FROM login_attempts WHERE id = $1", [row.id]);
  return false;
}

/** After a correct password: that account starts with a clean count; old rows of everyone are dropped. */
export async function clearAttempts(email: string) {
  await pool.query("DELETE FROM login_attempts WHERE email = $1 OR at < now() - interval '1 day'", [email]);
}
