// Test database: a real Postgres, wiped and seeded before each test.
import fs from "node:fs";
import pg from "pg";

const url = process.env.TEST_DATABASE_URL;
if (!url) throw new Error("Set TEST_DATABASE_URL, e.g. postgres://postgres@localhost:54329/assets_test");
// guard against wiping a real database: the name must end in _test
if (!new URL(url).pathname.endsWith("_test")) throw new Error(`Refusing to wipe ${new URL(url).pathname}: database name must end in _test`);

process.env.DATABASE_URL = url;
process.env.DATABASE_SSL ??= "false";

const schema = fs.readFileSync(new URL("../db/schema.sql", import.meta.url), "utf8");

export const EVE = 1;
export const BOB = 2;

/** Empty schema with two employees, one Category and four Available Items AST-000001..4. */
export async function reset() {
  const c = new pg.Client({ connectionString: url, ssl: false });
  await c.connect();
  await c.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
  await c.query(schema);
  await c.query(`INSERT INTO users (name, email, password_hash, role) VALUES
    ('Eve', 'eve@test', 'x', 'employee'), ('Bob', 'bob@test', 'x', 'employee')`);
  await c.query("INSERT INTO categories (name) VALUES ('Camera')");
  await c.query(`INSERT INTO items (barcode, name, category_id)
    SELECT 'AST-' || lpad(n::text, 6, '0'), 'Cam ' || n, 1 FROM generate_series(1, 4) n`);
  await c.end();
}

export const AST = (n: number) => `AST-${String(n).padStart(6, "0")}`;
