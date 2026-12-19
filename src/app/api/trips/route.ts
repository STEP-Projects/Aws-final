import { guard } from "@/lib/auth";
import { findTrips, type TripSummary } from "@/lib/history";

export type TripsResponse = TripSummary[];

// Trips, newest first: my own, or with ?all=1 everyone's for inventory_manager/management/admin (others still get their own).
export async function GET(req: Request) {
  const s = await guard();
  if (s instanceof Response) return s;
  const all = new URL(req.url).searchParams.get("all") === "1";
  return Response.json((await findTrips(s, { all })) satisfies TripsResponse);
}
