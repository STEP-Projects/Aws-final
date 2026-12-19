"use client";
import { useCallback, useEffect, useId, useState } from "react";
import { useRouter } from "next/navigation";
import { api, logout, useMe } from "@/lib/api";
import type { Item } from "@/lib/items";
import type { Dashboard } from "@/app/api/dashboard/route";
import type { Category } from "@/app/api/categories/route";
import type { HistoryEntry } from "@/app/api/history/route";
import type { UploadResponse } from "@/app/api/upload/route";
import type { WriteOffResponse } from "@/app/api/writeoff/route";

const TABS = ["Dashboard", "Items", "Categories", "History"] as const;
const fmt = (d: string) => new Date(d).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

// [field, header, optional render]; the field must exist on the row type, so a renamed field fails tsc
type Col<R> = [keyof R & string, string, ((r: R) => React.ReactNode)?];

function Table<R>({ caption, rows, cols }: { caption: string; rows: R[]; cols: Col<R>[] }) {
  const id = useId();
  return (
    // focusable region so keyboard users can scroll wide tables on phones
    <div tabIndex={0} role="region" aria-labelledby={id} className="overflow-x-auto bg-white rounded-lg">
      <table className="w-full text-sm">
        <caption id={id} className="sr-only">{caption}</caption>
        <thead className="text-left text-slate-500"><tr>{cols.map(([k, h]) => <th key={k} scope="col" className="px-3 py-2 font-medium">{h}</th>)}</tr></thead>
        <tbody>
          {rows.length === 0 && <tr><td className="px-3 py-3 text-slate-500" colSpan={cols.length}>Nothing here</td></tr>}
          {rows.map((r, i) => (
            <tr key={i} className="border-t">{cols.map(([k, , f]) => <td key={k} className={`px-3 py-2 ${k === "barcode" ? "font-mono whitespace-nowrap" : ""}`}>{f ? f(r) : ((r[k] as React.ReactNode) ?? "-")}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function Admin() {
  const me = useMe();
  const router = useRouter();
  const [tab, setTab] = useState<(typeof TABS)[number]>("Dashboard");
  const [dash, setDash] = useState<Dashboard | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [cats, setCats] = useState<Category[]>([]);
  const [hist, setHist] = useState<HistoryEntry[]>([]);
  const [err, setErr] = useState("");
  const [name, setName] = useState("");
  const [cat, setCat] = useState("");
  const [qty, setQty] = useState(1);
  const [file, setFile] = useState<File | null>(null);
  const canEdit = me?.role === "inventory_manager" || me?.role === "admin";

  const load = useCallback(async () => {
    try {
      const [d, i, c, h] = await Promise.all([api<Dashboard>("/api/dashboard"), api<Item[]>("/api/items"), api<Category[]>("/api/categories"), api<HistoryEntry[]>("/api/history")]);
      setDash(d); setItems(i); setCats(c); setHist(h); setErr("");
    } catch (e) { setErr((e as Error).message); }
  }, []);
  // fetch-on-mount: load() only sets state after the requests resolve
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (me) load(); }, [me, load]);

  // the employee paid compensation for a Missing Item: it becomes Lost and stops blocking their next Check out
  async function writeOff(r: Item) {
    const notes = prompt(`Write off ${r.name} (${r.barcode}) held by ${r.holder}.\nWhat compensation was paid? (amount, receipt)`)?.trim();
    if (!notes) return;
    try {
      const w = await api<WriteOffResponse>("/api/writeoff", { barcode: r.barcode, notes });
      setErr(""); alert(w.trip_closed ? `Written off. ${r.holder}'s Trip is closed and they can Check out again.` : "Written off. Their Trip still has other Items out.");
      load();
    } catch (e) { setErr((e as Error).message); }
  }

  async function addItem(e: React.FormEvent) {
    e.preventDefault();
    try {
      let photo_key: string | undefined;
      if (file) {
        const { key, url } = await api<UploadResponse>("/api/upload", { contentType: file.type });
        const up = await fetch(url, { method: "PUT", headers: { "content-type": file.type }, body: file });
        if (!up.ok) throw new Error("Photo upload failed");
        photo_key = key;
      }
      await api("/api/items", { name, category_id: Number(cat), quantity: qty, photo_key });
      setName(""); setQty(1); setFile(null); load();
    } catch (e) { setErr((e as Error).message); }
  }

  async function addCat() {
    const n = prompt("Category name");
    if (n) api("/api/categories", { name: n }).then(load).catch((e) => setErr(e.message));
  }

  return (
    <main className="max-w-5xl mx-auto p-4 space-y-4">
      <header className="flex justify-between items-center">
        <h1 className="text-lg font-semibold">Asset Tracker <span className="text-sm font-normal text-slate-500">· {me?.name} ({me?.role.replace("_", " ")})</span></h1>
        <span className="flex shrink-0 gap-3"><button onClick={load} className="py-2 text-sm text-slate-600 underline">Refresh</button><button onClick={() => logout(router)} className="py-2 text-sm text-slate-600 underline">Sign out</button></span>
      </header>
      <nav aria-label="Admin sections" className="flex gap-1 bg-slate-200 p-1 rounded-lg w-fit max-w-full overflow-x-auto">
        {TABS.map((t) => <button key={t} type="button" aria-pressed={tab === t} onClick={() => { setTab(t); load(); }} className={`px-2 sm:px-4 py-1.5 rounded-md text-sm ${tab === t ? "bg-white shadow font-medium" : ""}`}>{t}</button>)}
      </nav>
      {err && <p role="alert" className="p-3 rounded bg-red-100 text-red-800 text-sm">{err}</p>}

      {tab === "Dashboard" && dash && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[["Available", dash.available, "text-green-700"], ["Checked out", dash.checked_out, "text-blue-700"], ["Missing", dash.missing, "text-red-700"], ["Lost", dash.lost, "text-slate-700"]].map(([l, n, c]) => (
              <div key={l as string} className="bg-white rounded-lg p-4"><div className={`text-3xl font-semibold ${c}`}>{n}</div><div className="text-sm text-slate-500">{l}</div></div>
            ))}
          </div>
          <h2 className="font-medium text-red-700">Missing items</h2>
          <Table caption="Missing items" rows={dash.missing_items} cols={[["barcode", "Barcode"], ["name", "Item"], ["holder", "Last holder"], ["destination", "Event"],
            ...(canEdit ? [["id", "Action", (r) => <button type="button" onClick={() => writeOff(r)} className="min-h-11 whitespace-nowrap text-sm underline">Write off (paid)</button>] as Col<Item>] : [])]} />
          <h2 className="font-medium">Currently out ({dash.out.length}, {dash.overdue.length} overdue)</h2>
          <Table caption="Items currently out" rows={dash.out} cols={[["barcode", "Barcode"], ["name", "Item"], ["holder", "Holder"], ["destination", "Destination"], ["due_at", "Due", (r) => <span className={r.overdue ? "text-red-700 font-medium" : ""}>{fmt(r.due_at!)}{r.overdue && " (overdue)"}</span>]]} />
        </div>
      )}

      {tab === "Items" && (
        <div className="space-y-3">
          {canEdit && (
            <form onSubmit={addItem} className="bg-white rounded-lg p-3 flex flex-wrap gap-2 items-end">
              <label className="text-sm">Item name<input required value={name} onChange={(e) => setName(e.target.value)} className="block border rounded px-3 py-2" /></label>
              <label className="text-sm">Category<select required value={cat} onChange={(e) => setCat(e.target.value)} className="block border rounded px-3 py-2 bg-white">
                <option value="">Choose…</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select></label>
              <label className="text-sm">Quantity<input type="number" min={1} max={50} value={qty} onChange={(e) => setQty(Number(e.target.value))} className="block border rounded px-3 py-2 w-20" /></label>
              <label className="text-sm">Photo (optional)<input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="block text-sm" /></label>
              <button type="submit" className="px-4 py-2 rounded bg-slate-800 text-white">Add item</button>
            </form>
          )}
          <div className="flex justify-end"><a href="/admin/labels" target="_blank" className="text-sm underline">Print barcode labels</a></div>
          <Table caption="All items" rows={items} cols={[
            ["photo_url", "Photo", (r) => (r.photo_url ? // eslint-disable-next-line @next/next/no-img-element
<img src={r.photo_url} alt="" className="h-8 w-8 object-cover rounded" /> : null)],
            ["barcode", "Barcode"], ["name", "Item"], ["category", "Category"],
            ["status", "Status", (r) => <span className={r.status === "missing" ? "text-red-700" : r.status === "checked_out" ? "text-blue-700" : r.status === "lost" ? "text-slate-500" : "text-green-700"}>{r.status.replace("_", " ")}</span>],
            ["condition", "Condition"], ["holder", "Holder"],
          ]} />
        </div>
      )}

      {tab === "Categories" && (
        <div className="space-y-3">
          {canEdit && <button onClick={addCat} className="px-4 py-2 rounded bg-slate-800 text-white text-sm">Add category</button>}
          <Table caption="Categories" rows={cats} cols={[["name", "Category"], ["items", "Items"]]} />
        </div>
      )}

      {tab === "History" && <Table caption="Movement history" rows={hist} cols={[["at", "When", (r) => fmt(r.at)], ["type", "Action"], ["item", "Item"], ["barcode", "Barcode"], ["employee", "By"], ["location", "Location"], ["condition", "Condition"], ["notes", "Notes"]]} />}
    </main>
  );
}
