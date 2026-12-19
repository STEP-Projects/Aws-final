import { guard } from "@/lib/auth";
import { findTrips, type TripSummary } from "@/lib/history";

export type TripsResponse = TripSummary[];

// The signed-in user's own Trips, newest first (History on the scan screen).
export async function GET() {
  const s = await guard();
  if (s instanceof Response) return s;
  return Response.json((await findTrips(s.id)) satisfies TripsResponse);
}
