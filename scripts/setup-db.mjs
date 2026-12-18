// Usage: node --env-file=.env.local scripts/setup-db.mjs   (creates tables + demo users/items; safe to re-run)
import fs from "node:fs";
import bcrypt from "bcryptjs";
import pg from "pg";

const db = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_SSL === "false" ? false : { rejectUnauthorized: false },
});
await db.connect();
await db.query(fs.readFileSync(new URL("../db/schema.sql", import.meta.url), "utf8"));

const hash = await bcrypt.hash("password123", 10);
const users = [
  ["Eve Employee", "employee@demo.com", "employee"],
  ["Ivan Inventory", "manager@demo.com", "inventory_manager"],
  ["Ada Admin", "admin@demo.com", "admin"],
  ["Max Management", "management@demo.com", "management"],
];
for (const [name, email, role] of users)
  await db.query("INSERT INTO users (name,email,password_hash,role) VALUES ($1,$2,$3,$4) ON CONFLICT (email) DO NOTHING", [name, email, hash, role]);

if (process.argv.includes("--no-demo-items") === false) {
  const cats = ["Camera", "Battery", "Tripod", "Microphone"];
  for (const c of cats) await db.query("INSERT INTO categories (name) VALUES ($1) ON CONFLICT DO NOTHING", [c]);
  const { rows } = await db.query("SELECT count(*)::int AS n FROM items");
  if (rows[0].n === 0) {
    const demo = [["Sony A7 IV", "Camera", 2], ["NP-FZ100 Battery", "Battery", 4], ["Manfrotto Tripod", "Tripod", 2], ["Rode Wireless Mic", "Microphone", 2]];
    for (const [name, cat, qty] of demo)
      await db.query(
        `WITH n AS (SELECT nextval('items_id_seq') AS id FROM generate_series(1,$3::int))
         INSERT INTO items (id, barcode, name, category_id) SELECT id, 'AST-' || lpad(id::text,6,'0'), $1, (SELECT id FROM categories WHERE name=$2) FROM n`,
        [name, cat, qty],
      );
  }
}
await db.end();
console.log("DB ready. Demo logins: employee@demo.com / manager@demo.com / admin@demo.com / management@demo.com, password: password123");
