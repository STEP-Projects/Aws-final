import { after, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { AST, BOB, EVE, reset } from "./db.ts";

// fake bucket and credentials: signing a URL is local, nothing is sent to AWS
process.env.S3_BUCKET = "test-bucket";
process.env.S3_REGION = "ap-southeast-1";
process.env.AWS_ACCESS_KEY_ID = "AKIATESTTESTTESTTEST";
process.env.AWS_SECRET_ACCESS_KEY = "test-secret";

const { pool } = await import("../src/lib/db.ts");
const { deleteItem, findItems } = await import("../src/lib/items.ts");
const { checkOut, returnItems, verify } = await import("../src/lib/trips.ts");
const { findMovements } = await import("../src/lib/history.ts");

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
  await checkOut(BOB, { barcodes: [AST(2)], destination: "Hall C", due_at: "2100-01-01T00:00:00Z" });
  const [late] = await findItems({ barcode: AST(1) });
  const [onTime] = await findItems({ barcode: AST(2) });
  assert.deepEqual([late.holder, late.destination, late.overdue], ["Eve", "Hall B", true]);
  assert.deepEqual([onTime.holder, onTime.overdue], ["Bob", false]);
});

test("filters by status and barcode, newest first", async () => {
  await checkOut(EVE, { barcodes: [AST(1), AST(2)], destination: "Hall B", due_at: "2100-01-01T00:00:00Z" });
  await verify(EVE, 1, [AST(1)]);
  assert.deepEqual((await findItems()).map((i) => i.barcode), [AST(4), AST(3), AST(2), AST(1)]);
  assert.deepEqual((await findItems({ status: "missing" })).map((i) => i.barcode), [AST(2)]);
  assert.deepEqual((await findItems({ status: "available" })).map((i) => i.barcode), [AST(4), AST(3)]);
  assert.deepEqual(await findItems({ barcode: "AST-999999" }), []);
});

test("an Item with a photo gets a signed S3 URL for its key, the same all hour so the browser can cache it", async () => {
  await pool.query("UPDATE items SET photo_key = 'items/abc-123' WHERE barcode = $1", [AST(1)]);
  const [item] = await findItems({ barcode: AST(1) });
  const url = new URL(item.photo_url!);
  assert.equal(url.host, "test-bucket.s3.ap-southeast-1.amazonaws.com");
  assert.equal(url.pathname, "/items/abc-123");
  assert.equal(url.searchParams.get("X-Amz-Expires"), "7200");
  assert.equal(url.searchParams.get("response-cache-control"), "private, max-age=3600");
  assert.ok(url.searchParams.get("X-Amz-Signature"));
  // valid for at least an hour from now
  const d = url.searchParams.get("X-Amz-Date")!.replace(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/, "$1-$2-$3T$4:$5:$6Z");
  assert.ok(Date.parse(d) + 7200_000 - Date.now() >= 3600_000 - 5000);
  const [again] = await findItems({ barcode: AST(1) });
  if (new Date().getMinutes() < 59) assert.equal(again.photo_url, item.photo_url); // not across the hour boundary
  assert.equal((await findItems({ barcode: AST(2) }))[0].photo_url, null);
});

test("adding Items: one barcode and photo per unit; a typed Category is reused in any letter case or created", async () => {
  const { addItems } = await import("../src/lib/items.ts");
  const added = await addItems({ name: "Cam X", category: "camera", photoKeys: ["items/a", "items/b"] });
  assert.deepEqual(added.map((a) => a.barcode), [AST(5), AST(6)]);
  const { rows } = await pool.query("SELECT barcode, photo_key, c.name AS category FROM items i JOIN categories c ON c.id = i.category_id WHERE i.id > 4 ORDER BY i.id");
  assert.deepEqual(rows, [
    { barcode: AST(5), photo_key: "items/a", category: "Camera" },
    { barcode: AST(6), photo_key: "items/b", category: "Camera" },
  ]);
  await addItems({ name: "LED panel", category: "Lighting", photoKeys: [null] });
  assert.deepEqual((await pool.query("SELECT name FROM categories ORDER BY id")).rows.map((r) => r.name), ["Camera", "Lighting"]);
});

test("photos for a new batch: one different photo per unit when storage is on, none when it is off", async () => {
  const { photoKeysProblem } = await import("../src/lib/items.ts");
  assert.equal(photoKeysProblem(2, ["items/a", "items/b"], true), null);
  assert.match(photoKeysProblem(2, ["items/a"], true)!, /one photo of each of the 2/);
  assert.match(photoKeysProblem(2, ["items/a", "items/a"], true)!, /its own photo/);
  assert.equal(photoKeysProblem(3, [], false), null);
  assert.match(photoKeysProblem(1, ["items/a"], false)!, /storage is off/);
});

test("deleting an Item: refused while it is out, then gone from lists and Check out, history kept", async () => {
  await checkOut(EVE, { barcodes: [AST(1)], destination: "Hall B", due_at: "2030-01-01T10:00:00Z" });
  assert.equal(await deleteItem(AST(1)), "in_use", "not while it is checked out");
  await returnItems(EVE, [AST(1)], "good");

  assert.equal(await deleteItem(AST(1)), "ok");
  assert.equal(await deleteItem(AST(1)), "not_found", "already deleted");
  assert.equal(await deleteItem("AST-999999"), "not_found");
  assert.deepEqual(await findItems({ barcode: AST(1) }), [], "gone from lists, Stock and scanning");
  assert.equal((await findItems()).length, 3);

  const r = await checkOut(BOB, { barcodes: [AST(1)], destination: "Hall C", due_at: "2030-01-01T10:00:00Z" });
  assert.deepEqual(r, { ok: false, reason: "items", unknown: [AST(1)], unavailable: [] }, "its barcode can't be checked out");
  assert.equal((await findMovements({ id: EVE, role: "employee" }, { barcode: AST(1) })).length, 2, "its history stays");
});

test("an Item being checked out at the same moment as its delete ends up either deleted or out, never both", async () => {
  for (let n = 0; n < 5; n++) {
    await reset();
    const [del, out] = await Promise.all([deleteItem(AST(1)), checkOut(EVE, { barcodes: [AST(1)], destination: "Hall B", due_at: "2030-01-01T10:00:00Z" })]);
    assert.notEqual(del === "ok", out.ok, `round ${n}: exactly one wins`);
  }
});
