import { z } from "zod";
import { pool, tx } from "@/lib/db";
import { guard } from "@/lib/auth";

// Open trips of the signed-in employee, with the items still out (used by the verify screen).
export async function GET() {
  const s = await guard();
  if (s instanceof Response) return s;
  const { rows } = await pool.query(
    `SELECT t.id, t.destination, t.out_at, t.due_at,
       json_agg(json_build_object('barcode', i.barcode, 'name', i.name, 'status', i.status)) AS items
     FROM trips t
     JOIN trip_items ti ON ti.trip_id = t.id AND ti.returned_at IS NULL
     JOIN items i ON i.id = ti.item_id
     WHERE t.user_id = $1 AND t.closed_at IS NULL
     GROUP BY t.id ORDER BY t.out_at DESC`,
    [s.id],
  );
  return Response.json(rows);
}

const Body = z.object({
  barcodes: z.array(z.string()).min(1).max(100),
  destination: z.string().trim().min(1).max(120),
  due_at: z.string().datetime({ offset: true }),
});

export async function POST(req: Request) {
  const s = await guard("employee", "inventory_manager");
  if (s instanceof Response) return s;
  const p = Body.safeParse(await req.json().catch(() => null));
  if (!p.success) return Response.json({ error: "Items, destination and due date required" }, { status: 400 });
  const { destination, due_at } = p.data;
  const barcodes = [...new Set(p.data.barcodes)];

  const res = await tx(async (c) => {
    const { rows: items } = await c.query("SELECT id, barcode, status FROM items WHERE barcode = ANY($1) FOR UPDATE", [barcodes]);
    const known = new Set(items.map((i) => i.barcode));
    const unknown = barcodes.filter((b) => !known.has(b));
    const unavailable = items.filter((i) => i.status !== "available").map((i) => i.barcode);
    if (unknown.length || unavailable.length) return { error: { unknown, unavailable } };
    const { rows } = await c.query(
      "INSERT INTO trips (user_id, destination, due_at) VALUES ($1,$2,$3) RETURNING id",
      [s.id, destination, due_at],
    );
    const tripId = rows[0].id as number;
    const ids = items.map((i) => i.id);
    await c.query("INSERT INTO trip_items (trip_id, item_id) SELECT $1, unnest($2::int[])", [tripId, ids]);
    await c.query("UPDATE items SET status='checked_out' WHERE id = ANY($1)", [ids]);
    await c.query(
      "INSERT INTO movements (item_id, user_id, trip_id, type, location) SELECT unnest($1::int[]), $2, $3, 'checkout', $4",
      [ids, s.id, tripId, destination],
    );
    return { trip_id: tripId, count: ids.length };
  });
  if ("error" in res) return Response.json({ error: "Some items cannot be checked out", ...res.error }, { status: 409 });
  return Response.json(res, { status: 201 });
}
