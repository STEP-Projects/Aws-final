import { z } from "zod";
import { tx } from "@/lib/db";
import { guard } from "@/lib/auth";

const Body = z.object({
  barcodes: z.array(z.string()).min(1).max(200),
  condition: z.enum(["good", "damaged"]).default("good"),
  notes: z.string().max(300).optional(),
});

// Run back at the office: scanning an item confirms it is physically returned.
export async function POST(req: Request) {
  const s = await guard("employee", "inventory_manager");
  if (s instanceof Response) return s;
  const p = Body.safeParse(await req.json().catch(() => null));
  if (!p.success) return Response.json({ error: "Invalid return" }, { status: 400 });
  const barcodes = [...new Set(p.data.barcodes)];

  const res = await tx(async (c) => {
    const { rows } = await c.query(
      `SELECT i.id, i.barcode, ti.trip_id FROM items i
       JOIN trip_items ti ON ti.item_id = i.id AND ti.returned_at IS NULL
       WHERE i.barcode = ANY($1) FOR UPDATE OF i`,
      [barcodes],
    );
    const returned = new Set(rows.map((r) => r.barcode));
    const skipped = barcodes.filter((b) => !returned.has(b)); // unknown, or not currently out
    if (rows.length) {
      const ids = rows.map((r) => r.id);
      await c.query("UPDATE trip_items SET returned_at=now() WHERE returned_at IS NULL AND item_id = ANY($1)", [ids]);
      await c.query("UPDATE items SET status='available', condition=$2 WHERE id = ANY($1)", [ids, p.data.condition]);
      await c.query(
        `INSERT INTO movements (item_id, user_id, trip_id, type, location, condition, notes)
         SELECT unnest($1::int[]), $2, unnest($3::int[]), 'checkin', 'Office', $4, $5`,
        [ids, s.id, rows.map((r) => r.trip_id), p.data.condition, p.data.notes ?? null],
      );
      await c.query(
        `UPDATE trips SET closed_at=now() WHERE closed_at IS NULL AND id = ANY($1)
         AND NOT EXISTS (SELECT 1 FROM trip_items WHERE trip_id = trips.id AND returned_at IS NULL)`,
        [rows.map((r) => r.trip_id)],
      );
    }
    return { returned: rows.length, skipped };
  });
  return Response.json(res);
}
