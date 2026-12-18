import { getUrl, s3Enabled } from "@/lib/s3";

// current holder = the open trip that still has this item
export const ITEM_SELECT = `
  SELECT i.id, i.barcode, i.name, i.status, i.condition, i.photo_key, c.name AS category,
         u.name AS holder, t.destination, t.due_at
  FROM items i
  JOIN categories c ON c.id = i.category_id
  LEFT JOIN trip_items ti ON ti.item_id = i.id AND ti.returned_at IS NULL
  LEFT JOIN trips t ON t.id = ti.trip_id
  LEFT JOIN users u ON u.id = t.user_id`;

export async function withPhotos<T extends { photo_key: string | null }>(rows: T[]) {
  return Promise.all(
    rows.map(async (r) => ({ ...r, photo_url: r.photo_key && s3Enabled() ? await getUrl(r.photo_key) : null })),
  );
}
