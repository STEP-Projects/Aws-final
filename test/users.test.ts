import { after, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { AST, BOB, EVE, reset } from "./db.ts";

const { pool } = await import("../src/lib/db.ts");
const { checkOut, addToTrip, returnItems } = await import("../src/lib/trips.ts");
const { createUser, isActive, listPeople, setDeactivated, setRestricted } = await import("../src/lib/users.ts");

const DUE = "2030-01-01T10:00:00Z";
const ADMIN = { id: 99, role: "admin" } as const;
const MANAGER = { id: 98, role: "inventory_manager" } as const;
beforeEach(reset);
after(() => pool.end());

test("a manager creates employee accounts only; an admin also creates managers; emails are unique", async () => {
  const pw = { password: "longenough" };
  assert.equal((await createUser(MANAGER, { name: "Ann", email: "Ann@Test", role: "employee", ...pw })).ok, true);
  assert.deepEqual(await createUser(MANAGER, { name: "Max", email: "max@test", role: "inventory_manager", ...pw }), { ok: false, reason: "not_allowed" });
  assert.equal((await createUser(ADMIN, { name: "Max", email: "max@test", role: "inventory_manager", ...pw })).ok, true);
  assert.deepEqual(await createUser(ADMIN, { name: "Ann 2", email: "ann@test", role: "employee", ...pw }), { ok: false, reason: "exists" }, "emails compare in lower case");

  assert.deepEqual((await listPeople(MANAGER)).map((p) => p.name), ["Ann", "Bob", "Eve"], "managers see employees");
  assert.deepEqual((await listPeople(ADMIN)).map((p) => p.role).sort(), ["employee", "employee", "employee", "inventory_manager"]);
});

test("a restricted employee can't Check out or add Items, but can still Return; lifting it allows Check out again", async () => {
  await checkOut(EVE, { barcodes: [AST(1)], destination: "Hall B", due_at: DUE });
  assert.equal(await setRestricted(EVE, true), true);
  assert.deepEqual(await addToTrip(EVE, 1, [AST(2)]), { ok: false, reason: "restricted" });
  assert.deepEqual(await returnItems(EVE, [AST(1)], "good"), { returned: 1, skipped: [] });
  assert.deepEqual(await checkOut(EVE, { barcodes: [AST(2)], destination: "Hall C", due_at: DUE }), { ok: false, reason: "restricted" });
  const [eve] = (await listPeople(MANAGER)).filter((p) => p.name === "Eve");
  assert.equal(eve.restricted, true);

  await setRestricted(EVE, false);
  assert.ok((await checkOut(EVE, { barcodes: [AST(2)], destination: "Hall C", due_at: DUE })).ok);
});

test("deactivate instead of delete: who may deactivate whom, and the account stops being active", async () => {
  await createUser(ADMIN, { name: "Max", email: "max@test", role: "inventory_manager", password: "longenough" });
  const maxId = (await pool.query("SELECT id FROM users WHERE email='max@test'")).rows[0].id;

  assert.equal(await setDeactivated(MANAGER, maxId, true), false, "a manager can't deactivate a manager");
  assert.equal(await setRestricted(maxId, true), false, "only employees can be restricted");
  assert.equal(await setDeactivated({ id: EVE, role: "inventory_manager" }, EVE, true), false, "nobody deactivates themselves");
  assert.equal(await setDeactivated(MANAGER, BOB, true), true);
  assert.equal(await isActive(BOB), false);
  assert.equal(await isActive(EVE), true);
  assert.equal(await setDeactivated(ADMIN, maxId, true), true);
  assert.equal(await setDeactivated(ADMIN, BOB, false), true);
  assert.equal(await isActive(BOB), true);
  assert.equal(await isActive(12345), false, "an unknown id is not active");
});
