import { guard } from "@/lib/auth";

export async function GET() {
  const s = await guard();
  return s instanceof Response ? s : Response.json(s);
}
