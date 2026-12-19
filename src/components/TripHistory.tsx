"use client";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { Row } from "@/components/ItemRow";
import type { TripsResponse } from "@/app/api/trips/route";
import type { TripResponse } from "@/app/api/trips/[id]/route";
import type { TripHistoryItem, TripSummary } from "@/lib/history";

const day = (d: string) => new Date(d).toLocaleDateString(undefined, { dateStyle: "medium" });
export const items = (n: number) => `${n} ${n === 1 ? "Item" : "Items"}`;

// red: something Missing or written off; yellow: something came back damaged; green: closed and all good. Always with words, never colour alone.
function tripTone(t: TripSummary): [string, string, string] {
  if (t.missing || t.written_off)
    return ["border-red-600", "text-red-700", [t.missing && `${t.missing} Missing`, t.written_off && `${t.written_off} written off`].filter(Boolean).join(" · ")];
  if (t.damaged) return ["border-amber-500", "text-amber-800", `${t.damaged} damaged`];
  if (t.closed_at) return ["border-green-600", "text-green-800", "All good"];
  return ["border-slate-300", "text-slate-600", "Open"];
}

function itemTone(i: TripHistoryItem): [string, string] {
  if (i.outcome === "missing") return ["Missing", "text-red-700 font-medium"];
  if (i.outcome === "written_off") return ["Written off", "text-red-700"];
  if (i.outcome === "out") return ["Not returned", "text-slate-600"];
  return i.condition === "damaged" ? ["Returned damaged", "text-amber-800 font-medium"] : ["Returned good", "text-green-800"];
}

/** Trip list → one Trip with what became of each Item. `all`: everyone's Trips (managers); otherwise the user's own. */
export default function TripHistory({ all = false }: { all?: boolean }) {
  const [trips, setTrips] = useState<TripsResponse | null>(null);
  const [past, setPast] = useState<TripResponse | null>(null);
  const [err, setErr] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const opened = useRef<number | null>(null);

  useEffect(() => {
    api<TripsResponse>(all ? "/api/trips?all=1" : "/api/trips").then(setTrips).catch((e) => setErr(`Could not load history: ${e.message}`));
  }, [all]);
  // the tapped button is gone: move focus to what replaced it, and back to that Trip's button on the way back
  useEffect(() => {
    if (past) heading.current?.focus();
    else if (opened.current !== null) list.current?.querySelector<HTMLButtonElement>(`[data-trip="${opened.current}"]`)?.focus();
  }, [past]);

  function open(id: number) {
    setErr("");
    opened.current = id;
    api<TripResponse>(`/api/trips/${id}`).then(setPast).catch((e) => setErr(`Could not load the Trip: ${e.message}`));
  }

  const alert = err && <p role="alert" className="p-3 rounded text-sm bg-red-100 text-red-800">{err}</p>;
  if (!trips) return alert || <p className="text-slate-500">Loading…</p>;

  if (past) return (
    <section className="space-y-2">
      <button type="button" onClick={() => setPast(null)} className="min-h-11 text-sm underline">← All Trips</button>
      <h2 ref={heading} tabIndex={-1} className="text-lg font-semibold outline-none">{past.destination}</h2>
      <p className="text-sm text-slate-600">{all && `${past.employee} · `}Out {day(past.out_at)} · due {day(past.due_at)} · {past.closed_at ? `closed ${day(past.closed_at)}` : "open"}</p>
      <ul className="bg-white rounded-lg divide-y divide-slate-200 divide-slate-200">
        {past.items.map((i) => {
          const [label, cls] = itemTone(i);
          return (
            <Row key={i.barcode} name={i.name} barcode={i.barcode} photo={i.photo_url}>
              <span className={`text-right text-sm ${cls}`}>{label}{i.outcome === "written_off" && i.notes && <span className="block text-xs">{i.notes}</span>}</span>
            </Row>
          );
        })}
      </ul>
    </section>
  );

  if (trips.length === 0) return <p className="text-slate-500">No Trips yet.</p>;
  return (
    <>
    {alert}
    <ul ref={list} className="space-y-2">
      {trips.map((t) => {
        const [border, cls, label] = tripTone(t);
        return (
          <li key={t.id}>
            <button type="button" data-trip={t.id} onClick={() => open(t.id)} className={`w-full min-h-11 rounded-lg border-l-4 bg-white px-3 py-2 text-left flex items-center gap-3 ${border}`}>
              <span className="flex-1 min-w-0">
                <span className="font-medium">{t.destination}</span>
                <span className="block text-xs text-slate-500">{all && `${t.employee} · `}{day(t.out_at)}{t.closed_at ? ` – ${day(t.closed_at)}` : " · open"} · {items(t.items)}</span>
              </span>
              <span className={`text-sm text-right ${cls}`}>{label}</span>
              <span aria-hidden="true" className="text-slate-400">›</span>
            </button>
          </li>
        );
      })}
    </ul>
    </>
  );
}
