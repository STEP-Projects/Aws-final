"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api, logout, useMe } from "@/lib/api";
import Scanner from "@/components/Scanner";
import type { Item } from "@/lib/items";
import type { CheckOutRejection, CheckOutResponse, OpenTripsResponse } from "@/app/api/checkout/route";
import type { ReturnResponse } from "@/app/api/checkin/route";
import type { VerifyResponse } from "@/app/api/verify/route";

type Mode = "out" | "verify" | "in";

const TABS: [Mode, string][] = [["out", "Check out"], ["verify", "Verify"], ["in", "Return"]];

export default function Scan() {
  const me = useMe();
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("out");
  const [list, setList] = useState<Item[]>([]); // checkout / return: scanned items with names
  const [codes, setCodes] = useState<string[]>([]); // verify: scanned barcodes
  const [trips, setTrips] = useState<OpenTripsResponse>([]);
  const [tripId, setTripId] = useState<number | null>(null);
  const [dest, setDest] = useState("");
  const [due, setDue] = useState("");
  const [cond, setCond] = useState("good");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const loadTrips = () =>
    api<OpenTripsResponse>("/api/checkout").then((t) => { setTrips(t); setTripId((id) => (t.some((x) => x.id === id) ? id : t[0]?.id ?? null)); })
      .catch((e) => setMsg({ ok: false, text: `Could not load trips: ${e.message}. Check your connection and reload the page.` }));
  useEffect(() => { if (me) loadTrips(); }, [me]);

  function reset(m: Mode) { setMode(m); setList([]); setCodes([]); setMsg(null); }

  async function onScan(code: string) {
    setMsg(null);
    if (mode === "verify") return setCodes((c) => (c.includes(code) ? c : [...c, code]));
    try {
      const it = await api<Item>(`/api/items/${encodeURIComponent(code)}`);
      if (mode === "out" && it.status !== "available") return setMsg({ ok: false, text: `${it.name} (${code}) is ${it.status.replace("_", " ")}` });
      if (mode === "in" && it.status === "available") return setMsg({ ok: false, text: `${it.name} (${code}) is not checked out` });
      setList((l) => (l.some((x) => x.barcode === code) ? l : [...l, it]));
    } catch (e) { setMsg({ ok: false, text: `${code}: ${(e as Error).message}` }); }
  }

  async function submit() {
    setMsg(null);
    try {
      if (mode === "out") {
        const r = await api<CheckOutResponse>("/api/checkout", { barcodes: list.map((i) => i.barcode), destination: dest, due_at: new Date(due).toISOString() });
        setMsg({ ok: true, text: `${r.count} items checked out to ${dest}` }); setList([]); loadTrips();
      } else if (mode === "in") {
        const r = await api<ReturnResponse>("/api/checkin", { barcodes: list.map((i) => i.barcode), condition: cond });
        setMsg({ ok: true, text: `${r.returned} items returned` }); setList([]); loadTrips();
      } else {
        const r = await api<VerifyResponse>("/api/verify", { trip_id: tripId, barcodes: codes });
        setMsg(r.missing.length
          ? { ok: false, text: `MISSING ${r.missing.length}: ${r.missing.map((m) => m.name + " " + m.barcode).join(", ")}` }
          : { ok: true, text: `All ${r.found} items accounted for` });
        loadTrips();
      }
    } catch (e) {
      const d = (e as { data?: Partial<CheckOutRejection> }).data;
      setMsg({ ok: false, text: [(e as Error).message, ...(d?.unavailable ?? []), ...(d?.unknown ?? [])].join(" ") });
    }
  }

  const trip = trips.find((t) => t.id === tripId);
  const canSubmit = mode === "verify" ? !!trip : list.length > 0 && (mode === "in" || (dest.trim() && due));

  return (
    <main className="max-w-md mx-auto p-4 space-y-3">
      <header className="flex justify-between items-center">
        <h1 className="font-semibold">Hi {me?.name ?? "…"}</h1>
        <button onClick={() => logout(router)} className="py-2 text-sm text-slate-600 underline">Sign out</button>
      </header>
      <nav aria-label="Scan mode" className="grid grid-cols-3 gap-1 bg-slate-200 p-1 rounded-lg">
        {TABS.map(([m, label]) => (
          <button key={m} type="button" aria-pressed={mode === m} onClick={() => reset(m)} className={`py-2 rounded-md text-sm ${mode === m ? "bg-white shadow font-medium" : ""}`}>{label}</button>
        ))}
      </nav>

      {mode === "verify" && (
        <div>
        <label htmlFor="trip" className="sr-only">Trip to verify</label>
        <select id="trip" value={tripId ?? ""} onChange={(e) => { setTripId(Number(e.target.value)); setCodes([]); setMsg(null); }} className="w-full border rounded px-3 py-2 bg-white">
          {trips.length === 0 && <option value="">No open trips: check out items first</option>}
          {trips.map((t) => <option key={t.id} value={t.id}>{t.destination} ({t.items.length} items)</option>)}
        </select>
        </div>
      )}

      <Scanner key={mode} onScan={onScan} />

      {mode === "verify" ? (
        <ul className="bg-white rounded-lg divide-y">
          {trip?.items.map((i) => (
            <li key={i.barcode} className="flex justify-between px-3 py-2">
              <span>{i.name} <span className="font-mono whitespace-nowrap text-slate-500 text-xs">{i.barcode}</span></span>
              {codes.includes(i.barcode) ? <span className="font-medium text-green-800">✓ Scanned</span> : <span className="text-slate-500">Not yet</span>}
            </li>
          ))}
        </ul>
      ) : (
        <ul className="bg-white rounded-lg divide-y">
          {list.length === 0 && <li className="px-3 py-2 text-slate-500">Scan items to add them</li>}
          {list.map((i) => (
            <li key={i.barcode} className="flex justify-between px-3 py-2">
              <span>{i.name} <span className="font-mono whitespace-nowrap text-slate-500 text-xs">{i.barcode}</span></span>
              <button type="button" onClick={() => setList((l) => l.filter((x) => x.barcode !== i.barcode))} aria-label={`Remove ${i.barcode}`} className="-my-2 -mr-3 size-11 grid place-items-center text-slate-500">✕</button>
            </li>
          ))}
        </ul>
      )}

      {mode === "out" && (
        <div className="space-y-2">
          <label htmlFor="dest" className="block text-sm text-slate-600">Destination / event location</label>
          <input id="dest" value={dest} onChange={(e) => setDest(e.target.value)} autoComplete="off" className="w-full border rounded px-3 py-2" />
          <label className="block text-sm text-slate-600">Return by
            <input type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} className="w-full border rounded px-3 py-2" />
          </label>
        </div>
      )}
      {mode === "in" && (
        <div>
        <label htmlFor="cond" className="block text-sm text-slate-600">Condition</label>
        <select id="cond" value={cond} onChange={(e) => setCond(e.target.value)} className="w-full border rounded px-3 py-2 bg-white">
          <option value="good">Good</option><option value="damaged">Damaged</option>
        </select>
        </div>
      )}

      {msg && <p role="status" className={`p-3 rounded text-sm ${msg.ok ? "bg-green-100 text-green-800" : "bg-red-100 text-red-800"}`}>{msg.text}</p>}
      <button type="button" disabled={!canSubmit} onClick={submit} className="w-full py-3 rounded-lg bg-slate-800 text-white disabled:opacity-40">
        {mode === "out" ? "Check out" : mode === "in" ? "Confirm return" : "Finish verification"}
      </button>
    </main>
  );
}
