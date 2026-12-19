// Reading Movements (see GLOSSARY.md) for the history screens.
import type { Role } from "./auth.ts";
import { pool } from "./db.ts";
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
