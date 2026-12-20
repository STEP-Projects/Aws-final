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
const outlineBtn = "min-h-11 px-3 rounded border border-slate-500 bg-white text-slate-800 text-sm font-medium";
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
  const [find, setFind] = useState(""); // People search: name or email
  const [hideOff, setHideOff] = useState(false); // hide deactivated accounts
  const [editing, setEditing] = useState<Person | null>(null); // the account open in the Edit dialog (admin)
  const [editMsg, setEditMsg] = useState("");
  const editTitle = useId();
  const [itemCat, setItemCat] = useState(""); // Items tab filter; "" = all items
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
    try { await api(`/api/users/${r.id}`, { restricted: !r.restricted }); setEditing({ ...r, restricted: !r.restricted }); setEditMsg(r.restricted ? `${r.name} can check out again.` : `${r.name} is restricted from Check out.`); load(); } catch (e) { setEditMsg((e as Error).message); }
  }

  // instead of deleting: the account can't sign in and its open session ends; its Trips and history stay
  async function deactivate(r: Person) {
    if (!r.deactivated && !confirm(`Deactivate ${r.name}? They can't sign in until reactivated. Nothing is deleted.`)) return;
    try { await api(`/api/users/${r.id}`, { deactivated: !r.deactivated }); setEditing({ ...r, deactivated: !r.deactivated }); setEditMsg(r.deactivated ? `${r.name} can sign in again.` : `${r.name} is deactivated and signed out.`); load(); } catch (e) { setEditMsg((e as Error).message); }
  }

  // admin only: change a manager's or employee's email or password, or delete the account (Restrict/Deactivate: managers too)
  async function changeEmail(ev: React.FormEvent<HTMLFormElement>, r: Person) {
    ev.preventDefault();
    const email = String(new FormData(ev.currentTarget).get("email")).trim();
    try { await api(`/api/users/${r.id}`, { email }); setEditing({ ...r, email: email.toLowerCase() }); setEditMsg(`${r.name} now signs in with ${email.toLowerCase()}.`); load(); } catch (e) { setEditMsg((e as Error).message); }
  }

  async function resetPassword(ev: React.FormEvent<HTMLFormElement>, r: Person) {
    ev.preventDefault();
    const form = ev.currentTarget;
    try { await api(`/api/users/${r.id}`, { password: String(new FormData(form).get("password")) }); form.reset(); setEditMsg(`Password changed for ${r.name}. Give it to them.`); } catch (e) { setEditMsg((e as Error).message); }
  }

  // three warnings: the account goes for good from the app, but its Trips and history stay in the database
  async function deleteAccount(r: Person) {
    if (r.destination) { setEditMsg(`${r.name} still has an open Trip: Return or write off their Items first.`); return; }
    if (!confirm(`Delete ${r.name}'s account?\n\nThey can't sign in and disappear from People. Their Trips and history are kept.`)) return;
    if (!confirm(`This can't be undone in the app.\nTo stop someone signing in for now, use Deactivate instead.\n\nStill delete ${r.name}?`)) return;
    const typed = prompt(`Last check: type ${r.email} to delete this account.`)?.trim().toLowerCase();
    if (typed !== r.email.toLowerCase()) { if (typed !== undefined) setEditMsg("The email didn't match; nothing was deleted."); return; }
    try { await api(`/api/users/${r.id}`, { deleted: true }); setEditing(null); setPeopleMsg(`${r.name}'s account was deleted; their history is kept.`); load(); } catch (e) { setEditMsg((e as Error).message); }
  }

  const q = find.trim().toLowerCase();
  const shownPeople = people.filter((r) => !(hideOff && r.deactivated) && `${r.name} ${r.email}`.toLowerCase().includes(q));

  async function addCat() {
    const n = prompt("Category name");
    if (n) api("/api/categories", { name: n }).then(load).catch((e) => setErr(e.message));
  }

  return (
    <main className="max-w-5xl mx-auto p-4 space-y-4">
      {/* sticky: name, Refresh/Sign out and the section tabs stay in view */}
      <div className="sticky top-0 z-10 -mx-4 -mt-4 px-4 pt-3 pb-2 bg-slate-100/95 backdrop-blur border-b border-slate-200 space-y-2">
      <header className="flex justify-between items-center gap-3">
        <h1 className="text-lg font-semibold">Asset Tracker <span className="text-sm font-normal text-slate-500">· {me?.name} ({me?.role.replace("_", " ")})</span></h1>
        <span className="flex shrink-0 gap-2"><button onClick={load} className={outlineBtn}>Refresh</button><button onClick={() => logout(router)} className="min-h-11 px-3 rounded bg-slate-800 text-white text-sm font-medium">Sign out</button></span>
      </header>
      <nav aria-label="Admin sections" className="flex gap-1 bg-slate-200 p-1 rounded-lg w-fit max-w-full overflow-x-auto">
        {TABS.map((t) => <button key={t} type="button" aria-pressed={tab === t} onClick={() => { setTab(t); load(); }} className={`px-2 sm:px-4 py-1.5 rounded-md text-sm ${tab === t ? "bg-white shadow font-medium" : ""}`}>{t}</button>)}
      </nav>
      </div>
      {err && <p role="alert" className="p-3 rounded bg-red-100 text-red-800 text-sm">{err}</p>}

      {tab === "Dashboard" && dash && (() => {
        // one open Trip per employee: group what's out by Trip, overdue Trips first
        const byTrip = new Map<string, Item[]>();
        for (const i of dash.out) { const k = `${i.holder}|${i.destination}|${i.due_at}`; byTrip.set(k, [...(byTrip.get(k) ?? []), i]); }
        const trips = [...byTrip.values()]
          .sort((x, y) => Number(!!y[0].overdue) - Number(!!x[0].overdue) || x[0].due_at!.localeCompare(y[0].due_at!));
        return (
        <div className="space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[["Available", dash.available, "text-green-700"], ["Checked out", dash.checked_out, "text-blue-700"], ["Missing", dash.missing, "text-red-700"], ["Lost", dash.lost, "text-slate-700"]].map(([l, n, c]) => (
              <div key={l as string} className="bg-white rounded-lg p-4"><div className={`text-3xl font-semibold ${c}`}>{n}</div><div className="text-sm text-slate-500">{l}</div></div>
            ))}
          </div>

          <section aria-labelledby="dash-missing" className="space-y-2">
            <h2 id="dash-missing" className="font-semibold">Missing <span className="font-normal text-slate-500">({dash.missing_items.length})</span></h2>
            {dash.missing_items.length === 0
              ? <p className="bg-white rounded-lg p-4 text-sm text-green-800">Nothing missing.</p>
              : <ul className="space-y-2">{dash.missing_items.map((r) => (
                <li key={r.barcode} className="bg-white rounded-lg p-3 border-l-4 border-red-600 flex flex-wrap items-center gap-x-4 gap-y-2">
                  <div className="flex-1 min-w-48">
                    <p className="font-medium">{r.name} <span className="font-mono text-xs text-slate-500 whitespace-nowrap">{r.barcode}</span></p>
                    <p className="text-sm text-slate-600">Last with {r.holder ?? "-"} · {r.destination ?? "-"}</p>
                  </div>
                  {canEdit && <button type="button" onClick={() => writeOff(r)} className={outlineBtn}>Write off (paid)</button>}
                </li>
              ))}</ul>}
          </section>

          <section aria-labelledby="dash-out" className="space-y-2">
            <h2 id="dash-out" className="font-semibold">Out now <span className="font-normal text-slate-500">({dash.out.length} Items on {trips.length} {trips.length === 1 ? "Trip" : "Trips"}{dash.overdue.length > 0 && `, ${dash.overdue.length} overdue`})</span></h2>
            {trips.length === 0
              ? <p className="bg-white rounded-lg p-4 text-sm text-slate-600">Nothing is out.</p>
              : <ul className="space-y-2">{trips.map((t) => (
                <li key={`${t[0].holder}|${t[0].destination}|${t[0].due_at}`} className={`bg-white rounded-lg p-3 border-l-4 ${t[0].overdue ? "border-red-600" : "border-blue-600"}`}>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                    <p className="font-medium">{t[0].holder} · {t[0].destination}</p>
                    <p className={`text-sm ${t[0].overdue ? "text-red-700 font-semibold" : "text-slate-600"}`}>{t[0].overdue ? "Overdue: was due " : "Due "}{fmt(t[0].due_at!)}</p>
                  </div>
                  <ul className="mt-1 text-sm text-slate-700">{t.map((i) => (
                    <li key={i.barcode}>{i.name} <span className="font-mono text-xs text-slate-500 whitespace-nowrap">{i.barcode}</span></li>
                  ))}</ul>
                </li>
              ))}</ul>}
          </section>
        </div>
        );
      })()}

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
                      {f ? `✓ Unit ${i + 1}: photo added` : `Unit ${i + 1}: take or choose a photo`}
                      <input type="file" required accept="image/jpeg,image/png,image/webp"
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
          <div className="flex flex-wrap items-center gap-3">
            <label className="text-sm flex items-center gap-2">Category
              <select value={itemCat} onChange={(e) => setItemCat(e.target.value)} className="min-h-11 border rounded px-2 bg-white">
                <option value="">All items ({items.length})</option>
                {cats.map((c) => <option key={c.id} value={c.name}>{c.name} ({items.filter((i) => i.category === c.name).length})</option>)}
              </select>
            </label>
            <span className="ml-auto text-sm text-slate-600">Worn label? Tick the Items, then print new ones with the same barcode.</span>
            {picked.length > 0
              ? <a href={`/admin/labels?barcodes=${picked.join(",")}`} target="_blank" className="min-h-11 px-4 grid place-items-center rounded bg-slate-800 text-white text-sm">Print labels ({picked.length})</a>
              : <button type="button" disabled className="min-h-11 px-4 rounded bg-slate-800 text-white text-sm opacity-40">Print labels</button>}
            {picked.length > 0 && <button type="button" onClick={() => setPicked([])} className="min-h-11 text-sm underline">Clear</button>}
          </div>
          <Table caption={itemCat || "All items"} rows={itemCat ? items.filter((i) => i.category === itemCat) : items} cols={[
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
          <div className="flex flex-wrap gap-3 items-end">
            <label className="text-sm">Search<input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Name or email" className="block min-h-11 border rounded px-3" /></label>
            <label className="text-sm flex items-center gap-2 min-h-11"><input type="checkbox" checked={hideOff} onChange={(e) => setHideOff(e.target.checked)} className="size-5" />Hide deactivated</label>
          </div>
          <Table caption="People" rows={shownPeople} cols={[
            ["name", "Name"], ["email", "Email"],
            ["role", "Role", (r) => (r.role === "inventory_manager" ? "manager" : r.role)],
            ["destination", "Open Trip", (r) => (r.destination ? <span className={r.overdue ? "text-red-700 font-medium" : ""}>{r.destination} · due {fmt(r.due_at!)}{r.overdue && " (overdue)"}</span> : "-")],
            ["out", "Out"],
            ["missing", "Missing", (r) => <span className={r.missing ? "text-red-700 font-medium" : ""}>{r.missing}</span>],
            ["restricted", "Check out", (r) => (r.role !== "employee" || r.deactivated ? "-" : (
              r.restricted ? <span className="px-2 py-1 rounded bg-yellow-100 text-yellow-900 font-medium">Restricted</span> : <span className="text-green-800">Allowed</span>
            ))],
            ["deactivated", "Account", (r) => (r.id === me?.id ? "you" : r.role === "admin" ? "-" : (
              r.deactivated ? <span className="text-slate-500 font-medium">Deactivated</span> : <span className="text-green-800">Active</span>
            ))],
            // managers see only employees; the server checks who may change whom
            ["id", "Edit", (r) => (r.id === me?.id || r.role === "admin" ? "-" : (
              <button type="button" onClick={() => { setEditMsg(""); setEditing(r); }} aria-label={`Edit ${r.name}`} className={outlineBtn}>Edit</button>
            ))],
          ]} />
          {editing && (
            // native modal: the browser makes the page inert, moves focus in, closes on Esc/back, and returns focus to Edit
            <dialog ref={(d) => { if (d && !d.open) { d.showModal(); d.querySelector<HTMLButtonElement>("[data-close]")?.focus(); } }} onClose={() => setEditing(null)} aria-labelledby={editTitle}
              className="m-auto w-[min(28rem,calc(100%-2rem))] rounded-lg p-4 space-y-4 text-slate-900 backdrop:bg-black/50">
              <h1 id={editTitle} className="text-lg font-semibold">Edit {editing.name}</h1>
              {editMsg && <p role="status" className="p-2 rounded bg-slate-100 text-sm">{editMsg}</p>}
              <div className="flex flex-wrap gap-2">
                {editing.role === "employee" && !editing.deactivated && (
                  <button type="button" onClick={() => restrict(editing)} className={editing.restricted ? outlineBtn : "min-h-11 px-3 rounded bg-yellow-400 text-yellow-950 text-sm font-semibold"}>{editing.restricted ? "Lift restriction" : "Restrict from Check out"}</button>
                )}
                <button type="button" onClick={() => deactivate(editing)} className={`min-h-11 px-3 rounded text-white text-sm font-medium ${editing.deactivated ? "bg-green-700" : "bg-red-600"}`}>{editing.deactivated ? "Reactivate" : "Deactivate"}</button>
              </div>
              {me?.role === "admin" && <>
              <form onSubmit={(e) => changeEmail(e, editing)} className="flex gap-2 items-end">
                <label className="flex-1 min-w-0 text-sm">Sign-in email<input name="email" type="email" required maxLength={120} defaultValue={editing.email} autoComplete="off" className="block w-full min-h-11 border rounded px-3" /></label>
                <button type="submit" className={`${outlineBtn} shrink-0`}>Save</button>
              </form>
              <form onSubmit={(e) => resetPassword(e, editing)} className="space-y-1">
                <div className="flex gap-2 items-end">
                  <label className="flex-1 min-w-0 text-sm">New password (8+), give it to them<input name="password" required minLength={8} maxLength={72} autoComplete="new-password" className="block w-full min-h-11 border rounded px-3" /></label>
                  <button type="submit" className={`${outlineBtn} shrink-0`}>Reset</button>
                </div>
                <p className="text-xs text-slate-600">Their old password stops working. To also sign them out now, Deactivate them.</p>
              </form>
              </>}
              <div className="flex flex-wrap items-center gap-2 border-t pt-4">
                {me?.role === "admin" && <button type="button" onClick={() => deleteAccount(editing)} className="min-h-12 px-5 rounded-md bg-red-700 text-white font-bold shadow">Delete account</button>}
                <form method="dialog" className="ml-auto"><button data-close className="min-h-12 px-4 rounded bg-slate-800 text-white font-medium">Close</button></form>
              </div>
            </dialog>
          )}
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
