import { pool } from "@/lib/db";
import { guard } from "@/lib/auth";

export async function GET(req: Request) {
  const s = await guard("inventory_manager", "management");
  if (s instanceof Response) return s;
  const barcode = new URL(req.url).searchParams.get("barcode");
  const { rows } = await pool.query(
    `SELECT m.id, m.type, m.at, m.location, m.condition, m.notes, i.barcode, i.name AS item, u.name AS employee
     FROM movements m JOIN items i ON i.id = m.item_id JOIN users u ON u.id = m.user_id
     WHERE ($1::text IS NULL OR i.barcode = $1)
     ORDER BY m.at DESC, m.id DESC LIMIT 200`,
    [barcode],
  );
  return Response.json(rows);
}
