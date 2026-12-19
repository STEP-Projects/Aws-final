import { z } from "zod";
import { guard } from "@/lib/auth";
import { addToTrip, checkOut, openTrips, type CheckOutResult, type OpenTrip } from "@/lib/trips";

export type OpenTripsResponse = OpenTrip[];
export type CheckOutResponse = Omit<Extract<CheckOutResult, { ok: true }>, "ok">;
export type CheckOutRejection = { error: string } & Partial<Omit<Extract<CheckOutResult, { reason: "items" }>, "ok" | "reason">>;

// Open trips of the signed-in employee, with the items still out (used by the scan screen).
export async function GET() {
  const s = await guard();
  if (s instanceof Response) return s;
  return Response.json((await openTrips(s.id)) satisfies OpenTripsResponse);
}

const Barcodes = z.array(z.string()).min(1).max(100);
// trip_id given: add forgotten Items to that open Trip; otherwise start a new Trip
const Body = z.union([
  z.object({ barcodes: Barcodes, trip_id: z.number().int() }),
  z.object({
    barcodes: Barcodes,
    destination: z.string().trim().min(1).max(120),
    due_at: z.string().datetime({ offset: true }),
  }),
]);

const REJECTED = {
  trip_open: [409, "Finish your open Trip first: Verify, then Return"],
  no_trip: [404, "Open trip not found"],
  verified: [409, "This Trip is already verified: Items can only be added before Verify"],
  restricted: [403, "A manager has restricted you from checking out. Verify and Return still work."],
} as const;

export async function POST(req: Request) {
  const s = await guard("employee", "inventory_manager");
  if (s instanceof Response) return s;
  const p = Body.safeParse(await req.json().catch(() => null));
  if (!p.success) return Response.json({ error: "Items plus a destination and due date, or a trip_id, required" }, { status: 400 });
  const d = p.data;
  const r = "trip_id" in d ? await addToTrip(s.id, d.trip_id, d.barcodes) : await checkOut(s.id, d);
  if (r.ok) return Response.json({ trip_id: r.trip_id, count: r.count } satisfies CheckOutResponse, { status: "trip_id" in d ? 200 : 201 });
  if (r.reason === "items")
    return Response.json({ error: "Some items cannot be checked out", unknown: r.unknown, unavailable: r.unavailable } satisfies CheckOutRejection, { status: 409 });
  const [status, error] = REJECTED[r.reason];
  return Response.json({ error } satisfies CheckOutRejection, { status });
}
