"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

import type { MeResponse } from "@/app/api/me/route";

// the signed-in user, as /api/me and /api/auth/login return it
export type Me = MeResponse;

// T is the response type the route handler exports; unknown by default so callers must name it.
export async function api<T = unknown>(path: string, body?: unknown): Promise<T> {
  const r = await fetch(path, body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error ?? `Error ${r.status}`), { data: j, status: r.status });
  return j;
}

/** Signed-in user, or redirects to /login. Returns null until known. */
export function useMe() {
  const [me, setMe] = useState<Me | null>(null);
  const router = useRouter();
  useEffect(() => {
    api<Me>("/api/me").then(setMe).catch(() => router.replace("/login"));
  }, [router]);
  return me;
}

/** Asks first (a mis-tap on a phone would lose scans not yet submitted), then signs out. */
export async function logout(router: ReturnType<typeof useRouter>) {
  if (!confirm("Sign out? Anything you scanned but didn't submit is lost.")) return;
  await api("/api/auth/logout", {});
  router.replace("/login");
}
