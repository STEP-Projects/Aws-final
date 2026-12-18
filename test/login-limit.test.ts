import { after, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { reset } from "./db.ts";

const { pool } = await import("../src/lib/db.ts");
const { allowAttempt, clearAttempts, clientIp, MAX_PER_EMAIL, MAX_PER_IP } = await import("../src/lib/login-limit.ts");

const tries = async (n: number, email: string, ip: string | null) => {
  const out: boolean[] = [];
  for (let i = 0; i < n; i++) out.push(await allowAttempt(email, ip));
  return out;
};

beforeEach(reset);
after(() => pool.end());

test(`allows ${MAX_PER_EMAIL} attempts per email, then refuses; other emails are not affected`, async () => {
  const r = await tries(MAX_PER_EMAIL + 2, "eve@demo.com", "203.0.113.1");
  assert.deepEqual(r, [...Array(MAX_PER_EMAIL).fill(true), false, false]);
  assert.equal(await allowAttempt("bob@demo.com", "203.0.113.2"), true);
  // refused attempts are not kept, so hammering a locked account doesn't extend the lock
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM login_attempts WHERE email = 'eve@demo.com'")).rows[0].n, MAX_PER_EMAIL);
});

test("many attempts fired at once still let at most the limit through", async () => {
  const r = await Promise.all(Array.from({ length: 20 }, () => allowAttempt("eve@demo.com", null)));
  assert.ok(r.filter(Boolean).length <= MAX_PER_EMAIL, `${r.filter(Boolean).length} got through`);
});

test(`one IP trying many accounts is refused after ${MAX_PER_IP} attempts`, async () => {
  for (let i = 0; i < MAX_PER_IP; i++) assert.equal(await allowAttempt(`user${i}@demo.com`, "203.0.113.9"), true);
  assert.equal(await allowAttempt("another@demo.com", "203.0.113.9"), false);
  assert.equal(await allowAttempt("another@demo.com", "203.0.113.10"), true);
});

test("a correct password clears that account's count; attempts older than the window don't count", async () => {
  await tries(MAX_PER_EMAIL, "eve@demo.com", null);
  await clearAttempts("eve@demo.com");
  assert.equal(await allowAttempt("eve@demo.com", null), true);
  await tries(MAX_PER_EMAIL, "bob@demo.com", null);
  await pool.query("UPDATE login_attempts SET at = now() - interval '16 minutes' WHERE email = 'bob@demo.com'");
  assert.equal(await allowAttempt("bob@demo.com", null), true);
});

test("clientIp takes the entry our proxy appended, not one the client sent", () => {
  const req = (xff?: string) => new Request("http://x/", { headers: xff ? { "x-forwarded-for": xff } : {} });
  assert.equal(clientIp(req("1.2.3.4, 198.51.100.7")), "198.51.100.7");
  assert.equal(clientIp(req("198.51.100.7")), "198.51.100.7");
  assert.equal(clientIp(req()), null);
});
