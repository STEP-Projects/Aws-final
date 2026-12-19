import { after, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { AST, BOB, EVE, reset } from "./db.ts";

const { pool } = await import("../src/lib/db.ts");
const { addToTrip, checkOut, openTrips, reportMissing, returnItems, verify, writeOff } = await import("../src/lib/trips.ts");

const DUE = "2030-01-01T10:00:00Z";
const status = async (n: number) => (await pool.query("SELECT status, condition FROM items WHERE barcode=$1", [AST(n)])).rows[0];
const movements = async () =>
  (await pool.query("SELECT i.barcode, m.type, m.location, m.condition, m.trip_id FROM movements m JOIN items i ON i.id=m.item_id ORDER BY m.id")).rows;

beforeEach(reset);
after(() => pool.end());

test("check out starts a Trip and records one Movement per Item", async () => {
  const r = await checkOut(EVE, { barcodes: [AST(1), AST(2), AST(1)], destination: "Hall B", due_at: DUE });
  assert.deepEqual(r, { ok: true, trip_id: 1, count: 2 });
  assert.equal((await status(1)).status, "checked_out");
  assert.equal((await status(3)).status, "available");
  assert.deepEqual(await movements(), [
    { barcode: AST(1), type: "checkout", location: "Hall B", condition: null, trip_id: 1 },
    { barcode: AST(2), type: "checkout", location: "Hall B", condition: null, trip_id: 1 },
  ]);
  const [trip] = await openTrips(EVE);
  assert.equal(trip.items.length, 2);
  assert.deepEqual(await openTrips(BOB), []);
});

test("check out is all or nothing when an Item is unknown or not Available", async () => {
  await checkOut(EVE, { barcodes: [AST(1)], destination: "Hall B", due_at: DUE });
  const r = await checkOut(BOB, { barcodes: [AST(1), AST(2), "AST-999999"], destination: "Hall C", due_at: DUE });
  assert.deepEqual(r, { ok: false, reason: "items", unknown: ["AST-999999"], unavailable: [AST(1)] });
  assert.equal((await status(2)).status, "available");
  assert.equal((await movements()).length, 1);
  assert.deepEqual(await openTrips(BOB), []);
});

test("two people checking out the same Item at once: exactly one wins", async () => {
  const [a, b] = await Promise.all([
    checkOut(EVE, { barcodes: [AST(1)], destination: "A", due_at: DUE }),
    checkOut(BOB, { barcodes: [AST(1)], destination: "B", due_at: DUE }),
  ]);
  assert.deepEqual([a.ok, b.ok].sort(), [false, true]);
  assert.equal((await movements()).length, 1);
});

test("verify marks unscanned Items Missing and restores them when scanned again", async () => {
  await checkOut(EVE, { barcodes: [AST(1), AST(2)], destination: "Hall B", due_at: DUE });
  const r = await verify(EVE, 1, [AST(1), AST(4)]);
  assert.ok(r.ok);
  assert.equal(r.found, 1);
  assert.deepEqual(r.missing.map((m) => m.barcode), [AST(2)]);
  assert.deepEqual(r.unexpected, [AST(4)]);
  assert.equal((await status(2)).status, "missing");
  assert.equal((await status(4)).status, "available"); // an unexpected scan changes nothing

  await verify(EVE, 1, [AST(1), AST(2)]);
  assert.equal((await status(2)).status, "checked_out");
  assert.deepEqual((await movements()).map((m) => `${m.barcode} ${m.type}`), [
    `${AST(1)} checkout`, `${AST(2)} checkout`,
    `${AST(1)} verified`, `${AST(2)} missing`,
    `${AST(1)} verified`, `${AST(2)} verified`,
  ]);
});

test("verify refuses another employee's Trip and a closed Trip", async () => {
  await checkOut(EVE, { barcodes: [AST(1)], destination: "Hall B", due_at: DUE });
  assert.deepEqual(await verify(BOB, 1, [AST(1)]), { ok: false });
  await returnItems(EVE, [AST(1)], "good");
  assert.deepEqual(await verify(EVE, 1, [AST(1)]), { ok: false });
});

test("return makes Items Available, records condition, and closes the Trip only when all are back", async () => {
  await checkOut(EVE, { barcodes: [AST(1), AST(2)], destination: "Hall B", due_at: DUE });
  await verify(EVE, 1, [AST(1)]); // AST-2 Missing

  const first = await returnItems(EVE, [AST(1), AST(3), "nope"], "damaged", "cracked lens");
  assert.deepEqual(first, { returned: 1, skipped: [AST(3), "nope"] });
  assert.deepEqual(await status(1), { status: "available", condition: "damaged" });
  assert.equal((await openTrips(EVE)).length, 1, "Trip stays open while an Item is out");

  const second = await returnItems(EVE, [AST(2)], "good"); // a Missing Item can be Returned
  assert.deepEqual(second, { returned: 1, skipped: [] });
  assert.deepEqual(await openTrips(EVE), []);
  const { rows } = await pool.query("SELECT closed_at FROM trips WHERE id=1");
  assert.ok(rows[0].closed_at);
  const last = (await movements()).at(-1);
  assert.deepEqual(last, { barcode: AST(2), type: "checkin", location: "Office", condition: "good", trip_id: 1 });
});

test("an employee with an open Trip cannot start another until every Item is Returned", async () => {
  await checkOut(EVE, { barcodes: [AST(1)], destination: "Hall B", due_at: DUE });
  assert.deepEqual(await checkOut(EVE, { barcodes: [AST(2)], destination: "Hall C", due_at: DUE }), { ok: false, reason: "trip_open" });
  assert.equal((await status(2)).status, "available");
  await returnItems(EVE, [AST(1)], "good");
  assert.ok((await checkOut(EVE, { barcodes: [AST(2)], destination: "Hall C", due_at: DUE })).ok);
});

test("one employee checking out twice at once: only one Trip starts", async () => {
  const [a, b] = await Promise.all([
    checkOut(EVE, { barcodes: [AST(1)], destination: "A", due_at: DUE }),
    checkOut(EVE, { barcodes: [AST(2)], destination: "B", due_at: DUE }),
  ]);
  assert.deepEqual([a.ok, b.ok].sort(), [false, true]);
  assert.equal((await openTrips(EVE)).length, 1);
});

test("forgotten Items can be added to the open Trip before Verify, not after", async () => {
  await checkOut(EVE, { barcodes: [AST(1)], destination: "Hall B", due_at: DUE });
  assert.equal((await openTrips(EVE))[0].verified, false);

  assert.deepEqual(await addToTrip(EVE, 1, [AST(2)]), { ok: true, trip_id: 1, count: 1 });
  assert.equal((await status(2)).status, "checked_out");
  assert.deepEqual((await movements()).at(-1), { barcode: AST(2), type: "checkout", location: "Hall B", condition: null, trip_id: 1 });

  assert.deepEqual(await addToTrip(EVE, 1, [AST(3), "AST-999999"]), { ok: false, reason: "items", unknown: ["AST-999999"], unavailable: [] });
  assert.equal((await status(3)).status, "available");
  assert.deepEqual(await addToTrip(BOB, 1, [AST(3)]), { ok: false, reason: "no_trip" });

  await verify(EVE, 1, [AST(1), AST(2)]);
  assert.equal((await openTrips(EVE))[0].verified, true);
  assert.deepEqual(await addToTrip(EVE, 1, [AST(3)]), { ok: false, reason: "verified" });
  assert.equal((await status(3)).status, "available");
});

test("Verify and adding an Item at the same moment: the Item is never left unverified on a verified Trip", async () => {
  await checkOut(EVE, { barcodes: [AST(1)], destination: "Hall B", due_at: DUE });
  const [, added] = await Promise.all([verify(EVE, 1, [AST(1)]), addToTrip(EVE, 1, [AST(2)])]);
  // added first: Verify then marks it Missing (not scanned); Verify first: the add is refused
  assert.equal((await status(2)).status, added.ok ? "missing" : "available");
});

test("Return of the last Item and adding an Item at the same moment: the Trip never closes with an Item still out", async () => {
  await checkOut(EVE, { barcodes: [AST(1)], destination: "Hall B", due_at: DUE });
  await Promise.all([returnItems(EVE, [AST(1)], "good"), addToTrip(EVE, 1, [AST(2)])]);
  const { rows } = await pool.query(
    "SELECT count(*)::int AS n FROM trips t JOIN trip_items ti ON ti.trip_id = t.id WHERE t.closed_at IS NOT NULL AND ti.returned_at IS NULL",
  );
  assert.equal(rows[0].n, 0);
});

test("write-off after compensation: the Missing Item becomes Lost and the employee can Check out again", async () => {
  const { findMovements } = await import("../src/lib/history.ts");
  await checkOut(EVE, { barcodes: [AST(1), AST(2)], destination: "Hall B", due_at: DUE });
  await verify(EVE, 1, [AST(1)]); // AST-2 Missing
  await returnItems(EVE, [AST(1)], "good");
  assert.deepEqual(await checkOut(EVE, { barcodes: [AST(3)], destination: "Hall C", due_at: DUE }), { ok: false, reason: "trip_open" });

  assert.deepEqual(await writeOff(BOB, AST(1), "paid"), { ok: false }, "only a Missing Item can be written off");
  assert.deepEqual(await writeOff(BOB, AST(2), "Paid $120, receipt 42"), { ok: true, trip_closed: true });
  assert.equal((await status(2)).status, "lost");
  assert.deepEqual(await openTrips(EVE), []);
  assert.deepEqual(await writeOff(BOB, AST(2), "again"), { ok: false });
  assert.deepEqual((await checkOut(BOB, { barcodes: [AST(2)], destination: "X", due_at: DUE })), { ok: false, reason: "items", unknown: [], unavailable: [AST(2)] });
  assert.ok((await checkOut(EVE, { barcodes: [AST(3)], destination: "Hall C", due_at: DUE })).ok);

  // the employee sees the manager's write-off in their own history
  const mine = await findMovements({ id: EVE, role: "employee" });
  assert.ok(mine.some((m) => m.type === "written_off" && m.notes === "Paid $120, receipt 42" && m.employee === "Bob"));
});

test("write-off keeps the Trip open while other Items are still out", async () => {
  await checkOut(EVE, { barcodes: [AST(1), AST(2)], destination: "Hall B", due_at: DUE });
  await verify(EVE, 1, [AST(1)]);
  assert.deepEqual(await writeOff(BOB, AST(2), "paid"), { ok: true, trip_closed: false });
  assert.equal((await openTrips(EVE))[0].items.length, 1);
});

test("Items not brought back at Return can be reported Missing, then written off", async () => {
  await checkOut(EVE, { barcodes: [AST(1), AST(2), AST(3)], destination: "Hall B", due_at: DUE });
  await verify(EVE, 1, [AST(1), AST(2)]); // AST-3 Missing at Verify
  await returnItems(EVE, [AST(1)], "good"); // AST-2 seen at Verify but not brought back

  assert.deepEqual(await reportMissing(BOB, 1), { ok: false }, "only the Trip's employee");
  await checkOut(BOB, { barcodes: [AST(4)], destination: "Hall C", due_at: DUE });
  assert.deepEqual(await reportMissing(BOB, 2), { ok: false }, "not before Verify: it must not skip Verify");
  assert.equal((await status(4)).status, "checked_out");
  assert.deepEqual(await reportMissing(EVE, 1), { ok: true, missing: [AST(2)] }, "already Missing Items are left alone");
  assert.equal((await status(2)).status, "missing");
  assert.deepEqual((await movements()).at(-1), { barcode: AST(2), type: "missing", location: "Office", condition: null, trip_id: 1 });
  assert.equal((await openTrips(EVE)).length, 1, "the Trip stays open while Items are Missing");

  await returnItems(EVE, [AST(3)], "damaged"); // one turns up after all
  await writeOff(BOB, AST(2), "paid");
  assert.deepEqual(await openTrips(EVE), []);
});
