// Reading Movements (see GLOSSARY.md) for the history screens.
import type { Role } from "./auth.ts";
import { pool } from "./db.ts";
import { photoUrl } from "./s3.ts";
import type { MovementType } from "./trips.ts";

// at is an ISO string once serialised
export type HistoryEntry = {
  id: number; type: MovementType; at: string; location: string | null;
  condition: string | null; notes: string | null; barcode: string; item: string; employee: string;
};

// roles that may see everyone's Movements; any other role (employee, or one added later) sees only its own
const SEES_ALL: Role[] = ["inventory_manager", "management", "admin"];

/** Last 200 Movements, newest first. `mine` limits anyone to their own: ones they did, or ones on their Trips (a Write-off is done by a manager). */
export async function findMovements(viewer: { id: number; role: Role }, filter: { barcode?: string | null; mine?: boolean } = {}): Promise<HistoryEntry[]> {
  const userId = SEES_ALL.includes(viewer.role) && !filter.mine ? null : viewer.id;
  const { rows } = await pool.query<HistoryEntry>(
    `SELECT m.id, m.type, m.at, m.location, m.condition, m.notes, i.barcode, i.name AS item, u.name AS employee
     FROM movements m JOIN items i ON i.id = m.item_id JOIN users u ON u.id = m.user_id LEFT JOIN trips t ON t.id = m.trip_id
     WHERE ($1::text IS NULL OR i.barcode = $1) AND ($2::int IS NULL OR m.user_id = $2 OR t.user_id = $2)
     ORDER BY m.at DESC, m.id DESC LIMIT 200`,
    [filter.barcode ?? null, userId],
  );
  return rows;
}

export type TripSummary = {
  id: number; destination: string; out_at: string; due_at: string; closed_at: string | null; employee: string;
  items: number; missing: number; written_off: number; damaged: number;
};
// what became of one Item of a Trip: returned (with condition), written off (with the note), or still Missing / out
export type TripOutcome = "returned" | "written_off" | "missing" | "out";
export type TripHistoryItem = {
  barcode: string; name: string; photo_url: string | null; outcome: TripOutcome;
  condition: string | null; notes: string | null; returned_at: string | null;
};
export type TripDetail = Omit<TripSummary, "items" | "missing" | "written_off" | "damaged"> & { items: TripHistoryItem[] };

/** Trips, newest first: the viewer's own, or everyone's with `all` for roles that see everything. */
export async function findTrips(viewer: { id: number; role: Role }, filter: { all?: boolean } = {}): Promise<TripSummary[]> {
  const { rows } = await pool.query<TripSummary>(
    `SELECT t.id, t.destination, t.out_at, t.due_at, t.closed_at, u.name AS employee, count(*)::int AS items,
       count(*) FILTER (WHERE ti.returned_at IS NULL AND i.status = 'missing')::int AS missing,
       (SELECT count(*) FROM movements m WHERE m.trip_id = t.id AND m.type = 'written_off')::int AS written_off,
       (SELECT count(*) FROM movements m WHERE m.trip_id = t.id AND m.type = 'checkin' AND m.condition = 'damaged')::int AS damaged
     FROM trips t JOIN users u ON u.id = t.user_id JOIN trip_items ti ON ti.trip_id = t.id JOIN items i ON i.id = ti.item_id
     WHERE ($1::int IS NULL OR t.user_id = $1) GROUP BY t.id, u.name ORDER BY t.out_at DESC LIMIT 200`,
    [filter.all && SEES_ALL.includes(viewer.role) ? null : viewer.id],
  );
  return rows;
}

/** One Trip with what became of each Item; null if missing or not the viewer's own (roles that see everything may open any). */
export async function findTrip(viewer: { id: number; role: Role }, tripId: number): Promise<TripDetail | null> {
  const { rows: [trip] } = await pool.query(
    `SELECT t.id, t.destination, t.out_at, t.due_at, t.closed_at, u.name AS employee
     FROM trips t JOIN users u ON u.id = t.user_id WHERE t.id = $1 AND ($2::int IS NULL OR t.user_id = $2)`,
    [tripId, SEES_ALL.includes(viewer.role) ? null : viewer.id],
  );
  if (!trip) return null;
  const { rows } = await pool.query(
    `SELECT i.barcode, i.name, i.photo_key, i.status, ti.returned_at, m.type, m.condition, m.notes
     FROM trip_items ti JOIN items i ON i.id = ti.item_id
     LEFT JOIN LATERAL (SELECT type, condition, notes FROM movements
       WHERE trip_id = ti.trip_id AND item_id = ti.item_id ORDER BY id DESC LIMIT 1) m ON true
     WHERE ti.trip_id = $1 ORDER BY i.name, i.barcode`,
    [tripId],
  );
  const items = await Promise.all(rows.map(async (r): Promise<TripHistoryItem> => ({
    barcode: r.barcode, name: r.name, photo_url: await photoUrl(r.photo_key), returned_at: r.returned_at,
    outcome: r.returned_at ? (r.type === "written_off" ? "written_off" : "returned") : r.status === "missing" ? "missing" : "out",
    condition: r.returned_at && r.type === "checkin" ? r.condition : null,
    notes: r.notes,
  })));
  return { ...trip, items };
}
