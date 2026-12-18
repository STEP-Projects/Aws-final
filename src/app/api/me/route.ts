import { guard, type Session } from "@/lib/auth";

export type MeResponse = Session;

export async function GET() {
  const s = await guard();
  return s instanceof Response ? s : Response.json(s satisfies MeResponse);
}
