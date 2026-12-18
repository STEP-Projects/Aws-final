// Reading Items (see GLOSSARY.md): one query for every screen, with the current holder and a signed photo URL.
import { pool } from "./db.ts";
import { getUrl, s3Enabled } from "./s3.ts";

export type ItemStatus = "available" | "checked_out" | "missing";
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

/** Items, newest first. Filter by barcode, by status, or neither. */
export async function findItems(filter: { barcode?: string; status?: string } = {}): Promise<Item[]> {
  const { rows } = await pool.query(
    `SELECT i.id, i.barcode, i.name, i.status, i.condition, i.photo_key, c.name AS category,
            u.name AS holder, t.destination, t.due_at, (t.due_at < now()) AS overdue
     FROM items i
     JOIN categories c ON c.id = i.category_id
     LEFT JOIN trip_items ti ON ti.item_id = i.id AND ti.returned_at IS NULL
     LEFT JOIN trips t ON t.id = ti.trip_id
     LEFT JOIN users u ON u.id = t.user_id
     WHERE ($1::text IS NULL OR i.barcode = $1) AND ($2::text IS NULL OR i.status = $2)
     ORDER BY i.id DESC`,
    [filter.barcode ?? null, filter.status ?? null],
  );
  return Promise.all(rows.map(async (r) => ({ ...r, photo_url: r.photo_key && s3Enabled() ? await getUrl(r.photo_key) : null })));
}
