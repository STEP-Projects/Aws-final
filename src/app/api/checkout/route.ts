import { z } from "zod";
import { guard } from "@/lib/auth";
import { checkOut, openTrips, type CheckOutResult, type OpenTrip } from "@/lib/trips";

export type OpenTripsResponse = OpenTrip[];
export type CheckOutResponse = Omit<Extract<CheckOutResult, { ok: true }>, "ok">;
export type CheckOutRejection = Omit<Extract<CheckOutResult, { ok: false }>, "ok"> & { error: string };

// Open trips of the signed-in employee, with the items still out (used by the verify screen).
export async function GET() {
  const s = await guard();
  if (s instanceof Response) return s;
  return Response.json((await openTrips(s.id)) satisfies OpenTripsResponse);
}

const Body = z.object({
  barcodes: z.array(z.string()).min(1).max(100),
  destination: z.string().trim().min(1).max(120),
  due_at: z.string().datetime({ offset: true }),
});

export async function POST(req: Request) {
  const s = await guard("employee", "inventory_manager");
  if (s instanceof Response) return s;
  const p = Body.safeParse(await req.json().catch(() => null));
  if (!p.success) return Response.json({ error: "Items, destination and due date required" }, { status: 400 });
  const r = await checkOut(s.id, p.data);
  if (!r.ok)
    return Response.json({ error: "Some items cannot be checked out", unknown: r.unknown, unavailable: r.unavailable } satisfies CheckOutRejection, { status: 409 });
  return Response.json({ trip_id: r.trip_id, count: r.count } satisfies CheckOutResponse, { status: 201 });
}
