import { pool } from "@/lib/db";
import { guard } from "@/lib/auth";

export async function GET() {
  const s = await guard("inventory_manager", "management");
  if (s instanceof Response) return s;
  const [counts, out, missing] = await Promise.all([
    pool.query("SELECT status, count(*)::int AS n FROM items GROUP BY status"),
    pool.query(
      `SELECT i.barcode, i.name, u.name AS holder, t.destination, t.due_at, (t.due_at < now()) AS overdue
       FROM trip_items ti JOIN trips t ON t.id = ti.trip_id JOIN items i ON i.id = ti.item_id JOIN users u ON u.id = t.user_id
       WHERE ti.returned_at IS NULL AND i.status = 'checked_out' ORDER BY t.due_at`,
    ),
    pool.query(
      `SELECT i.barcode, i.name, u.name AS holder, t.destination
       FROM trip_items ti JOIN trips t ON t.id = ti.trip_id JOIN items i ON i.id = ti.item_id JOIN users u ON u.id = t.user_id
       WHERE ti.returned_at IS NULL AND i.status = 'missing'`,
    ),
  ]);
  const by = Object.fromEntries(counts.rows.map((r) => [r.status, r.n]));
  return Response.json({
    available: by.available ?? 0,
    checked_out: by.checked_out ?? 0,
    missing: by.missing ?? 0,
    out: out.rows,
    overdue: out.rows.filter((r) => r.overdue),
    missing_items: missing.rows,
  });
}
