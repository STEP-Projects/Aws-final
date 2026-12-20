// Reading Items (see GLOSSARY.md): one query for every screen, with the current holder and a signed photo URL.
import { pool, tx } from "./db.ts";
import { photoUrl } from "./s3.ts";

export type ItemStatus = "available" | "checked_out" | "missing" | "lost";
// timestamps are typed as the JSON the browser receives (ISO strings); pg hands the server Date objects
export type Item = {
  id: number;
  barcode: string;
  name: string;
  status: ItemStatus;
  condition: "good" | "damaged";
  category: string;
  photo_key: string | null;
  photo_url: string | null;
  // from the open Trip the Item is on; null when Available
  holder: string | null;
  destination: string | null;
  due_at: string | null;
  overdue: boolean | null;
};

/** Items, newest first, without deleted ones. Filter by barcode, by status, or neither. */
export async function findItems(filter: { barcode?: string; status?: string } = {}): Promise<Item[]> {
  const { rows } = await pool.query(
    `SELECT i.id, i.barcode, i.name, i.status, i.condition, i.photo_key, c.name AS category,
            u.name AS holder, t.destination, t.due_at, (t.due_at < now()) AS overdue
     FROM items i
     JOIN categories c ON c.id = i.category_id
     LEFT JOIN trip_items ti ON ti.item_id = i.id AND ti.returned_at IS NULL
     LEFT JOIN trips t ON t.id = ti.trip_id
     LEFT JOIN users u ON u.id = t.user_id
     WHERE i.deleted_at IS NULL AND ($1::text IS NULL OR i.barcode = $1) AND ($2::text IS NULL OR i.status = $2)
     ORDER BY i.id DESC`,
    [filter.barcode ?? null, filter.status ?? null],
  );
  return Promise.all(rows.map(async (r) => ({ ...r, photo_url: await photoUrl(r.photo_key) })));
}

/** Delete an Item but keep its row and history: it leaves every list and Stock, and its barcode can't be checked out.
 * Only an Available or written-off (Lost) Item that isn't on an open Trip. */
export async function deleteItem(barcode: string): Promise<"ok" | "not_found" | "in_use"> {
  // one statement: a Check out at the same moment holds the row lock, and the status is checked again after it
  const { rowCount } = await pool.query(
    `UPDATE items i SET deleted_at = now()
     WHERE barcode = $1 AND deleted_at IS NULL AND status IN ('available', 'lost')
       AND NOT EXISTS (SELECT 1 FROM trip_items ti WHERE ti.item_id = i.id AND ti.returned_at IS NULL)`,
    [barcode],
  );
  if (rowCount) return "ok";
  const { rows } = await pool.query("SELECT 1 FROM items WHERE barcode = $1 AND deleted_at IS NULL", [barcode]);
  return rows.length ? "in_use" : "not_found";
}

export type AddedItem = { id: number; barcode: string; name: string };

/** Adds one Item per entry of photoKeys (a photo key or null), each with its own barcode AST-000123.
 * The Category is matched by name in any letter case, or created. */
export function addItems(input: { name: string; category: string; photoKeys: (string | null)[] }): Promise<AddedItem[]> {
  return tx(async (c) => {
    // one writer per Category name in any letter case, so "camera" and "Camera" added at once can't become two Categories
    await c.query("SELECT pg_advisory_xact_lock(hashtext(lower($1)))", [input.category]);
    const found = await c.query("SELECT id FROM categories WHERE lower(name) = lower($1) ORDER BY id LIMIT 1", [input.category]);
    const categoryId: number = found.rows[0]?.id ??
      (await c.query("INSERT INTO categories (name) VALUES ($1) RETURNING id", [input.category])).rows[0].id;
    const { rows } = await c.query<AddedItem>(
      `WITH n AS (SELECT nextval('items_id_seq') AS id, k FROM unnest($3::text[]) WITH ORDINALITY AS u(k, ord) ORDER BY ord)
       INSERT INTO items (id, barcode, name, category_id, photo_key)
       SELECT id, 'AST-' || lpad(id::text, 6, '0'), $1, $2, k FROM n
       RETURNING id, barcode, name`,
      [input.name, categoryId, input.photoKeys],
    );
    return rows;
  });
}

/** Why the photos sent with a new batch are not acceptable, or null. With photo storage on: exactly one different photo per unit. */
export function photoKeysProblem(quantity: number, keys: string[], storageOn: boolean): string | null {
  if (!storageOn) return keys.length ? "Photo storage is off" : null;
  if (keys.length !== quantity) return `Take one photo of each of the ${quantity} units`;
  if (new Set(keys).size !== keys.length) return "Each unit needs its own photo";
  return null;
}
