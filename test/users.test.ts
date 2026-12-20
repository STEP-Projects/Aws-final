import { after, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { AST, BOB, EVE, reset } from "./db.ts";

const { pool } = await import("../src/lib/db.ts");
const { checkOut, addToTrip, returnItems } = await import("../src/lib/trips.ts");
const { createUser, deleteUser, isActive, listPeople, setDeactivated, setEmail, setPassword, setRestricted } = await import("../src/lib/users.ts");
const bcrypt = (await import("bcryptjs")).default;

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

test("only an admin changes emails; a manager resets employees' passwords, an admin also managers'; never their own or an admin's", async () => {
  const adminId = (await createUser(ADMIN, { name: "Max", email: "max@test", role: "inventory_manager", password: "longenough" })) as { id: number };
  await pool.query("INSERT INTO users (name, email, password_hash, role) VALUES ('Ada', 'ada@test', 'x', 'admin')");
  const ada = (await pool.query("SELECT id FROM users WHERE email = 'ada@test'")).rows[0].id;

  assert.equal(await setEmail(MANAGER, EVE, "eve2@test"), "not_found", "a manager can't change emails");
  assert.equal(await setEmail(ADMIN, EVE, "Eve2@Test"), "ok");
  assert.equal((await pool.query("SELECT email FROM users WHERE id = $1", [EVE])).rows[0].email, "eve2@test", "stored lower-case");
  assert.equal(await setEmail(ADMIN, EVE, "bob@test"), "exists", "emails stay unique");
  assert.equal(await setEmail(ADMIN, adminId.id, "max2@test"), "ok", "an admin changes a manager's email");
  assert.equal(await setEmail({ id: ada, role: "admin" }, ada, "me@test"), "not_found", "not your own");
  assert.equal(await setEmail(ADMIN, ada, "ada2@test"), "not_found", "not another admin (super admin is future scope)");

  assert.equal(await setPassword(MANAGER, BOB, "newpassword"), true, "a manager resets an employee's password");
  const { password_hash } = (await pool.query("SELECT password_hash FROM users WHERE id = $1", [BOB])).rows[0];
  assert.ok(await bcrypt.compare("newpassword", password_hash));
  assert.equal(await setPassword(MANAGER, adminId.id, "newpassword"), false, "not a manager's");
  assert.equal(await setPassword({ id: adminId.id, role: "inventory_manager" }, adminId.id, "newpassword"), false, "not your own");
  assert.equal(await setPassword(ADMIN, adminId.id, "newpassword"), true, "an admin resets a manager's");
  assert.equal(await setPassword(ADMIN, ada, "newpassword"), false, "not an admin's");
});

test("delete keeps the data: refused during an open Trip, then hidden, can't sign in, email free again, history kept", async () => {
  await checkOut(EVE, { barcodes: [AST(1)], destination: "Hall B", due_at: DUE });
  assert.equal(await deleteUser(MANAGER, EVE), "not_found", "only an admin deletes");
  assert.equal(await deleteUser(ADMIN, EVE), "open_trip");
  await returnItems(EVE, [AST(1)], "good");

  assert.equal(await deleteUser(ADMIN, EVE), "ok");
  assert.equal(await deleteUser(ADMIN, EVE), "not_found", "already deleted");
  assert.equal(await isActive(EVE), false);
  assert.deepEqual((await listPeople(ADMIN)).map((p) => p.name), ["Bob"], "gone from People");
  assert.equal(await setDeactivated(ADMIN, EVE, false), false, "a deleted account can't be reactivated");
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM trips WHERE user_id = $1", [EVE])).rows[0].n, 1, "Trips kept");
  assert.equal((await createUser(ADMIN, { name: "Eve again", email: "eve@test", role: "employee", password: "longenough" })).ok, true, "email reusable");
});

test("delete and Check out at the same moment: never a deleted account holding Items", async () => {
  for (let i = 0; i < 5; i++) {
    await reset();
    const [del, out] = await Promise.all([deleteUser(ADMIN, EVE), checkOut(EVE, { barcodes: [AST(1)], destination: "Hall B", due_at: DUE })]);
    assert.ok((del === "ok" && !out.ok) || (del === "open_trip" && out.ok), `got delete=${del}, checkOut ok=${out.ok}`);
  }
  await setDeactivated(ADMIN, BOB, true);
  assert.deepEqual(await checkOut(BOB, { barcodes: [AST(2)], destination: "Hall C", due_at: DUE }), { ok: false, reason: "restricted" }, "a deactivated account can't Check out");
});
