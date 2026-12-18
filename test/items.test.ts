import { after, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { AST, EVE, reset } from "./db.ts";

const { pool } = await import("../src/lib/db.ts");
const { findItems } = await import("../src/lib/items.ts");
const { checkOut, verify } = await import("../src/lib/trips.ts");

beforeEach(reset);
after(() => pool.end());

test("an Available Item has no holder, Trip or photo", async () => {
  const [item] = await findItems({ barcode: AST(1) });
  assert.equal(item.status, "available");
  assert.equal(item.category, "Camera");
  assert.deepEqual([item.holder, item.destination, item.due_at, item.overdue, item.photo_url], [null, null, null, null, null]);
});

test("a checked out Item shows its holder, destination and whether it is overdue", async () => {
  await checkOut(EVE, { barcodes: [AST(1)], destination: "Hall B", due_at: "2000-01-01T00:00:00Z" });
  await checkOut(EVE, { barcodes: [AST(2)], destination: "Hall C", due_at: "2100-01-01T00:00:00Z" });
  const [late] = await findItems({ barcode: AST(1) });
  const [onTime] = await findItems({ barcode: AST(2) });
  assert.deepEqual([late.holder, late.destination, late.overdue], ["Eve", "Hall B", true]);
  assert.deepEqual([onTime.holder, onTime.overdue], ["Eve", false]);
});

test("filters by status and barcode, newest first", async () => {
  await checkOut(EVE, { barcodes: [AST(1), AST(2)], destination: "Hall B", due_at: "2100-01-01T00:00:00Z" });
  await verify(EVE, 1, [AST(1)]);
  assert.deepEqual((await findItems()).map((i) => i.barcode), [AST(4), AST(3), AST(2), AST(1)]);
  assert.deepEqual((await findItems({ status: "missing" })).map((i) => i.barcode), [AST(2)]);
  assert.deepEqual((await findItems({ status: "available" })).map((i) => i.barcode), [AST(4), AST(3)]);
  assert.deepEqual(await findItems({ barcode: "AST-999999" }), []);
});
