import { guard } from "@/lib/auth";
import { findItems } from "@/lib/items";

export async function GET(_req: Request, { params }: { params: Promise<{ barcode: string }> }) {
  const s = await guard();
  if (s instanceof Response) return s;
  const [item] = await findItems({ barcode: (await params).barcode });
  if (!item) return Response.json({ error: "Unknown barcode" }, { status: 404 });
  return Response.json(item);
}
