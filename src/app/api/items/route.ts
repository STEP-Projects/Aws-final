import { z } from "zod";
import { pool } from "@/lib/db";
import { guard } from "@/lib/auth";
import { findItems } from "@/lib/items";

export async function GET(req: Request) {
  const s = await guard();
  if (s instanceof Response) return s;
  const status = new URL(req.url).searchParams.get("status") ?? undefined;
  return Response.json(await findItems({ status }));
}

const Body = z.object({
  name: z.string().trim().min(1).max(80),
  category_id: z.number().int(),
  quantity: z.number().int().min(1).max(50).default(1),
  // only a key that /api/upload handed out (items/<uuid>), never another object in the bucket
  photo_key: z.string().regex(/^items\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/).optional(),
});

export async function POST(req: Request) {
  const s = await guard("inventory_manager");
  if (s instanceof Response) return s;
  const p = Body.safeParse(await req.json().catch(() => null));
  if (!p.success) return Response.json({ error: "Invalid item" }, { status: 400 });
  const { name, category_id, quantity, photo_key } = p.data;
  try {
    // each physical unit gets its own barcode AST-000123
    const { rows } = await pool.query(
      `WITH n AS (SELECT nextval('items_id_seq') AS id FROM generate_series(1, $3::int))
       INSERT INTO items (id, barcode, name, category_id, photo_key)
       SELECT id, 'AST-' || lpad(id::text, 6, '0'), $1, $2, $4 FROM n
       RETURNING id, barcode, name`,
      [name, category_id, quantity, photo_key ?? null],
    );
    return Response.json(rows, { status: 201 });
  } catch (e) {
    if ((e as { code?: string }).code === "23503") return Response.json({ error: "Unknown category" }, { status: 400 });
    throw e;
  }
}
