# Code map: what does what

One Next.js 16 app (App Router, TypeScript, Tailwind 4). The same app serves the phone scanner, the admin screens and the REST API. Domain words are in [`GLOSSARY.md`](../GLOSSARY.md), tables in [`DATABASE.md`](DATABASE.md).

## How a request flows

```mermaid
flowchart LR
  subgraph Browser["Browser / installed PWA"]
    P["Page<br/>src/app/*/page.tsx"] --> A["api()<br/>src/lib/api.ts"]
  end
  A -- "fetch + session cookie" --> R["Route handler<br/>src/app/api/**/route.ts"]
  R --> G["guard(roles)<br/>src/lib/auth.ts"]
  R --> Z["zod: validate body"]
  R --> T["Trip lifecycle<br/>src/lib/trips.ts"]
  R --> I["findItems()<br/>src/lib/items.ts"]
  T --> DB[("PostgreSQL<br/>src/lib/db.ts")]
  I --> DB
  I --> S3["S3 signed URLs<br/>src/lib/s3.ts"]
  P -. "import type (response types)" .-> R
```

Every route handler follows the same order: **guard → parse with zod → call a lib module (or one SQL query) → `Response.json`**. Business rules live in `src/lib`, not in route handlers or pages.

## Folders and files

```
db/schema.sql              all tables (see docs/DATABASE.md)
scripts/setup-db.mjs       create tables + demo users/categories/items
scripts/set-password.mjs   change one user's password (no password screen yet)
amplify.yml                AWS Amplify build (see docs/DEPLOY.md, part A)
Dockerfile, docker-compose.yml, Caddyfile   Docker version: Postgres + app + HTTPS (docs/DEPLOY.md, part B)
test/                      node:test integration tests on a real Postgres (npm test)
public/sw.js               minimal service worker (installable PWA; caches nothing)
public/icon-*.png          PWA icons
src/
  lib/                     server-side logic and shared helpers
    db.ts                  pg Pool (one per process) + tx() transaction helper
    auth.ts                JWT session cookie (jose), getSession(), guard(...roles)
    login-limit.ts         limits sign-in attempts per email and IP (table login_attempts)
    trips.ts               Trip lifecycle: openTrips, checkOut, addToTrip, verify, returnItems, reportMissing, writeOff
    history.ts             findMovements, findTrips, findTrip: Movements and Trip history (who may see whose)
    users.ts               accounts: listPeople, createUser, setRestricted, setDeactivated, isActive (checked by guard() on every request)
    items.ts               findItems({ barcode?, status? }) + the Item type
    s3.ts                  presigned PUT (upload) and GET (view) URLs for item photos
    api.ts                 browser side: api<T>() fetch helper, useMe(), logout()
  components/
    Scanner.tsx            camera barcode scanner (@zxing/browser) + typed fallback
    RegisterSW.tsx         registers public/sw.js
    TripHistory.tsx        History on both screens: Trip list (red Missing/written off, yellow damaged, green all good) → one Trip's Items
    ItemRow.tsx            Thumb + Row: an Item with its photo in a list
  app/
    layout.tsx             <html>, fonts, viewport (light colour scheme), PWA meta
    globals.css            Tailwind + touch-target minimums
    manifest.ts            PWA manifest
    page.tsx               "/" redirects: employee → /scan, everyone else → /admin
    login/page.tsx         sign-in form
    scan/page.tsx          phone screen: Check out / Verify / Return tabs
    admin/page.tsx         Dashboard / Items / Categories / History tabs
    admin/labels/page.tsx  printable Code128 labels for every Item (jsbarcode)
    api/                   REST API, one folder per path (table below)
```

## REST API

`admin` passes every role check. "Signed in" means any role. Request bodies are validated with zod; a bad body gets a 400 with `{ error }`.

| Method & path | Who | What it does | Code it calls |
|---|---|---|---|
| `POST /api/auth/login` | anyone | check email + bcrypt password, set the `session` cookie (12 h); `429` after 5 tries per email (50 per IP) in 15 min | `allowAttempt`, `setSession` |
| `POST /api/auth/logout` | anyone | delete the cookie | |
| `GET /api/me` | signed in | who am I (`{ id, name, role }`) | `guard` |
| `GET /api/items?status=` | signed in | all Items, newest first, with holder, overdue, photo URL | `findItems` |
| `POST /api/items` | inventory_manager | `{ name, category, quantity, photo_keys }`: `quantity` Items, each with its own barcode and its own photo (one key per unit, required when S3 is on); `category` is typed: reused in any letter case, or created | `addItems` |
| `GET /api/items/[barcode]` | signed in | one Item (used when scanning), 404 if unknown or deleted | `findItems` |
| `POST /api/items/[barcode]` `{deleted:true}` | inventory_manager, admin | delete the Item, history kept; 409 while it is out or Missing | `deleteItem` |
| `GET /api/categories` | signed in | categories with item counts | SQL in route |
| `POST /api/categories` | inventory_manager | add a category (409 if the name exists) | SQL in route |
| `GET /api/checkout` | signed in | my open Trips with the Items still out, `verified` and photo URLs (scan screen) | `openTrips` |
| `POST /api/checkout` | employee, inventory_manager | `{ barcodes, destination, due_at }`: start a Trip (201); `{ barcodes, trip_id }`: add forgotten Items before Verify (200). 409 `{ unknown, unavailable }`, 409 when a Trip is already open or already verified, 404 if not my open Trip | `checkOut`, `addToTrip` |
| `POST /api/verify` | employee, inventory_manager | Verify a Trip: unscanned Items → Missing (404 if not my open Trip) | `verify` |
| `POST /api/checkin` | employee, inventory_manager | Return Items with a condition; closes finished Trips | `returnItems` |
| `POST /api/missing` | employee, inventory_manager | end of Return: `{ trip_id }` → my Trip's Items not brought back become Missing, `{ missing }`; 404 if not my open Trip | `reportMissing` |
| `GET /api/trips?all=1` | signed in | my Trips, newest first, with Item / Missing / written-off / damaged counts; `all=1` = everyone's, for inventory_manager, admin only | `findTrips` |
| `GET /api/trips/[id]` | signed in (own Trip; inventory_manager, admin any) | one Trip with what became of each Item; 404 otherwise | `findTrip` |
| `POST /api/writeoff` | inventory_manager | Write-off a Missing Item after compensation: `{ barcode, notes }` → `{ trip_closed }`, 404 if not Missing | `writeOff` |
| `GET /api/users` | inventory_manager | People: admins see everyone, managers see employees, with open Trip, Items out, Missing, restricted, deactivated | `listPeople` |
| `POST /api/users` | inventory_manager | create an account `{ name, email, role, password }`: managers → employee only, admins → manager or employee; 409 if the email exists | `createUser` |
| `POST /api/users/[id]` | inventory_manager | `{ restricted }`: block an employee from Check out, or lift it; `{ deactivated }`: account can't sign in, or reactivate (same who-manages-whom rule, never yourself); admin only, for managers and employees: `{ email }`, `{ password }` (reset), `{ deleted: true }` (data kept; 409 during an open Trip) | `setRestricted`, `setDeactivated`, `setEmail`, `setPassword`, `deleteUser` |
| `GET /api/dashboard` | inventory_manager | counts + out/overdue/missing lists | `findItems` |
| `GET /api/history?barcode=&mine=1` | signed in (inventory_manager, admin see everyone's; any other role only its own; `mine=1` = only mine) | last 200 Movements, newest first (no screen uses it since History became Trip-based) | `findMovements` |
| `POST /api/upload` | inventory_manager | presigned S3 PUT URL for a photo (501 if `S3_BUCKET` is empty) | `putUrl` |

Every route whose response a page reads **exports that response's type** (for example `Dashboard` in `api/dashboard/route.ts`, `ReturnResponse` in `api/checkin/route.ts`; Item lists use `Item` from `src/lib/items.ts`), and pages import it with `import type`. `api()` returns `unknown` unless you name the type, so renaming a field breaks `tsc` instead of the page.

Where a route builds its response from a lib function or an object literal, `satisfies` checks it. Where it returns raw SQL rows (categories, history), the type is put on the query (`pool.query<Category>`): that **declares** the shape but can't check it against the SQL, so keep the `SELECT` columns and the type in step by hand.

## Pages and who sees them

| Page | Who | Talks to |
|---|---|---|
| `/login` | anyone | `POST /api/auth/login` |
| `/scan` | made for employees (any signed-in user can open it). The step follows the open Trip: Check out → (add forgotten Items) → Verify → Return; bottom bar Scan / Stock (free vs out and who has it, by Category, with search) / My items / History (my Trips; tap one for its Items) | items, items/[barcode], checkout, verify, checkin, missing, trips, trips/[id] |
| `/admin` | inventory_manager, admin (tap an Item's name for its details: photo, status, history, Print its label, Delete item) | dashboard, items, items/[barcode], categories, history, trips, trips/[id], writeoff, upload, users |
| `/admin/labels?barcodes=` | signed in | items: labels for the picked Items (reprint a worn label with the same barcode), width 30–100 mm, photo on/off |

Pages are client components (`"use client"`). `useMe()` loads `/api/me` and sends the user to `/login` if there's no session.

## Photos (S3)

1. Admin picks a file → `POST /api/upload` returns `{ key, url }`.
2. The browser `PUT`s the file straight to S3 with that URL (the server never handles the bytes).
3. `POST /api/items` saves `photo_keys` (one per unit).
4. `findItems` turns `photo_key` into a 1-hour signed GET URL.

The bucket needs a CORS rule that allows `PUT` from the app's origin. Credentials come from the Amplify compute role, never from keys in the code.

## Security headers

`next.config.ts` adds these to every response: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY` plus CSP `frame-ancestors 'none'` (no other site may frame the app), `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(self), microphone=(), geolocation=()`, and in production `Strict-Transport-Security` (one year). Every `/api/*` answer also gets `Cache-Control: no-store`. `X-Powered-By` is off.

There is no full Content-Security-Policy yet: Next.js inline scripts would need a per-request nonce. If you add an iframe, a third-party script, or the microphone, change these first.

## Environment variables

See [`.env.example`](../.env.example): `DATABASE_URL`, `DATABASE_SSL` (`false` only for local Postgres), `AUTH_SECRET` (32+ random chars), `S3_REGION` (the bucket's region), `S3_BUCKET` (empty = no photo uploads). Tests use `TEST_DATABASE_URL`.

## Recipes

**Add an API endpoint**
1. `src/app/api/<path>/route.ts`: `export async function GET/POST`.
2. First line: `const s = await guard("role", ...); if (s instanceof Response) return s;`
3. Validate the body with zod `safeParse`; 400 on failure.
4. Put rules in `src/lib/<module>.ts`, not in the route. Anything that changes Item status goes in `src/lib/trips.ts`.
5. `export type <Name>Response = ...` and `Response.json(x satisfies <Name>Response)`.
6. Add a test in `test/` if it touches the database.

**Change the database**
1. Edit `db/schema.sql` for new databases **and** write the `ALTER TABLE` for existing ones (RDS); there's no migration tool.
2. Update `docs/DATABASE.md`.
3. Update `test/db.ts` if the seed data needs it, then run `npm test`.

**Use Next.js APIs**: this is Next 16. Read `node_modules/next/dist/docs/` first (`params` and `cookies()` are async; `cacheComponents` is on, so the previous page stays mounted but hidden after navigation).

## Checks to run before a PR

```bash
npx tsc --noEmit
npx eslint src test
npm run build
TEST_DATABASE_URL=postgres://postgres@localhost:5432/assets_test npm test   # database name must end in _test
```
