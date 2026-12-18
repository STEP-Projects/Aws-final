import { z } from "zod";
import { guard } from "@/lib/auth";
import { verify, type VerifyResult } from "@/lib/trips";

export type VerifyResponse = Omit<Extract<VerifyResult, { ok: true }>, "ok">;

const Body = z.object({ trip_id: z.number().int(), barcodes: z.array(z.string()).max(200) });

// Run at the event location: every item of the trip that was not scanned is flagged missing.
export async function POST(req: Request) {
  const s = await guard("employee", "inventory_manager");
  if (s instanceof Response) return s;
  const p = Body.safeParse(await req.json().catch(() => null));
  if (!p.success) return Response.json({ error: "trip_id and barcodes required" }, { status: 400 });
  const r = await verify(s.id, p.data.trip_id, p.data.barcodes);
  if (!r.ok) return Response.json({ error: "Open trip not found" }, { status: 404 });
  return Response.json({ found: r.found, missing: r.missing, unexpected: r.unexpected } satisfies VerifyResponse);
}
