// Trip lifecycle: Check out, Verify and Return (see GLOSSARY.md).
// Every Item status change happens here, in one transaction, with one Movement per Item.
import type { PoolClient } from "pg";
import { pool, tx } from "./db.ts";

export type Condition = "good" | "damaged";
export type TripItem = { barcode: string; name: string; status: string };
export type OpenTrip = { id: number; destination: string; out_at: string; due_at: string; items: TripItem[] };

export type CheckOutResult =
  | { ok: true; trip_id: number; count: number }
  | { ok: false; unknown: string[]; unavailable: string[] };
export type VerifyResult =
  | { ok: true; found: number; missing: { id: number; barcode: string; name: string }[]; unexpected: string[] }
  | { ok: false };
export type ReturnResult = { returned: number; skipped: string[] };

export type MovementType = "checkout" | "verified" | "missing" | "checkin";

async function recordMovements(
  c: PoolClient,
  m: { itemIds: number[]; userId: number; tripIds: number[]; type: MovementType; location: string; condition?: Condition; notes?: string | null },
) {
  await c.query(
    `INSERT INTO movements (item_id, user_id, trip_id, type, location, condition, notes)
     SELECT unnest($1::int[]), $2, unnest($3::int[]), $4, $5, $6, $7`,
    [m.itemIds, m.userId, m.tripIds, m.type, m.location, m.condition ?? null, m.notes ?? null],
  );
}

/** Open Trips of one employee, with the Items not yet Returned. */
export async function openTrips(userId: number): Promise<OpenTrip[]> {
  const { rows } = await pool.query(
    `SELECT t.id, t.destination, t.out_at, t.due_at,
       json_agg(json_build_object('barcode', i.barcode, 'name', i.name, 'status', i.status)) AS items
     FROM trips t
     JOIN trip_items ti ON ti.trip_id = t.id AND ti.returned_at IS NULL
     JOIN items i ON i.id = ti.item_id
     WHERE t.user_id = $1 AND t.closed_at IS NULL
     GROUP BY t.id ORDER BY t.out_at DESC`,
    [userId],
  );
  return rows;
}

/** Starts a Trip. All or nothing: rejected if any barcode is unknown or not Available. */
export function checkOut(userId: number, input: { barcodes: string[]; destination: string; due_at: string }): Promise<CheckOutResult> {
  const barcodes = [...new Set(input.barcodes)];
  return tx(async (c) => {
    const { rows: items } = await c.query("SELECT id, barcode, status FROM items WHERE barcode = ANY($1) FOR UPDATE", [barcodes]);
    const known = new Set(items.map((i) => i.barcode));
    const unknown = barcodes.filter((b) => !known.has(b));
    const unavailable = items.filter((i) => i.status !== "available").map((i) => i.barcode);
    if (unknown.length || unavailable.length) return { ok: false, unknown, unavailable };
    const { rows } = await c.query("INSERT INTO trips (user_id, destination, due_at) VALUES ($1,$2,$3) RETURNING id", [
      userId,
      input.destination,
      input.due_at,
    ]);
    const tripId = rows[0].id as number;
    const ids: number[] = items.map((i) => i.id);
    await c.query("INSERT INTO trip_items (trip_id, item_id) SELECT $1, unnest($2::int[])", [tripId, ids]);
    await c.query("UPDATE items SET status='checked_out' WHERE id = ANY($1)", [ids]);
    await recordMovements(c, { itemIds: ids, userId, tripIds: ids.map(() => tripId), type: "checkout", location: input.destination });
    return { ok: true, trip_id: tripId, count: ids.length };
  });
}

/** Verify at the event: scanned Items are Checked out, every other Item of the Trip becomes Missing. */
export function verify(userId: number, tripId: number, barcodes: string[]): Promise<VerifyResult> {
  const scanned = new Set(barcodes);
  return tx(async (c) => {
    const { rows: trip } = await c.query(
      "SELECT destination FROM trips WHERE id=$1 AND user_id=$2 AND closed_at IS NULL FOR UPDATE",
      [tripId, userId],
    );
    if (!trip[0]) return { ok: false };
    const { rows: items } = await c.query(
      `SELECT i.id, i.barcode, i.name FROM trip_items ti JOIN items i ON i.id = ti.item_id
       WHERE ti.trip_id=$1 AND ti.returned_at IS NULL`,
      [tripId],
    );
    const found = items.filter((i) => scanned.has(i.barcode));
    const missing = items.filter((i) => !scanned.has(i.barcode));
    const unexpected = [...scanned].filter((b) => !items.some((i) => i.barcode === b));
    const mark = async (list: typeof items, status: string, type: MovementType) => {
      if (!list.length) return;
      const ids: number[] = list.map((i) => i.id);
      await c.query("UPDATE items SET status=$2 WHERE id = ANY($1)", [ids, status]);
      await recordMovements(c, { itemIds: ids, userId, tripIds: ids.map(() => tripId), type, location: trip[0].destination });
    };
    await mark(found, "checked_out", "verified"); // a previously Missing Item that turns up is restored
    await mark(missing, "missing", "missing");
    return { ok: true, found: found.length, missing, unexpected };
  });
}

/** Return at the office. Barcodes that are unknown or not on an open Trip are skipped, not rejected. */
export function returnItems(userId: number, barcodes: string[], condition: Condition, notes?: string): Promise<ReturnResult> {
  const unique = [...new Set(barcodes)];
  return tx(async (c) => {
    const { rows } = await c.query(
      `SELECT i.id, i.barcode, ti.trip_id FROM items i
       JOIN trip_items ti ON ti.item_id = i.id AND ti.returned_at IS NULL
       WHERE i.barcode = ANY($1) FOR UPDATE OF i`,
      [unique],
    );
    const returned = new Set(rows.map((r) => r.barcode));
    const skipped = unique.filter((b) => !returned.has(b));
    if (rows.length) {
      const ids: number[] = rows.map((r) => r.id);
      const tripIds: number[] = rows.map((r) => r.trip_id);
      await c.query("UPDATE trip_items SET returned_at=now() WHERE returned_at IS NULL AND item_id = ANY($1)", [ids]);
      await c.query("UPDATE items SET status='available', condition=$2 WHERE id = ANY($1)", [ids, condition]);
      await recordMovements(c, { itemIds: ids, userId, tripIds, type: "checkin", location: "Office", condition, notes });
      await c.query(
        `UPDATE trips SET closed_at=now() WHERE closed_at IS NULL AND id = ANY($1)
         AND NOT EXISTS (SELECT 1 FROM trip_items WHERE trip_id = trips.id AND returned_at IS NULL)`,
        [tripIds],
      );
    }
    return { returned: rows.length, skipped };
  });
}
