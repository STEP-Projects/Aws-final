import { guard } from "@/lib/auth";
import { findMovements } from "@/lib/history";

export type { HistoryEntry } from "@/lib/history";

// Employees get only their own Movements; ?mine=1 limits anyone to their own.
export async function GET(req: Request) {
  const s = await guard();
  if (s instanceof Response) return s;
  const q = new URL(req.url).searchParams;
  return Response.json(await findMovements(s, { barcode: q.get("barcode"), mine: q.get("mine") === "1" }));
}
