import { z } from "zod";
import { guard } from "@/lib/auth";
import { returnItems, type ReturnResult } from "@/lib/trips";

export type ReturnResponse = ReturnResult;

const Body = z.object({
  barcodes: z.array(z.string()).min(1).max(200),
  condition: z.enum(["good", "damaged"]).default("good"),
  notes: z.string().max(300).optional(),
});

// Return at the office: scanning an item confirms it is physically back.
export async function POST(req: Request) {
  const s = await guard("employee", "inventory_manager");
  if (s instanceof Response) return s;
  const p = Body.safeParse(await req.json().catch(() => null));
  if (!p.success) return Response.json({ error: "Invalid return" }, { status: 400 });
  return Response.json((await returnItems(s.id, p.data.barcodes, p.data.condition, p.data.notes)) satisfies ReturnResponse);
}
