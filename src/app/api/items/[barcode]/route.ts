import { z } from "zod";
import { guard } from "@/lib/auth";
import { deleteItem, findItems } from "@/lib/items";

export async function GET(_req: Request, { params }: { params: Promise<{ barcode: string }> }) {
  const s = await guard();
  if (s instanceof Response) return s;
  const [item] = await findItems({ barcode: (await params).barcode });
  if (!item) return Response.json({ error: "Unknown barcode" }, { status: 404 });
  return Response.json(item);
}

// { deleted: true }: delete the Item, keeping its history (managers and admins)
export async function POST(req: Request, { params }: { params: Promise<{ barcode: string }> }) {
  const s = await guard("inventory_manager");
  if (s instanceof Response) return s;
  if (!z.object({ deleted: z.literal(true) }).safeParse(await req.json().catch(() => null)).success)
    return Response.json({ error: "deleted: true required" }, { status: 400 });
  const r = await deleteItem((await params).barcode);
  if (r === "in_use") return Response.json({ error: "Only an Available or written-off Item can be deleted: Return it first" }, { status: 409 });
  if (r === "not_found") return Response.json({ error: "Unknown barcode" }, { status: 404 });
  return Response.json({ deleted: true });
}
