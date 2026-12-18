"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";

export default function Login() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    try {
      const me = await api("/api/auth/login", { email, password });
      router.replace(me.role === "employee" ? "/scan" : "/admin");
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  return (
    <main className="min-h-screen grid place-items-center p-4">
      <form onSubmit={submit} className="w-full max-w-sm space-y-3 bg-white p-6 rounded-xl shadow">
        <h1 className="text-xl font-semibold">Asset Tracker</h1>
        <input type="email" required placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} className="w-full border rounded px-3 py-2" />
        <input type="password" required placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} className="w-full border rounded px-3 py-2" />
        {err && <p className="text-sm text-red-600">{err}</p>}
        <button className="w-full py-2 rounded bg-slate-800 text-white">Sign in</button>
      </form>
    </main>
  );
}
