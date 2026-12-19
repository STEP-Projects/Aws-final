import { z } from "zod";
import { guard } from "@/lib/auth";
import { reportMissing, type ReportMissingResult } from "@/lib/trips";

export type ReportMissingResponse = Omit<Extract<ReportMissingResult, { ok: true }>, "ok">;

const Body = z.object({ trip_id: z.number().int() });

// End of Return: the employee reports the Items of their Trip they did not bring back; they become Missing.
export async function POST(req: Request) {
  const s = await guard("employee", "inventory_manager");
  if (s instanceof Response) return s;
  const p = Body.safeParse(await req.json().catch(() => null));
  if (!p.success) return Response.json({ error: "trip_id required" }, { status: 400 });
  const r = await reportMissing(s.id, p.data.trip_id);
  if (!r.ok) return Response.json({ error: "No open, verified Trip of yours with that id" }, { status: 404 });
  return Response.json({ missing: r.missing } satisfies ReportMissingResponse);
}
