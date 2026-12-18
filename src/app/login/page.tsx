"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api, type Me } from "@/lib/api";

export default function Login() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    try {
      const me = await api<Me>("/api/auth/login", { email, password });
      router.replace(me.role === "employee" ? "/scan" : "/admin");
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  return (
    <main className="min-h-screen grid place-items-center p-4">
      <form onSubmit={submit} className="w-full max-w-sm space-y-3 bg-white p-6 rounded-xl shadow">
        <h1 className="text-xl font-semibold">Asset Tracker</h1>
        <label htmlFor="email" className="block text-sm">Email</label>
        <input id="email" name="email" type="email" autoComplete="username" spellCheck={false} required value={email} onChange={(e) => setEmail(e.target.value)} className="w-full border rounded px-3 py-2" />
        <label htmlFor="password" className="block text-sm">Password</label>
        <input id="password" name="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} className="w-full border rounded px-3 py-2" />
        {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
        <button type="submit" className="w-full py-2 rounded bg-slate-800 text-white">Sign in</button>
      </form>
    </main>
  );
}
