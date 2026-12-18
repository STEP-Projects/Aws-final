"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useMe } from "@/lib/api";

export default function Home() {
  const me = useMe();
  const router = useRouter();
  useEffect(() => {
    if (me) router.replace(me.role === "employee" ? "/scan" : "/admin");
  }, [me, router]);
  return <p className="p-6 text-slate-500">Loading…</p>;
}
