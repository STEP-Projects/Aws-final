import { guard } from "@/lib/auth";
import { findTrip, type TripDetail } from "@/lib/history";

export type TripResponse = TripDetail;

// One Trip with what became of each Item: own Trips only, except for roles that see everything.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const s = await guard();
  if (s instanceof Response) return s;
  const raw = (await params).id;
  const trip = /^\d{1,9}$/.test(raw) ? await findTrip(s, Number(raw)) : null; // int range; anything else is a 404, not a DB error
  if (!trip) return Response.json({ error: "Trip not found" }, { status: 404 });
  return Response.json(trip satisfies TripResponse);
}
