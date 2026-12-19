"use client";
import { useCallback, useEffect, useId, useState } from "react";
import { useRouter } from "next/navigation";
import { api, logout, useMe } from "@/lib/api";
import type { Item } from "@/lib/items";
import type { Dashboard } from "@/app/api/dashboard/route";
import type { Category } from "@/app/api/categories/route";
import type { UploadResponse } from "@/app/api/upload/route";
import type { AddItemsResponse } from "@/app/api/items/route";
import type { PeopleResponse } from "@/app/api/users/route";
import type { Person } from "@/lib/users";
import TripHistory from "@/components/TripHistory";
import type { WriteOffResponse } from "@/app/api/writeoff/route";

const TABS = ["Dashboard", "Items", "Categories", "History", "People"] as const;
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
  const [err, setErr] = useState("");
  const [name, setName] = useState("");
  const [cat, setCat] = useState(""); // typed Category name: an existing one or a new one
  const [qty, setQty] = useState(1);
  const [qtyText, setQtyText] = useState("1"); // what is typed; clamped into qty when the field is left
  const [files, setFiles] = useState<(File | null)[]>([null]); // one photo per unit
  const [added, setAdded] = useState<AddItemsResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [people, setPeople] = useState<PeopleResponse>([]);
  const [person, setPerson] = useState({ name: "", email: "", password: "", role: "employee" });
  const [peopleMsg, setPeopleMsg] = useState("");
  const [picked, setPicked] = useState<string[]>([]); // barcodes whose label is worn and gets reprinted
  const [rev, setRev] = useState(0); // bumped by load(): remounts History so Refresh reloads it too
  const canEdit = me?.role === "inventory_manager" || me?.role === "admin";

  const load = useCallback(async () => {
    try {
      const [d, i, c, p] = await Promise.all([api<Dashboard>("/api/dashboard"), api<Item[]>("/api/items"), api<Category[]>("/api/categories"), api<PeopleResponse>("/api/users")]);
      setDash(d); setItems(i); setCats(c); setPeople(p); setErr(""); setRev((r) => r + 1);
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

  function setQuantity(v: string) {
    const n = Math.min(50, Math.max(1, Math.trunc(Number(v)) || 1));
    setQty(n); setQtyText(String(n));
    setFiles((f) => Array.from({ length: n }, (_, i) => f[i] ?? null));
  }

  async function upload(file: File) {
    const { key, url } = await api<UploadResponse>("/api/upload", { contentType: file.type });
    const up = await fetch(url, { method: "PUT", headers: { "content-type": file.type }, body: file });
    if (!up.ok) throw new Error("Photo upload failed");
    return key;
  }

  async function addItem(ev: React.FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const form = ev.currentTarget;
    setBusy(true); setAdded(null); setErr("");
    try {
      let photo_keys: string[] = [];
      try { photo_keys = await Promise.all(files.map((f) => upload(f!))); }
      catch (err) { if ((err as { status?: number }).status !== 501) throw err; } // 501: this server has no photo storage; add without photos
      const r = await api<AddItemsResponse>("/api/items", { name, category: cat, quantity: qty, photo_keys });
      setAdded(r); setName(""); setCat(""); setQuantity("1"); setFiles([null]); form.reset(); load();
    } catch (err) { setErr((err as Error).message); } finally { setBusy(false); }
  }

  async function addPerson(ev: React.FormEvent) {
    ev.preventDefault();
    setPeopleMsg(""); setErr("");
    try {
      await api("/api/users", person);
      setPeopleMsg(`Account created for ${person.email}. Give them the first password; they sign in with it.`);
      setPerson({ name: "", email: "", password: "", role: "employee" }); load();
    } catch (e) { setErr((e as Error).message); }
  }

  // a restricted employee can't Check out or add Items; Verify and Return still work so equipment comes back
  async function restrict(r: Person) {
    if (!r.restricted && !confirm(`Restrict ${r.name} from checking out?`)) return;
    try { await api(`/api/users/${r.id}`, { restricted: !r.restricted }); load(); } catch (e) { setErr((e as Error).message); }
  }

  // instead of deleting: the account can't sign in and its open session ends; its Trips and history stay
  async function deactivate(r: Person) {
    if (!r.deactivated && !confirm(`Deactivate ${r.name}? They can't sign in until reactivated. Nothing is deleted.`)) return;
    try { await api(`/api/users/${r.id}`, { deactivated: !r.deactivated }); load(); } catch (e) { setErr((e as Error).message); }
  }

  async function addCat() {
    const n = prompt("Category name");
    if (n) api("/api/categories", { name: n }).then(load).catch((e) => setErr(e.message));
  }

  return (
    <main className="max-w-5xl mx-auto p-4 space-y-4">
      {/* sticky: name, Refresh/Sign out and the section tabs stay in view */}
      <div className="sticky top-0 z-10 -mx-4 -mt-4 px-4 pt-3 pb-2 bg-slate-100/95 backdrop-blur border-b border-slate-200 space-y-2">
      <header className="flex justify-between items-center">
        <h1 className="text-lg font-semibold">Asset Tracker <span className="text-sm font-normal text-slate-500">· {me?.name} ({me?.role.replace("_", " ")})</span></h1>
        <span className="flex shrink-0 gap-3"><button onClick={load} className="py-2 text-sm text-slate-600 underline">Refresh</button><button onClick={() => logout(router)} className="py-2 text-sm text-slate-600 underline">Sign out</button></span>
      </header>
      <nav aria-label="Admin sections" className="flex gap-1 bg-slate-200 p-1 rounded-lg w-fit max-w-full overflow-x-auto">
        {TABS.map((t) => <button key={t} type="button" aria-pressed={tab === t} onClick={() => { setTab(t); load(); }} className={`px-2 sm:px-4 py-1.5 rounded-md text-sm ${tab === t ? "bg-white shadow font-medium" : ""}`}>{t}</button>)}
      </nav>
      </div>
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
            <form onSubmit={addItem} className="bg-white rounded-lg p-3 space-y-3">
              <div className="flex flex-wrap gap-2 items-end">
                <label className="text-sm">Item name<input required value={name} onChange={(e) => setName(e.target.value)} className="block border rounded px-3 py-2" /></label>
                <label className="text-sm">Category<input required list="category-names" value={cat} onChange={(e) => setCat(e.target.value)} autoComplete="off" placeholder="Pick or type a new one" className="block border rounded px-3 py-2" /></label>
                <datalist id="category-names">{cats.map((c) => <option key={c.id} value={c.name} />)}</datalist>
                {cat.trim() && !cats.some((c) => c.name.toLowerCase() === cat.trim().toLowerCase()) && <span className="text-sm text-slate-600 self-center">New Category: {cat.trim()}</span>}
                <label className="text-sm">Quantity<input type="number" min={1} max={50} value={qtyText} onChange={(e) => setQtyText(e.target.value)} onBlur={(e) => setQuantity(e.target.value)} className="block border rounded px-3 py-2 w-20" /></label>
              </div>
              <fieldset>
                <legend className="text-sm">Photo of each unit: each one gets its own barcode</legend>
                <div className="mt-1 grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {files.map((f, i) => (
                    <label key={i} className={`min-h-11 rounded border px-3 py-2 text-sm ${f ? "border-green-700 text-green-800" : ""}`}>
                      {f ? `✓ Unit ${i + 1}: photo taken` : `Unit ${i + 1}: take photo`}
                      <input type="file" required accept="image/jpeg,image/png,image/webp" capture="environment"
                        onChange={(e) => { const file = e.target.files?.[0] ?? null; setFiles((all) => all.map((x, j) => (j === i ? file : x))); }}
                        className="block w-full text-xs" />
                    </label>
                  ))}
                </div>
              </fieldset>
              {/* not disabled for missing photos: the browser's required message then points at the first one */}
              <div className="flex items-center gap-3">
                <button type="submit" disabled={busy} className="min-h-11 px-4 rounded bg-slate-800 text-white disabled:opacity-40">
                  {busy ? "Adding…" : `Add ${qty} ${qty === 1 ? "Item" : "Items"}`}
                </button>
                {files.some((f) => !f) && <span className="text-sm text-slate-600">{files.filter((f) => !f).length} of {qty} photos still needed</span>}
              </div>
            </form>
          )}
          {added && (
            <p role="status" className="p-3 rounded bg-green-100 text-green-800 text-sm">
              Added {added.length}: <span className="font-mono">{added.map((a) => a.barcode).join(", ")}</span>.{" "}
              <a href={`/admin/labels?barcodes=${added.map((a) => a.barcode).join(",")}`} target="_blank" className="underline">Print these labels</a>
            </p>
          )}
          <div className="flex flex-wrap items-center justify-end gap-3">
            <span className="text-sm text-slate-600">Worn label? Tick the Items, then print new ones with the same barcode.</span>
            {picked.length > 0
              ? <a href={`/admin/labels?barcodes=${picked.join(",")}`} target="_blank" className="min-h-11 px-4 grid place-items-center rounded bg-slate-800 text-white text-sm">Print labels ({picked.length})</a>
              : <button type="button" disabled className="min-h-11 px-4 rounded bg-slate-800 text-white text-sm opacity-40">Print labels</button>}
            {picked.length > 0 && <button type="button" onClick={() => setPicked([])} className="min-h-11 text-sm underline">Clear</button>}
          </div>
          <Table caption="All items" rows={items} cols={[
            ["id", "Print", (r) => (
              <label className="-my-2 size-11 grid place-items-center">
                <input type="checkbox" aria-label={`Print a new label for ${r.barcode}`} checked={picked.includes(r.barcode)}
                  onChange={(e) => setPicked((p) => (e.target.checked ? [...p, r.barcode] : p.filter((b) => b !== r.barcode)))} className="size-5" />
              </label>
            )],
            ["photo_url", "Photo", (r) => (r.photo_url ? // eslint-disable-next-line @next/next/no-img-element
<img src={r.photo_url} alt="" className="h-8 w-8 object-cover rounded" /> : null)],
            ["barcode", "Barcode"], ["name", "Item"], ["category", "Category"],
            ["status", "Status", (r) => <span className={r.status === "missing" ? "text-red-700" : r.status === "checked_out" ? "text-blue-700" : r.status === "lost" ? "text-slate-500" : "text-green-700"}>{r.status.replace("_", " ")}</span>],
            ["condition", "Condition"], ["holder", "Holder"],
          ]} />
        </div>
      )}

      {tab === "People" && (
        <div className="space-y-3">
          <form onSubmit={addPerson} className="bg-white rounded-lg p-3 flex flex-wrap gap-2 items-end">
            <label className="text-sm">Name<input required value={person.name} onChange={(e) => setPerson({ ...person, name: e.target.value })} className="block border rounded px-3 py-2" /></label>
            <label className="text-sm">Email<input required type="email" autoComplete="off" value={person.email} onChange={(e) => setPerson({ ...person, email: e.target.value })} className="block border rounded px-3 py-2" /></label>
            <label className="text-sm">First password (8+)<input required minLength={8} autoComplete="new-password" value={person.password} onChange={(e) => setPerson({ ...person, password: e.target.value })} className="block border rounded px-3 py-2" /></label>
            {me?.role === "admin" && (
              <label className="text-sm">Role<select value={person.role} onChange={(e) => setPerson({ ...person, role: e.target.value })} className="block border rounded px-3 py-2 bg-white">
                <option value="employee">Employee</option><option value="inventory_manager">Manager</option>
              </select></label>
            )}
            <button type="submit" className="min-h-11 px-4 rounded bg-slate-800 text-white">Create {person.role === "inventory_manager" ? "manager" : "employee"} account</button>
          </form>
          {peopleMsg && <p role="status" className="p-3 rounded bg-green-100 text-green-800 text-sm">{peopleMsg}</p>}
          <Table caption="People" rows={people} cols={[
            ["name", "Name"], ["email", "Email"],
            ["role", "Role", (r) => (r.role === "inventory_manager" ? "manager" : r.role)],
            ["destination", "Open Trip", (r) => (r.destination ? <span className={r.overdue ? "text-red-700 font-medium" : ""}>{r.destination} · due {fmt(r.due_at!)}{r.overdue && " (overdue)"}</span> : "-")],
            ["out", "Out"],
            ["missing", "Missing", (r) => <span className={r.missing ? "text-red-700 font-medium" : ""}>{r.missing}</span>],
            ["restricted", "Check out", (r) => (r.role !== "employee" || r.deactivated ? "-" : (
              <span className="flex items-center gap-2 whitespace-nowrap">
                {r.restricted ? <span className="text-red-700 font-medium">Restricted</span> : <span className="text-green-800">Allowed</span>}
                <button type="button" onClick={() => restrict(r)} className="min-h-11 text-sm underline">{r.restricted ? "Lift" : "Restrict"}</button>
              </span>
            ))],
            ["deactivated", "Account", (r) => (r.id === me?.id ? "you" : r.role === "admin" ? "-" : (
              <span className="flex items-center gap-2 whitespace-nowrap">
                {r.deactivated ? <span className="text-slate-500 font-medium">Deactivated</span> : <span className="text-green-800">Active</span>}
                <button type="button" onClick={() => deactivate(r)} className="min-h-11 text-sm underline">{r.deactivated ? "Reactivate" : "Deactivate"}</button>
              </span>
            ))],
          ]} />
        </div>
      )}

      {tab === "Categories" && (
        <div className="space-y-3">
          {canEdit && <button onClick={addCat} className="px-4 py-2 rounded bg-slate-800 text-white text-sm">Add category</button>}
          <Table caption="Categories" rows={cats} cols={[["name", "Category"], ["items", "Items"]]} />
        </div>
      )}

      {tab === "History" && <div className="max-w-2xl"><TripHistory all key={rev} /></div>}
    </main>
  );
}
