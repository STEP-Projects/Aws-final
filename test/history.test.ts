import { after, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { AST, BOB, EVE, reset } from "./db.ts";

const { pool } = await import("../src/lib/db.ts");
const { checkOut, returnItems, verify, writeOff } = await import("../src/lib/trips.ts");
const { findMovements, findTrip, findTrips } = await import("../src/lib/history.ts");

beforeEach(reset);
after(() => pool.end());

test("an employee sees only their own Movements; managers see everyone's unless they ask for their own", async () => {
  await checkOut(EVE, { barcodes: [AST(1)], destination: "Hall B", due_at: "2030-01-01T10:00:00Z" });
  await checkOut(BOB, { barcodes: [AST(2)], destination: "Hall C", due_at: "2030-01-01T10:00:00Z" });
  const who = async (viewer: Parameters<typeof findMovements>[0], filter?: Parameters<typeof findMovements>[1]) =>
    (await findMovements(viewer, filter)).map((m) => m.employee).sort();

  assert.deepEqual(await who({ id: EVE, role: "employee" }), ["Eve"]);
  assert.deepEqual(await who({ id: EVE, role: "employee" }, { barcode: AST(2) }), []); // no reading Bob's Item history by barcode
  assert.deepEqual(await who({ id: BOB, role: "inventory_manager" }), ["Bob", "Eve"]);
  assert.deepEqual(await who({ id: BOB, role: "inventory_manager" }, { mine: true }), ["Bob"]);
});

test("Trip history: own Trips only, and what became of each Item", async () => {
  await checkOut(EVE, { barcodes: [AST(1), AST(2), AST(3)], destination: "Hall B", due_at: "2030-01-01T10:00:00Z" });
  await verify(EVE, 1, [AST(1), AST(2)]); // AST-3 Missing
  await returnItems(EVE, [AST(1)], "damaged");
  await checkOut(BOB, { barcodes: [AST(4)], destination: "Hall C", due_at: "2030-01-01T10:00:00Z" });

  const eve = { id: EVE, role: "employee" } as const;
  const [t] = await findTrips(eve);
  assert.deepEqual([t.destination, t.employee, t.items, t.missing, t.written_off, t.damaged, t.closed_at], ["Hall B", "Eve", 3, 1, 0, 1, null]);
  assert.deepEqual((await findTrips({ id: BOB, role: "employee" })).map((x) => x.destination), ["Hall C"]);
  assert.deepEqual((await findTrips(eve, { all: true })).map((x) => x.destination), ["Hall B"], "an employee asking for all still gets only their own");
  assert.deepEqual((await findTrips({ id: BOB, role: "inventory_manager" }, { all: true })).map((x) => x.employee).sort(), ["Bob", "Eve"]);

  const outcome = async () => (await findTrip({ id: EVE, role: "employee" }, 1))!.items.map((i) => [i.barcode, i.outcome, i.condition]);
  assert.deepEqual(await outcome(), [[AST(1), "returned", "damaged"], [AST(2), "out", null], [AST(3), "missing", null]]);
  assert.equal(await findTrip({ id: EVE, role: "employee" }, 2), null, "not someone else's Trip");
  assert.equal((await findTrip({ id: BOB, role: "inventory_manager" }, 1))?.employee, "Eve");

  await returnItems(EVE, [AST(2)], "good");
  await writeOff(BOB, AST(3), "Paid $40");
  const d = (await findTrip({ id: EVE, role: "employee" }, 1))!;
  assert.ok(d.closed_at);
  assert.deepEqual(d.items.map((i) => [i.outcome, i.notes]), [["returned", null], ["returned", null], ["written_off", "Paid $40"]]);
});
