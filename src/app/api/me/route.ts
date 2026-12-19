import { guard, type Session } from "@/lib/auth";
import { isRestricted } from "@/lib/users";

// restricted is read fresh from the database (not the session), so a restriction shows at once
export type MeResponse = Session & { restricted: boolean };

export async function GET() {
  const s = await guard();
  if (s instanceof Response) return s;
  return Response.json({ ...s, restricted: await isRestricted(s.id) } satisfies MeResponse);
}
