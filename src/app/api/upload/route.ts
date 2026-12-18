import { z } from "zod";
import { guard } from "@/lib/auth";
import { putUrl, s3Enabled } from "@/lib/s3";

export type UploadResponse = { key: string; url: string };

// Returns a presigned PUT url; the browser uploads straight to S3, then sends `key` as photo_key when creating the item.
export async function POST(req: Request) {
  const s = await guard("inventory_manager");
  if (s instanceof Response) return s;
  if (!s3Enabled()) return Response.json({ error: "S3_BUCKET not configured" }, { status: 501 });
  const p = z.object({ contentType: z.enum(["image/jpeg", "image/png", "image/webp"]) }).safeParse(await req.json().catch(() => null));
  if (!p.success) return Response.json({ error: "Only jpeg/png/webp" }, { status: 400 });
  const key = `items/${crypto.randomUUID()}`;
  return Response.json({ key, url: await putUrl(key, p.data.contentType) } satisfies UploadResponse);
}
