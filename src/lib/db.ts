import { Pool, type PoolClient } from "pg";

const g = globalThis as unknown as { pool?: Pool };

// shortcut: RDS cert not pinned (rejectUnauthorized:false), pin the AWS RDS CA bundle for production.
export const pool =
  g.pool ??
  (g.pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: process.env.DATABASE_SSL === "false" ? false : { rejectUnauthorized: false },
    max: 5,
  }));

export async function tx<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    const r = await fn(c);
    await c.query("COMMIT");
    return r;
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
}
