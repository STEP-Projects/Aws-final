import { pool } from "@/lib/db";
import { guard } from "@/lib/auth";
import { ITEM_SELECT, withPhotos } from "@/lib/items";

export async function GET(_req: Request, { params }: { params: Promise<{ barcode: string }> }) {
  const s = await guard();
  if (s instanceof Response) return s;
  const { barcode } = await params;
  const { rows } = await pool.query(`${ITEM_SELECT} WHERE i.barcode = $1`, [barcode]);
  if (!rows[0]) return Response.json({ error: "Unknown barcode" }, { status: 404 });
  return Response.json((await withPhotos(rows))[0]);
}
