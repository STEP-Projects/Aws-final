import { z } from "zod";
import { pool } from "@/lib/db";
import { guard } from "@/lib/auth";

export type Category = { id: number; name: string; items: number };

export async function GET() {
  const s = await guard();
  if (s instanceof Response) return s;
  const { rows } = await pool.query<Category>(
    `SELECT c.id, c.name, count(i.id)::int AS items FROM categories c
     LEFT JOIN items i ON i.category_id = c.id AND i.deleted_at IS NULL GROUP BY c.id ORDER BY c.name`,
  );
  return Response.json(rows);
}

export async function POST(req: Request) {
  const s = await guard("inventory_manager");
  if (s instanceof Response) return s;
  const p = z.object({ name: z.string().trim().min(1).max(60) }).safeParse(await req.json().catch(() => null));
  if (!p.success) return Response.json({ error: "Name required" }, { status: 400 });
  const { rows } = await pool.query<Omit<Category, "items">>(
    // "camera" next to an existing "Camera" counts as already there
    "INSERT INTO categories (name) SELECT $1 WHERE NOT EXISTS (SELECT 1 FROM categories WHERE lower(name) = lower($1)) ON CONFLICT (name) DO NOTHING RETURNING id, name",
    [p.data.name],
  );
  if (!rows[0]) return Response.json({ error: "Category already exists" }, { status: 409 });
  return Response.json(rows[0], { status: 201 });
}
