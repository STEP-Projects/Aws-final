import { pool } from "@/lib/db";
import { guard } from "@/lib/auth";
import { findItems, type Item } from "@/lib/items";

export type Dashboard = { available: number; checked_out: number; missing: number; lost: number; out: Item[]; overdue: Item[]; missing_items: Item[] };

export async function GET() {
  const s = await guard("inventory_manager");
  if (s instanceof Response) return s;
  const [counts, out, missing] = await Promise.all([
    pool.query("SELECT status, count(*)::int AS n FROM items WHERE deleted_at IS NULL GROUP BY status"),
    findItems({ status: "checked_out" }),
    findItems({ status: "missing" }),
  ]);
  out.sort((a, b) => new Date(a.due_at!).getTime() - new Date(b.due_at!).getTime()); // soonest due first
  const by = Object.fromEntries(counts.rows.map((r) => [r.status, r.n]));
  return Response.json({
    available: by.available ?? 0,
    checked_out: by.checked_out ?? 0,
    missing: by.missing ?? 0,
    lost: by.lost ?? 0,
    out,
    overdue: out.filter((r) => r.overdue),
    missing_items: missing,
  } satisfies Dashboard);
}
