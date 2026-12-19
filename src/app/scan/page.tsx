"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { api, logout, useMe } from "@/lib/api";
import Scanner from "@/components/Scanner";
import type { Item } from "@/lib/items";
import type { CheckOutRejection, CheckOutResponse, OpenTripsResponse } from "@/app/api/checkout/route";
import type { TripsResponse } from "@/app/api/trips/route";
import type { TripResponse } from "@/app/api/trips/[id]/route";
import type { ReportMissingResponse } from "@/app/api/missing/route";
import type { TripOutcome } from "@/lib/history";
import type { ReturnResponse } from "@/app/api/checkin/route";
import type { VerifyResponse } from "@/app/api/verify/route";

type Tab = "scan" | "stock" | "mine" | "history";
// The step follows the employee's open Trip: Check out -> (add forgotten Items) -> Verify -> Return. No going back.
type Step = "out" | "add" | "verify" | "in";

const TABS: [Tab, string][] = [["scan", "Scan"], ["stock", "Stock"], ["mine", "My items"], ["history", "History"]];
const OUTCOME: Record<TripOutcome, [string, string]> = { returned: ["Returned", "text-green-800"], written_off: ["Written off", "text-slate-600"], missing: ["Missing", "text-red-700"], out: ["Not returned", "text-slate-600"] };
const items = (n: number) => `${n} ${n === 1 ? "Item" : "Items"}`;
const day = (d: string) => new Date(d).toLocaleDateString(undefined, { dateStyle: "medium" });

function Thumb({ photo }: { photo: string | null }) {
  return photo ? ( // eslint-disable-next-line @next/next/no-img-element
    <img src={photo} alt="" loading="lazy" className="size-12 shrink-0 rounded object-cover bg-slate-100" />
  ) : <div className="size-12 shrink-0 rounded bg-slate-100" />;
}

function Row({ name, barcode, photo, children }: { name: string; barcode: string; photo: string | null; children?: ReactNode }) {
  return (
    <li className="flex items-center gap-3 px-3 py-2">
      <Thumb photo={photo} />
      <span className="flex-1 min-w-0">{name}<span className="block font-mono text-xs text-slate-500">{barcode}</span></span>
      {children}
    </li>
  );
}

export default function Scan() {
  const me = useMe();
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("scan");
  const [adding, setAdding] = useState<number | null>(null); // id of the Trip being added to, so a new Trip starts at Verify
  const [list, setList] = useState<Item[]>([]); // Check out / add: scanned Items
  const [codes, setCodes] = useState<string[]>([]); // Verify / Return: scanned barcodes of the Trip
  const [trips, setTrips] = useState<OpenTripsResponse | null>(null); // null until loaded
  const [history, setHistory] = useState<TripsResponse | null>(null);
  const [past, setPast] = useState<TripResponse | null>(null); // the Trip opened from History
  const pastHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (past) pastHeading.current?.focus(); }, [past]); // the tapped button is gone: move focus to what replaced it
  const [stock, setStock] = useState<Item[] | null>(null);
  const [search, setSearch] = useState("");
  const [cat, setCat] = useState(""); // "" = every Category
  const [dest, setDest] = useState("");
  const [due, setDue] = useState("");
  const [cond, setCond] = useState("good");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const trip = trips?.[0];
  const step: Step | null = !trips ? null : !trip ? "out" : !trip.verified ? (adding === trip.id ? "add" : "verify") : "in";

  const loadTrips = () =>
    api<OpenTripsResponse>("/api/checkout").then((t) => {
      // the step moved on (e.g. on another device): scans made for the old step must not count for the new one
      if (t[0]?.id !== trip?.id || t[0]?.verified !== trip?.verified) { setList([]); setCodes([]); }
      setTrips(t);
      return t;
    }).catch((e) => { setMsg({ ok: false, text: `Could not load your Trip: ${e.message}. Check your connection and reload the page.` }); return null; });
  // load once, when the user is known; later loads come from submit and the My items tab
  useEffect(() => { if (me) loadTrips(); }, [me]); // eslint-disable-line react-hooks/exhaustive-deps

  function show(t: Tab) {
    setTab(t);
    setMsg(null);
    if (t === "mine") loadTrips();
    if (t === "stock") api<Item[]>("/api/items").then(setStock).catch((e) => setMsg({ ok: false, text: `Could not load stock: ${e.message}` }));
    if (t === "history") { setPast(null); api<TripsResponse>("/api/trips").then(setHistory).catch((e) => setMsg({ ok: false, text: `Could not load history: ${e.message}` })); }
  }

  function openPast(id: number) {
    setMsg(null);
    api<TripResponse>(`/api/trips/${id}`).then(setPast).catch((e) => setMsg({ ok: false, text: `Could not load the Trip: ${e.message}` }));
  }

  // Return is over but some Items did not come back: they become Missing, so a manager sees them
  async function reportNotBack(n: number) {
    if (!confirm(`Report ${items(n)} you did not bring back as Missing? The Trip stays open until they turn up or a manager writes them off after compensation.`)) return;
    setBusy(true);
    try {
      const r = await api<ReportMissingResponse>("/api/missing", { trip_id: trip!.id });
      setMsg(r.missing.length
        ? { ok: false, text: `Reported Missing: ${r.missing.join(", ")}. Scan them here if they turn up.` }
        : { ok: true, text: "Nothing left to report: every Item is back or already Missing." });
      await loadTrips();
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); loadTrips(); } finally { setBusy(false); }
  }

  function setAddingMode(on: boolean) { setAdding(on ? trip!.id : null); setList([]); setMsg(null); }

  async function onScan(code: string) {
    setMsg(null);
    if (step === "verify" || step === "in") {
      if (!trip?.items.some((i) => i.barcode === code)) return setMsg({ ok: false, text: `${code} is not on this Trip` });
      return setCodes((c) => (c.includes(code) ? c : [...c, code]));
    }
    try {
      const it = await api<Item>(`/api/items/${encodeURIComponent(code)}`);
      if (it.status !== "available") return setMsg({ ok: false, text: `${it.name} (${code}) is ${it.status.replace("_", " ")}` });
      setList((l) => (l.some((x) => x.barcode === code) ? l : [...l, it]));
    } catch (e) { setMsg({ ok: false, text: `${code}: ${(e as Error).message}` }); }
  }

  async function submit() {
    const unscanned = trip ? trip.items.length - codes.length : 0;
    if (step === "verify" && unscanned > 0 && !confirm(`${unscanned} Items not scanned will be marked Missing. Finish Verify?`)) return;
    setMsg(null);
    setBusy(true);
    try {
      if (step === "out") {
        const r = await api<CheckOutResponse>("/api/checkout", { barcodes: list.map((i) => i.barcode), destination: dest, due_at: new Date(due).toISOString() });
        setMsg({ ok: true, text: `${r.count} items checked out to ${dest}. At the event, Verify them.` });
        setDest(""); setDue("");
      } else if (step === "add") {
        const r = await api<CheckOutResponse>("/api/checkout", { trip_id: trip!.id, barcodes: list.map((i) => i.barcode) });
        setMsg({ ok: true, text: `${r.count} items added to the Trip` });
        setAdding(null);
      } else if (step === "verify") {
        const r = await api<VerifyResponse>("/api/verify", { trip_id: trip!.id, barcodes: codes });
        setMsg(r.missing.length
          ? { ok: false, text: `MISSING ${r.missing.length}: ${r.missing.map((m) => m.name + " " + m.barcode).join(", ")}. Next: Return at the office.` }
          : { ok: true, text: `All ${r.found} items accounted for. Next: Return at the office.` });
      } else {
        const r = await api<ReturnResponse>("/api/checkin", { barcodes: codes, condition: cond });
        setList([]); setCodes([]);
        const fresh = await loadTrips();
        if (!fresh) return; // loadTrips already shows the error; don't claim the Trip closed
        const left = fresh.find((t) => t.id === trip!.id)?.items.length ?? 0;
        setMsg({ ok: true, text: left ? `${r.returned} items returned, ${left} still out` : `All items returned. Trip closed.` });
        return;
      }
      setList([]); setCodes([]);
      await loadTrips();
    } catch (e) {
      const d = (e as { data?: CheckOutRejection }).data;
      setMsg({ ok: false, text: [(e as Error).message, ...(d?.unavailable ?? []), ...(d?.unknown ?? [])].join(" ") });
      loadTrips(); // a 409/404 usually means the Trip changed elsewhere: show its real step
    } finally {
      setBusy(false);
    }
  }

  const canSubmit = step === "out" ? list.length > 0 && !!dest.trim() && !!due : step === "add" ? list.length > 0 : step === "verify" || codes.length > 0;
  const outCount = trips?.reduce((n, t) => n + t.items.length, 0) ?? 0;
  // Stock: Items by Category, then by kind, so an employee sees how many are free and who has the rest. Lost Items don't count.
  const usable = (stock ?? []).filter((i) => i.status !== "lost");
  const cats = [...new Set(usable.map((i) => i.category))].sort();
  const needle = search.trim().toLowerCase();
  const byCat = new Map<string, Map<string, Item[]>>();
  for (const i of usable) {
    if (cat && i.category !== cat) continue;
    if (needle && ![i.name, i.barcode, i.holder ?? ""].some((f) => f.toLowerCase().includes(needle))) continue;
    const kinds = byCat.get(i.category) ?? byCat.set(i.category, new Map()).get(i.category)!;
    kinds.set(i.name, [...(kinds.get(i.name) ?? []), i]);
  }

  return (
    <main className="max-w-md mx-auto p-4 pb-28 space-y-3">
      <header className="flex justify-between items-center">
        <h1 className="font-semibold">Hi {me?.name ?? "…"}</h1>
        <button onClick={() => logout(router)} className="py-2 text-sm text-slate-600 underline">Sign out</button>
      </header>

      {(tab === "history" ? history : tab === "stock" ? stock : trips) === null && !msg && <p className="text-slate-500">Loading…</p>}

      {tab === "scan" && step && (
        <>
          <section className="space-y-1">
            <h2 className="text-lg font-semibold">
              {step === "out" ? "Check out" : step === "add" ? "Add forgotten Items" : step === "verify" ? "Verify" : "Return"}
              {trip && <span className="font-normal text-slate-600"> · {trip.destination}</span>}
            </h2>
            <p className="text-sm text-slate-600">
              {step === "out" ? "Scan the Items you are taking."
                : step === "add" ? "Scan Items you forgot at Check out. They join this Trip."
                : step === "verify" ? "At the event, scan every Item you have. Unscanned Items are marked Missing."
                : "Back at the office, scan each Item you bring back. The Trip closes when all are returned."}
            </p>
            {step === "verify" && <button type="button" onClick={() => setAddingMode(true)} className="min-h-11 text-sm underline">Forgot something? Add Items to this Trip</button>}
            {step === "add" && <button type="button" onClick={() => setAddingMode(false)} className="min-h-11 text-sm underline">Back to Verify</button>}
          </section>

          <Scanner key={step} onScan={onScan} />

          {step === "verify" || step === "in" ? (
            <ul className="bg-white rounded-lg divide-y">
              {trip?.items.map((i) => (
                <Row key={i.barcode} name={i.name} barcode={i.barcode} photo={i.photo_url}>
                  {codes.includes(i.barcode) ? <span className="font-medium text-green-800">✓ Scanned</span>
                    : <span className={i.status === "missing" ? "text-red-700" : "text-slate-500"}>{i.status === "missing" ? "Missing" : "Not yet"}</span>}
                </Row>
              ))}
            </ul>
          ) : (
            <ul className="bg-white rounded-lg divide-y">
              {list.length === 0 && <li className="px-3 py-2 text-slate-500">Scan items to add them</li>}
              {list.map((i) => (
                <Row key={i.barcode} name={i.name} barcode={i.barcode} photo={i.photo_url}>
                  <button type="button" onClick={() => setList((l) => l.filter((x) => x.barcode !== i.barcode))} aria-label={`Remove ${i.barcode}`} className="-my-2 -mr-3 size-11 grid place-items-center text-slate-500">✕</button>
                </Row>
              ))}
            </ul>
          )}

          {step === "out" && (
            <div className="space-y-2">
              <label htmlFor="dest" className="block text-sm text-slate-600">Destination / event location</label>
              <input id="dest" value={dest} onChange={(e) => setDest(e.target.value)} autoComplete="off" className="w-full border rounded px-3 py-2" />
              <label className="block text-sm text-slate-600">Return by
                <input type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} className="w-full border rounded px-3 py-2" />
              </label>
            </div>
          )}
          {step === "in" && (
            <div>
              <label htmlFor="cond" className="block text-sm text-slate-600">Condition</label>
              <select id="cond" value={cond} onChange={(e) => setCond(e.target.value)} className="w-full border rounded px-3 py-2 bg-white">
                <option value="good">Good</option><option value="damaged">Damaged</option>
              </select>
            </div>
          )}
          {step === "in" && trip!.items.some((i) => i.status === "missing") && (
            <p className="text-sm text-red-800">Missing Items keep this Trip open until they turn up and are scanned here, or a manager writes them off after you pay compensation.</p>
          )}
        </>
      )}

      {tab === "stock" && stock && (
        <>
          <label htmlFor="stock-search" className="sr-only">Search Items</label>
          <input id="stock-search" type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, barcode or who has it" autoComplete="off" className="w-full border rounded px-3 py-2" />
          <div role="group" aria-label="Category" className="flex gap-2 overflow-x-auto pb-1">
            {["", ...cats].map((c) => (
              <button key={c || "all"} type="button" aria-pressed={cat === c} onClick={() => setCat(c)}
                className={`min-h-11 shrink-0 rounded-full border px-4 text-sm ${cat === c ? "bg-slate-800 text-white border-slate-800" : "bg-white"}`}>{c || "All"}</button>
            ))}
          </div>
          {byCat.size === 0 && <p className="text-slate-500">No Items match.</p>}
          {[...byCat].sort(([a], [b]) => a.localeCompare(b)).map(([c, kinds]) => (
            <section key={c} className="space-y-1">
              <h2 className="font-semibold">{c}</h2>
              <ul className="bg-white rounded-lg divide-y">
                {[...kinds].sort(([a], [b]) => a.localeCompare(b)).map(([name, items]) => {
                  const free = items.filter((i) => i.status === "available").length;
                  return (
                    <li key={name} className="px-3 py-2">
                      <div className="flex items-center gap-3">
                        <Thumb photo={items.find((i) => i.photo_url)?.photo_url ?? null} />
                        <span className="flex-1 min-w-0">{name}</span>
                        <span className={`whitespace-nowrap font-medium ${free ? "text-green-800" : "text-red-700"}`}>{free} of {items.length} available</span>
                      </div>
                      <ul className="mt-1 pl-15 text-xs text-slate-600">
                        {items.filter((i) => i.status !== "available").map((i) => (
                          <li key={i.barcode}>
                            <span className="font-mono">{i.barcode}</span> · <span className={i.status === "missing" ? "text-red-700" : ""}>{i.status === "missing" ? "Missing" : "Out"}</span> · {i.holder} · {i.destination}
                            {i.due_at && <span className={i.overdue ? "text-red-700" : ""}> · back by {new Date(i.due_at).toLocaleDateString()}</span>}
                          </li>
                        ))}
                      </ul>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </>
      )}

      {tab === "mine" && (
        trips?.length === 0 ? <p className="text-slate-500">You have nothing checked out.</p> : trips?.map((t) => (
          <section key={t.id} className="space-y-2">
            <h2 className="font-semibold">{t.destination}</h2>
            <p className={`text-sm ${new Date(t.due_at) < new Date() ? "text-red-700 font-medium" : "text-slate-600"}`}>
              Return by {new Date(t.due_at).toLocaleString()} · {t.verified ? "Verified, waiting for Return" : "Not verified yet"}
            </p>
            <ul className="bg-white rounded-lg divide-y">
              {t.items.map((i) => (
                <Row key={i.barcode} name={i.name} barcode={i.barcode} photo={i.photo_url}>
                  <span className={i.status === "missing" ? "text-red-700 font-medium" : "text-slate-600"}>{i.status === "missing" ? "Missing" : "Not returned"}</span>
                </Row>
              ))}
            </ul>
          </section>
        ))
      )}

      {tab === "history" && past && (
        <section className="space-y-2">
          <button type="button" onClick={() => setPast(null)} className="min-h-11 text-sm underline">← All Trips</button>
          <h2 ref={pastHeading} tabIndex={-1} className="text-lg font-semibold outline-none">{past.destination}</h2>
          <p className="text-sm text-slate-600">Out {day(past.out_at)} · due {day(past.due_at)} · {past.closed_at ? `closed ${day(past.closed_at)}` : "open"}</p>
          <ul className="bg-white rounded-lg divide-y">
            {past.items.map((i) => (
              <Row key={i.barcode} name={i.name} barcode={i.barcode} photo={i.photo_url}>
                <span className={`text-right text-sm ${OUTCOME[i.outcome][1]}`}>
                  {OUTCOME[i.outcome][0]}{i.condition === "damaged" && " (damaged)"}
                  {i.outcome === "written_off" && i.notes && <span className="block text-xs">{i.notes}</span>}
                </span>
              </Row>
            ))}
          </ul>
        </section>
      )}
      {tab === "history" && !past && history && (
        history.length === 0 ? <p className="text-slate-500">No Trips yet.</p> : (
          <ul className="bg-white rounded-lg divide-y">
            {history.map((t) => (
              <li key={t.id}>
                <button type="button" onClick={() => openPast(t.id)} className="w-full min-h-11 px-3 py-2 text-left flex items-center gap-3">
                  <span className="flex-1 min-w-0">
                    <span className="font-medium">{t.destination}</span>
                    <span className="block text-xs text-slate-500">{day(t.out_at)}{t.closed_at ? ` – ${day(t.closed_at)}` : " · open"} · {items(t.items)}</span>
                  </span>
                  {t.missing > 0 && <span className="text-sm text-red-700">{t.missing} Missing</span>}
                  {t.written_off > 0 && <span className="text-sm text-slate-600">{t.written_off} written off</span>}
                  <span aria-hidden="true" className="text-slate-400">›</span>
                </button>
              </li>
            ))}
          </ul>
        )
      )}

      {msg && <p role="status" className={`p-3 rounded text-sm ${msg.ok ? "bg-green-100 text-green-800" : "bg-red-100 text-red-800"}`}>{msg.text}</p>}
      {tab === "scan" && step && (
        <button type="button" disabled={!canSubmit || busy} onClick={submit} className="w-full py-3 rounded-lg bg-slate-800 text-white disabled:opacity-40">
          {step === "out" ? "Check out" : step === "add" ? "Add to Trip" : step === "verify" ? "Finish verification" : "Confirm return"}
        </button>
      )}
      {tab === "scan" && step === "in" && codes.length === 0 && (() => {
        const notBack = trip!.items.filter((i) => i.status === "checked_out").length;
        return notBack > 0 && (
          <button type="button" disabled={busy} onClick={() => reportNotBack(notBack)} className="w-full min-h-11 rounded-lg border border-red-700 text-red-800 disabled:opacity-40">
            Not brought back: report {items(notBack)} as Missing
          </button>
        );
      })()}

      <nav aria-label="Sections" className="fixed bottom-0 inset-x-0 bg-white border-t pb-[env(safe-area-inset-bottom)]">
        <div className="max-w-md mx-auto grid grid-cols-4">
          {TABS.map(([t, label]) => (
            <button key={t} type="button" aria-current={tab === t ? "page" : undefined} onClick={() => show(t)}
              className={`h-14 text-sm ${tab === t ? "font-semibold text-slate-900 border-t-2 border-slate-800 -mt-px" : "text-slate-600"}`}>
              {label}{t === "mine" && outCount > 0 && <span className="ml-1 rounded-full bg-slate-800 px-1.5 text-xs text-white">{outCount}</span>}
            </button>
          ))}
        </div>
      </nav>
    </main>
  );
}
