# Project context (read this first)

Final project: **Asset Tracking & Equipment Management Platform**. Presentation: **Dec 21, 2026** (5 min + Q&A).
Repo: https://github.com/STEP-Projects/Aws-final

Employees take company equipment (cameras, batteries, tripods...) to events. Each physical piece has its own barcode. The app records who took what, where, when it's due back, what went missing at the event, and when it came back.

**Read next, in this order:**
1. [`GLOSSARY.md`](GLOSSARY.md): the domain words (Item, Trip, Check out, Verify, Return, Movement). Use them exactly.
2. [`docs/CODEMAP.md`](docs/CODEMAP.md): what every file does, every API route, request flow, recipes.
3. [`docs/DATABASE.md`](docs/DATABASE.md): tables, primary/foreign keys, relationships, the rules the code keeps.
4. [`docs/DEPLOY.md`](docs/DEPLOY.md): deploying, step by step: AWS (RDS + S3 + Amplify) or Docker on any server.

## Decisions already made (do not re-debate)
- **PWA, not a native app.** Installable, camera scanning in the browser. The lecturer confirmed a PWA counts as a mobile app (bonus marks).
- **One Next.js 16 app** (App Router, TypeScript, Tailwind 4) serves the employee scanner (`/scan`), the admin back end (`/admin`) and the REST API (`src/app/api/**`).
- **AWS**: PostgreSQL on **RDS**, item photos on **S3**, hosting on **Amplify**. Code on **GitHub**.
- Raw SQL with `pg` (no ORM). Auth = signed JWT in an httpOnly cookie (`jose`), passwords hashed with `bcryptjs`.
- Barcodes: each physical unit gets its own `AST-000123`, Code128, scanned with `@zxing/browser`, drawn with `jsbarcode`.
- **All Item status changes go through `src/lib/trips.ts`.** Screens read Items through `findItems()` in `src/lib/items.ts`; the only other reads of `items` are inside `trips.ts` transactions and the dashboard, category and history counts/joins.
- **Light theme only** (no dark palette yet). **No write-off** for Missing Items yet (see next tasks).
- **The scan screen keeps its state in `useState`, on purpose.** An architecture review suggested a reducer and deleting the client's "must be Available" check; rejected because that check gives instant feedback per scan from the status the server just returned (the server's 409 only comes at submit), and the screen has a single caller. Don't re-suggest it unless the screen gets a second caller.
- **Next.js 16 differs from older versions.** Read `node_modules/next/dist/docs/` before using a Next API (`params` and `cookies()` are async; `cacheComponents` is on).

## Roles
| Role | Can |
|---|---|
| employee | Check out, Verify, Return (`/scan`) |
| inventory_manager | the above, plus add Categories and Items, print labels, dashboard, history |
| management | read-only dashboard and history |
| admin | everything |

## Run it locally
1. `npm install`
2. Copy `.env.example` to `.env.local` and fill it in (local Postgres: `DATABASE_SSL=false`, `AUTH_SECRET` = `openssl rand -hex 32`).
3. `node --env-file=.env.local scripts/setup-db.mjs` (tables, demo users, demo items)
4. `npm run dev`, open http://localhost:3000
5. Demo logins, password `password123`: `employee@demo.com`, `manager@demo.com`, `admin@demo.com`, `management@demo.com`
6. Tests: create an empty database whose name ends in `_test`, then
   `TEST_DATABASE_URL=postgres://postgres@localhost:5432/assets_test npm test`
   (it wipes and reseeds that database for every test and refuses any other name).

The phone camera only works over HTTPS (or localhost). To try it on a phone before deploying, use the deployed Amplify URL.

## Status (Dec 19, 2026)
- [x] Schema, auth, all REST endpoints
- [x] UI: login, scanner (`/scan`), admin (`/admin`), label printing; reviewed at 375/1280 px, 44 px touch targets, keyboard-scrollable tables
- [x] PWA manifest, icons, minimal service worker
- [x] Trip lifecycle and Item queries in `src/lib`, typed API responses, 15 integration tests (`npm test`)
- [x] Everything above merged to `main` (PR #1 UI pass, PR #2 refactor + tests)
- [ ] AWS: RDS, S3, Amplify (task 1 below)
- [ ] Tested on a real phone over HTTPS
- [ ] Demo script and slides

## Next tasks (in priority order)

Each task: what to do, and how you know it's done. Take one, make a branch, open a PR.

1. **Deploy to AWS** (needs someone with the AWS account). Follow [`docs/DEPLOY.md`](docs/DEPLOY.md) part A; `amplify.yml` is already in the repo. For a server or lab machine instead, part B (Docker) is ready and tested.
   - RDS PostgreSQL (smallest instance), security group that lets Amplify connect; run `scripts/setup-db.mjs` against it, then change the demo passwords.
   - S3 bucket (private, block public access on) with a CORS rule allowing `PUT` from the Amplify URL; set `S3_BUCKET`.
   - Amplify app connected to this GitHub repo, branch `main`; set every variable from `.env.example`. Give Amplify's compute role `s3:PutObject` and `s3:GetObject` on the bucket (no access keys in code).
   - **Done when:** you can sign in on the Amplify HTTPS URL, check out, verify, return, and add an Item with a photo.
2. **Test on real phones** (Android Chrome and iPhone Safari) on the Amplify URL: install to home screen, scan a printed label, run the full flow. **Done when:** every step works on both, or each problem is written up as an issue.
3. **Demo script + slides** for Dec 21: 5 minutes, show the problem, the scan flow on a phone, the dashboard catching a missing Item, the AWS architecture. **Done when:** rehearsed once within 5 minutes.
4. **CI**: GitHub Actions workflow running `npx tsc --noEmit`, `npx eslint src test`, `npm run build` and `npm test` (with a `postgres` service container and `TEST_DATABASE_URL=.../assets_test`) on every PR. **Done when:** a PR shows a green check.
5. **Pin the RDS TLS certificate**: `src/lib/db.ts` uses `rejectUnauthorized: false`, so someone in the network path could pose as the database (the Dec 19 security check left this open: it needs testing against the real RDS). Load the AWS RDS CA bundle instead. **Done when:** the app connects to RDS with `rejectUnauthorized: true`.
6. **User management**: there is no screen to add or remove users or change a password; users only come from `scripts/setup-db.mjs`. Add an admin-only Users tab + `POST /api/users`. **Done when:** an admin can add an employee who can then sign in.
7. ~~**Login rate limiting**~~ Done: more than 5 attempts per email or 50 per IP in 15 minutes get `429` (`src/lib/login-limit.ts`, table `login_attempts`). An existing database needs `scripts/setup-db.mjs` run once more.
8. **Write-off for lost Items**: a Missing Item that never comes back keeps its Trip open forever. Needs a decision first (new status `lost`? who may do it?), then a change in `src/lib/trips.ts` + `GLOSSARY.md` + `docs/DATABASE.md` + tests.
9. **Edit or retire Items**: no way to fix a typo in an Item name or take a broken Item out of use.
10. **Small things**: admin tab in the URL (`?tab=`) so reload/back keeps it; history shows only the last 200 Movements (no paging); delete template leftovers in `public/` (`file.svg`, `globe.svg`, `next.svg`, `vercel.svg`, `window.svg`); delete the merged remote branches `fix/admin-stale-data`, `fix/a11y-forms`, `fix/scanner-strict-mode`.

## Rules for people and AI tools working on this repo
- **Never commit to `main`.** Make a branch (`fix/...`, `feat/...`, `docs/...`), open a PR.
- **One commit per change.** Each message says what changed and what did not.
- **Before a PR:** `npx tsc --noEmit`, `npx eslint src test`, `npm run build`, `npm test`. Say in the PR what you tested and what you could not test.
- **Test against real Postgres, not mocks.** Never point `TEST_DATABASE_URL` at RDS or the demo database.
- **Status changes only in `src/lib/trips.ts`.** Don't write `UPDATE items SET status` anywhere else.
- **Use the GLOSSARY words** in code, UI text and commits. If a new concept appears, add it to `GLOSSARY.md` in the same PR.
- **Schema change = `db/schema.sql` + an `ALTER TABLE` for existing databases + `docs/DATABASE.md`.**
- **Update this file** when a task is done or a decision changes.
- **Don't re-debate the decisions above**; if one really must change, say why in the PR.

## How it was tested
- `npm test`: 15 integration tests on real Postgres: login limit (per email, per IP, parallel attempts, window, reset), Check out (incl. two people checking out the same Item at once), all-or-nothing rejection, Verify/Missing/restore, someone else's or a closed Trip, Return closing the Trip, `findItems` filters, overdue and signed photo URLs.
- End to end in a browser (Playwright + Brave headless, fake camera) against the production build: login, check out, unknown and already-out scans, 409 body, 403 for employees on the dashboard, Verify with a Missing Item, dashboard counts, history, Return of a Missing Item as damaged, Trip closing. That script isn't in the repo (it would need `playwright-core` as a dev dependency).
- UI checked at 375, 640 and 1280 px, light and dark system settings, touch emulation: dark-mode phones showed white-on-white text (fixed by going light only), admin scrolled sideways on phones, low contrast, small touch targets; all fixed in PR #1.
- **Not tested yet:** a real phone camera, iOS Safari, the Amplify build, RDS, S3 uploads.

## Known shortcuts
- RDS TLS certificate not pinned (task 5).
- No offline queue: scanning needs a connection.
- No migration tool: schema changes need a hand-written `ALTER TABLE` on RDS.
- No UI tests and no CI yet (task 4).

## History
- Dec 19, 2026: `fix/admin-stale-data`, `fix/a11y-forms`, `fix/scanner-strict-mode` merged (no PRs, `gh` wasn't set up yet); PR #1 (UI pass) and PR #2 (Trip lifecycle module, `findItems`, typed responses, tests, GLOSSARY) merged.
- Dec 19, 2026: security quick check (15 checks, `security` skill): sign-in attempts limited, timing of unknown emails hidden, browser security headers and `no-store` on API answers, photo keys restricted; `npm audit` clean. Still open: RDS certificate (task 5). The report (`LOCKDOWN_REPORT.md`) stays out of git; ask the person who ran it.
