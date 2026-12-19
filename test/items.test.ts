import { after, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { AST, BOB, EVE, reset } from "./db.ts";

// fake bucket and credentials: signing a URL is local, nothing is sent to AWS
process.env.S3_BUCKET = "test-bucket";
process.env.S3_REGION = "ap-southeast-1";
process.env.AWS_ACCESS_KEY_ID = "AKIATESTTESTTESTTEST";
process.env.AWS_SECRET_ACCESS_KEY = "test-secret";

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

test("an Item with a photo gets a signed, 1-hour S3 URL for its key", async () => {
  await pool.query("UPDATE items SET photo_key = 'items/abc-123' WHERE barcode = $1", [AST(1)]);
  const [item] = await findItems({ barcode: AST(1) });
  const url = new URL(item.photo_url!);
  assert.equal(url.host, "test-bucket.s3.ap-southeast-1.amazonaws.com");
  assert.equal(url.pathname, "/items/abc-123");
  assert.equal(url.searchParams.get("X-Amz-Expires"), "3600");
  assert.ok(url.searchParams.get("X-Amz-Signature"));
  assert.equal((await findItems({ barcode: AST(2) }))[0].photo_url, null);
});
