"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

export type Me = { id: number; name: string; role: "employee" | "inventory_manager" | "admin" | "management" };

// API payloads are shaped by the server routes; typed loosely on purpose.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Row = Record<string, any>;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function api<T = any>(path: string, body?: unknown): Promise<T> {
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

export async function logout(router: ReturnType<typeof useRouter>) {
  await api("/api/auth/logout", {});
  router.replace("/login");
}
