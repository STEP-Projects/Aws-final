// Trip lifecycle: Check out, Verify and Return (see GLOSSARY.md).
// Every Item status change happens here, in one transaction, with one Movement per Item.
import type { PoolClient } from "pg";
import { pool, tx } from "./db.ts";
import { photoUrl } from "./s3.ts";

export type Condition = "good" | "damaged";
export type TripItem = { barcode: string; name: string; status: string; photo_url: string | null };
// verified: a Verify has run on the Trip, so the employee's next step is Return
export type OpenTrip = { id: number; destination: string; out_at: string; due_at: string; verified: boolean; items: TripItem[] };

export type CheckOutResult =
  | { ok: true; trip_id: number; count: number }
  | { ok: false; reason: "items"; unknown: string[]; unavailable: string[] }
  | { ok: false; reason: "trip_open" } // new Trip while the employee still has an open one
  | { ok: false; reason: "no_trip" } // adding to a Trip that is not this employee's open Trip
  | { ok: false; reason: "verified" } // adding after Verify
  | { ok: false; reason: "restricted" }; // a manager restricted this employee from Check out
export type VerifyResult =
  | { ok: true; found: number; missing: { id: number; barcode: string; name: string }[]; unexpected: string[] }
  | { ok: false };
export type ReturnResult = { returned: number; skipped: string[] };
export type WriteOffResult = { ok: true; trip_closed: boolean } | { ok: false };
export type ReportMissingResult = { ok: true; missing: string[] } | { ok: false };

export type MovementType = "checkout" | "verified" | "missing" | "checkin" | "written_off";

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

const VERIFIED = "EXISTS (SELECT 1 FROM movements m WHERE m.trip_id = t.id AND m.type IN ('verified', 'missing'))";

/** Open Trips of one employee, with the Items not yet Returned. */
export async function openTrips(userId: number): Promise<OpenTrip[]> {
  const { rows } = await pool.query(
    `SELECT t.id, t.destination, t.out_at, t.due_at, ${VERIFIED} AS verified,
       json_agg(json_build_object('barcode', i.barcode, 'name', i.name, 'status', i.status, 'photo_key', i.photo_key)) AS items
     FROM trips t
     JOIN trip_items ti ON ti.trip_id = t.id AND ti.returned_at IS NULL
     JOIN items i ON i.id = ti.item_id
     WHERE t.user_id = $1 AND t.closed_at IS NULL
     GROUP BY t.id ORDER BY t.out_at DESC`,
    [userId],
  );
  return Promise.all(
    rows.map(async (t) => ({
      ...t,
      items: await Promise.all(
        t.items.map(async ({ photo_key, ...i }: Omit<TripItem, "photo_url"> & { photo_key: string | null }) => ({ ...i, photo_url: await photoUrl(photo_key) })),
      ),
    })),
  );
}

/** Locks the Items; the caller rejects the whole request if any is unknown (or deleted) or not Available. */
async function lockItems(c: PoolClient, barcodes: string[]) {
  const { rows: items } = await c.query("SELECT id, barcode, status FROM items WHERE barcode = ANY($1) AND deleted_at IS NULL FOR UPDATE", [barcodes]);
  const known = new Set(items.map((i) => i.barcode));
  return {
    ids: items.map((i) => i.id) as number[],
    unknown: barcodes.filter((b) => !known.has(b)),
    unavailable: items.filter((i) => i.status !== "available").map((i) => i.barcode as string),
  };
}

async function putOnTrip(c: PoolClient, userId: number, tripId: number, ids: number[], location: string) {
  await c.query("INSERT INTO trip_items (trip_id, item_id) SELECT $1, unnest($2::int[])", [tripId, ids]);
  await c.query("UPDATE items SET status='checked_out' WHERE id = ANY($1)", [ids]);
  await recordMovements(c, { itemIds: ids, userId, tripIds: ids.map(() => tripId), type: "checkout", location });
}

/** Starts a Trip. Refused while the employee has an open Trip. All or nothing: rejected if any barcode is unknown or not Available. */
export function checkOut(userId: number, input: { barcodes: string[]; destination: string; due_at: string }): Promise<CheckOutResult> {
  const barcodes = [...new Set(input.barcodes)];
  return tx(async (c) => {
    // the employee's row lock makes two Check outs by one employee at once wait for each other
    const { rows: me } = await c.query("SELECT restricted, deactivated FROM users WHERE id=$1 FOR UPDATE", [userId]);
    // deactivated/deleted while this request was on its way (the sign-in check ran before the lock)
    if (me[0]?.restricted || me[0]?.deactivated) return { ok: false, reason: "restricted" };
    const { rows: open } = await c.query("SELECT 1 FROM trips WHERE user_id=$1 AND closed_at IS NULL LIMIT 1", [userId]);
    if (open.length) return { ok: false, reason: "trip_open" };
    const { ids, unknown, unavailable } = await lockItems(c, barcodes);
    if (unknown.length || unavailable.length) return { ok: false, reason: "items", unknown, unavailable };
    const { rows } = await c.query("INSERT INTO trips (user_id, destination, due_at) VALUES ($1,$2,$3) RETURNING id", [
      userId,
      input.destination,
      input.due_at,
    ]);
    const tripId = rows[0].id as number;
    await putOnTrip(c, userId, tripId, ids, input.destination);
    return { ok: true, trip_id: tripId, count: ids.length };
  });
}

/** Adds forgotten Items to the employee's open Trip, only before its first Verify. All or nothing, like Check out. */
export function addToTrip(userId: number, tripId: number, barcodes: string[]): Promise<CheckOutResult> {
  const unique = [...new Set(barcodes)];
  return tx(async (c) => {
    const { rows: me } = await c.query("SELECT restricted FROM users WHERE id=$1", [userId]);
    if (me[0]?.restricted) return { ok: false, reason: "restricted" };
    // Items, then the Trip, like Return. Verify locks the other way round; a clash between the two is a Postgres deadlock error, not bad data.
    const { ids, unknown, unavailable } = await lockItems(c, unique);
    const { rows: trip } = await c.query("SELECT destination FROM trips WHERE id=$1 AND user_id=$2 AND closed_at IS NULL FOR UPDATE", [tripId, userId]);
    if (!trip[0]) return { ok: false, reason: "no_trip" };
    // a separate statement after the lock: it sees the Movements of a Verify that held the lock and just committed
    const { rows: v } = await c.query(`SELECT ${VERIFIED} AS verified FROM trips t WHERE t.id=$1`, [tripId]);
    if (v[0].verified) return { ok: false, reason: "verified" };
    if (unknown.length || unavailable.length) return { ok: false, reason: "items", unknown, unavailable };
    await putOnTrip(c, userId, tripId, ids, trip[0].destination);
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

/** End of Return: Items of the employee's open Trip that were not brought back become Missing, so a manager sees them (and can write them off). Already Missing ones are left as they are. */
export function reportMissing(userId: number, tripId: number): Promise<ReportMissingResult> {
  return tx(async (c) => {
    // Trip, then Items, like Verify; a clash with a Return is a Postgres deadlock error, not bad data
    const { rows: trip } = await c.query("SELECT 1 FROM trips WHERE id=$1 AND user_id=$2 AND closed_at IS NULL FOR UPDATE", [tripId, userId]);
    if (!trip[0]) return { ok: false };
    const { rows: v } = await c.query(`SELECT ${VERIFIED} AS verified FROM trips t WHERE t.id=$1`, [tripId]);
    if (!v[0].verified) return { ok: false }; // only at Return, after Verify: it must not be a way to skip Verify
    const { rows } = await c.query(
      `SELECT i.id, i.barcode FROM trip_items ti JOIN items i ON i.id = ti.item_id
       WHERE ti.trip_id=$1 AND ti.returned_at IS NULL AND i.status='checked_out' FOR UPDATE OF i`,
      [tripId],
    );
    if (rows.length) {
      const ids: number[] = rows.map((r) => r.id);
      await c.query("UPDATE items SET status='missing' WHERE id = ANY($1)", [ids]);
      await recordMovements(c, { itemIds: ids, userId, tripIds: ids.map(() => tripId), type: "missing", location: "Office" });
    }
    return { ok: true, missing: rows.map((r) => r.barcode) };
  });
}

/** Return at the office. Barcodes that are unknown or not on an open Trip are skipped, not rejected. */
export function returnItems(userId: number, barcodes: string[], condition: Condition, notes?: string): Promise<ReturnResult> {
  const unique = [...new Set(barcodes)];
  return tx(async (c) => {
    const { rows } = await c.query(
      `SELECT i.id, i.barcode, ti.trip_id FROM items i
       JOIN trip_items ti ON ti.item_id = i.id AND ti.returned_at IS NULL
       WHERE i.barcode = ANY($1) AND i.status IN ('checked_out', 'missing') -- re-checked after the lock: a Lost Item stays Lost
       FOR UPDATE OF i`,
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
      await closeFinishedTrips(c, tripIds);
    }
    return { returned: rows.length, skipped };
  });
}

/** Closes the Trips none of whose Items is still out; returns the ids it closed. */
async function closeFinishedTrips(c: PoolClient, tripIds: number[]): Promise<number[]> {
  // lock the Trips in their own statement first, so the check below sees Items an addToTrip that held the lock just added
  await c.query("SELECT 1 FROM trips WHERE id = ANY($1) FOR UPDATE", [tripIds]);
  const { rows } = await c.query(
    `UPDATE trips SET closed_at=now() WHERE closed_at IS NULL AND id = ANY($1)
     AND NOT EXISTS (SELECT 1 FROM trip_items WHERE trip_id = trips.id AND returned_at IS NULL)
     RETURNING id`,
    [tripIds],
  );
  return rows.map((r) => r.id);
}

/** Write-off: the employee paid compensation for a Missing Item. It becomes Lost and leaves its Trip, closing it if it was the last Item out, so the employee can Check out again. */
export function writeOff(userId: number, barcode: string, notes: string): Promise<WriteOffResult> {
  return tx(async (c) => {
    const { rows } = await c.query(
      `SELECT i.id, ti.trip_id FROM items i JOIN trip_items ti ON ti.item_id = i.id AND ti.returned_at IS NULL
       WHERE i.barcode = $1 AND i.status = 'missing' FOR UPDATE OF i`,
      [barcode],
    );
    if (!rows[0]) return { ok: false };
    const { id, trip_id } = rows[0] as { id: number; trip_id: number };
    await c.query("UPDATE trip_items SET returned_at=now() WHERE trip_id=$1 AND item_id=$2", [trip_id, id]);
    await c.query("UPDATE items SET status='lost' WHERE id=$1", [id]);
    await recordMovements(c, { itemIds: [id], userId, tripIds: [trip_id], type: "written_off", location: "Office", notes });
    return { ok: true, trip_closed: (await closeFinishedTrips(c, [trip_id])).includes(trip_id) };
  });
}
