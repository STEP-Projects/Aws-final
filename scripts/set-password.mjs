// Usage: node --env-file=.env.local scripts/set-password.mjs <email> <new-password>
// Docker: docker compose exec app node scripts/set-password.mjs <email> <new-password>
import bcrypt from "bcryptjs";
import pg from "pg";

const [email, password] = process.argv.slice(2);
if (!email || !password || password.length < 8) {
  console.error("Usage: scripts/set-password.mjs <email> <new-password (8+ chars)>");
  process.exit(1);
}
const db = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_SSL === "false" ? false : { rejectUnauthorized: false },
});
await db.connect();
const { rowCount } = await db.query("UPDATE users SET password_hash = $1 WHERE email = lower($2)", [await bcrypt.hash(password, 10), email]);
await db.end();
if (!rowCount) {
  console.error(`No user with email ${email}`);
  process.exit(1);
}
console.log(`Password changed for ${email}`);
