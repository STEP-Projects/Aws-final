import { z } from "zod";
import { guard } from "@/lib/auth";
import { addItems, findItems, photoKeysProblem, type AddedItem } from "@/lib/items";
import { s3Enabled } from "@/lib/s3";

export async function GET(req: Request) {
  const s = await guard();
  if (s instanceof Response) return s;
  const status = new URL(req.url).searchParams.get("status") ?? undefined;
  return Response.json(await findItems({ status }));
}

const PhotoKey = z.string().regex(/^items\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
const Body = z.object({
  name: z.string().trim().min(1).max(80),
  // typed by the manager: an existing Category (any letter case) or a new one, created on the spot
  category: z.string().trim().min(1).max(60),
  quantity: z.number().int().min(1).max(50).default(1),
  // one photo per unit, in unit order; only keys that /api/upload handed out (items/<uuid>), never another object in the bucket
  photo_keys: z.array(PhotoKey).max(50).default([]),
});

export type AddItemsResponse = AddedItem[];

export async function POST(req: Request) {
  const s = await guard("inventory_manager");
  if (s instanceof Response) return s;
  const p = Body.safeParse(await req.json().catch(() => null));
  if (!p.success) return Response.json({ error: "Invalid item" }, { status: 400 });
  const { name, category, quantity, photo_keys } = p.data;
  // photos are required wherever photo storage is on; a server without S3 can still add Items
  const problem = photoKeysProblem(quantity, photo_keys, s3Enabled());
  if (problem) return Response.json({ error: problem }, { status: 400 });
  const rows = await addItems({ name, category, photoKeys: Array.from({ length: quantity }, (_, i) => photo_keys[i] ?? null) });
  return Response.json(rows satisfies AddItemsResponse, { status: 201 });
}
