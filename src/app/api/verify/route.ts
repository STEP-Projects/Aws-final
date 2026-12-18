import { z } from "zod";
import { tx } from "@/lib/db";
import { guard } from "@/lib/auth";

const Body = z.object({ trip_id: z.number().int(), barcodes: z.array(z.string()).max(200) });

// Run at the event location: every item of the trip that was not scanned is flagged missing.
export async function POST(req: Request) {
  const s = await guard("employee", "inventory_manager");
  if (s instanceof Response) return s;
  const p = Body.safeParse(await req.json().catch(() => null));
  if (!p.success) return Response.json({ error: "trip_id and barcodes required" }, { status: 400 });
  const scanned = new Set(p.data.barcodes);

  const res = await tx(async (c) => {
    const { rows: trip } = await c.query(
      "SELECT destination FROM trips WHERE id=$1 AND user_id=$2 AND closed_at IS NULL FOR UPDATE",
      [p.data.trip_id, s.id],
    );
    if (!trip[0]) return null;
    const { rows: items } = await c.query(
      `SELECT i.id, i.barcode, i.name FROM trip_items ti JOIN items i ON i.id = ti.item_id
       WHERE ti.trip_id=$1 AND ti.returned_at IS NULL`,
      [p.data.trip_id],
    );
    const found = items.filter((i) => scanned.has(i.barcode));
    const missing = items.filter((i) => !scanned.has(i.barcode));
    const unexpected = [...scanned].filter((b) => !items.some((i) => i.barcode === b));
    const mark = async (list: typeof items, status: string, type: string) => {
      if (!list.length) return;
      const ids = list.map((i) => i.id);
      await c.query("UPDATE items SET status=$2 WHERE id = ANY($1)", [ids, status]);
      await c.query(
        "INSERT INTO movements (item_id, user_id, trip_id, type, location) SELECT unnest($1::int[]), $2, $3, $4, $5",
        [ids, s.id, p.data.trip_id, type, trip[0].destination],
      );
    };
    await mark(found, "checked_out", "verified"); // a previously missing item that turns up is restored
    await mark(missing, "missing", "missing");
    return { found: found.length, missing, unexpected };
  });
  if (!res) return Response.json({ error: "Open trip not found" }, { status: 404 });
  return Response.json(res);
}
