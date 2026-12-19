import { z } from "zod";
import { guard } from "@/lib/auth";
import { writeOff, type WriteOffResult } from "@/lib/trips";

export type WriteOffResponse = Omit<Extract<WriteOffResult, { ok: true }>, "ok">;

const Body = z.object({ barcode: z.string().min(1).max(40), notes: z.string().trim().min(1).max(500) });

// Write off a Missing Item once the employee has paid compensation; notes say what was paid.
export async function POST(req: Request) {
  const s = await guard("inventory_manager");
  if (s instanceof Response) return s;
  const p = Body.safeParse(await req.json().catch(() => null));
  if (!p.success) return Response.json({ error: "Barcode and a compensation note required" }, { status: 400 });
  const r = await writeOff(s.id, p.data.barcode, p.data.notes);
  if (!r.ok) return Response.json({ error: "Not a Missing Item" }, { status: 404 });
  return Response.json({ trip_closed: r.trip_closed } satisfies WriteOffResponse);
}
