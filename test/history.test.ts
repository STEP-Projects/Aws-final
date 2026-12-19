import { after, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { AST, BOB, EVE, reset } from "./db.ts";

const { pool } = await import("../src/lib/db.ts");
const { checkOut } = await import("../src/lib/trips.ts");
const { findMovements } = await import("../src/lib/history.ts");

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
