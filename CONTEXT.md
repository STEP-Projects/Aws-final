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
- **Light theme only** (no dark palette yet).
- **Write-off after compensation** (Dec 19, 2026, the user's decision): once the employee has paid for a Missing Item, an inventory manager or admin writes it off from the dashboard (status `lost`, note = what was paid); that lifts the block on their next Check out.
- **The scan screen keeps its state in `useState`, on purpose.** An architecture review suggested a reducer and deleting the client's "must be Available" check; rejected because that check gives instant feedback per scan from the status the server just returned (the server's 409 only comes at submit), and the screen has a single caller. Don't re-suggest it unless the screen gets a second caller.
- **One open Trip per employee, in order: Check out → (add forgotten Items) → Verify → Return.** The scan screen picks the step from the open Trip; there is no going back. Enforced in `src/lib/trips.ts` (Dec 19, 2026, at the user's request).
- **Next.js 16 differs from older versions.** Read `node_modules/next/dist/docs/` before using a Next API (`params` and `cookies()` are async; `cacheComponents` is on).

## Roles
| Role | Can |
|---|---|
| employee | Check out, Verify, Return (`/scan`) |
| inventory_manager (manager) | the above, plus add Categories and Items, print labels, dashboard, history, write-off; sees every employee, creates employee accounts, restricts an employee from Check out (e.g. until compensation is paid), resets employees' passwords, deactivates employee accounts |
| admin | everything, and creates/deactivates manager accounts too |

The old read-only `management` role was removed (Dec 19, 2026, the user's decision).

## Run it locally
1. `npm install`
2. Copy `.env.example` to `.env.local` and fill it in (local Postgres: `DATABASE_SSL=false`, `AUTH_SECRET` = `openssl rand -hex 32`).
3. `node --env-file=.env.local scripts/setup-db.mjs` (tables, demo users, demo items)
4. `npm run dev`, open http://localhost:3000
5. Demo logins, password `password123`: `employee@demo.com`, `manager@demo.com`, `admin@demo.com`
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
- [ ] AWS: RDS, S3, Amplify (task 1 below; then the checklist in "Not checked yet")
- [x] Scan screen as a step flow (Check out → Verify → Return) with a bottom bar Scan / Stock / My items / History and product photos (Stock: how many of each Item are free, who has the rest, by Category, with search; labels show photos; History (employees: their own Trips; admin History tab: everyone's): tap a Trip for what became of each Item, red = Missing/written off, yellow = damaged, green = all good; Return can report Items not brought back as Missing); one open Trip per employee (branch `feat/one-open-trip-scan-bar`)
- [x] Add Item: type any Category (new ones are created), take one photo per unit, each unit gets its own barcode; "Print these labels" prints just the new ones
- [x] Tested on a real phone over HTTPS (Docker on the local network, Dec 19, 2026): scanning, the step flow and the screen no longer sliding sideways are OK. Still to do on the Amplify URL (task 2)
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
6. ~~**User management**~~ Done: Admin → People (`src/lib/users.ts`, `/api/users`): create accounts, restrict an employee from Check out, deactivate; search and Hide deactivated; an admin changes a manager's or employee's email and deletes accounts; password resets: an admin for managers and employees, a manager for employees (three warnings, data kept, email freed). An existing database needs `scripts/setup-db.mjs` run once more. Still open: no screen to change your own password; admins can't create or manage admins, so a forgotten admin password is reset from CloudShell (`scripts/set-password.mjs`, see docs/AWS_CLOUDSHELL.md). **Future scope:** a super admin above admin (super admin → admin → manager → employee) who manages admins.
7. ~~**Login rate limiting**~~ Done: more than 5 attempts per email or 50 per IP in 15 minutes get `429` (`src/lib/login-limit.ts`, table `login_attempts`). An existing database needs `scripts/setup-db.mjs` run once more.
8. ~~**Write-off for lost Items**~~ Done: Dashboard → Missing items → "Write off (paid)" (`writeOff` in `src/lib/trips.ts`, `POST /api/writeoff`). An existing database needs `scripts/setup-db.mjs` run once more. Still open: no way to bring back a Lost Item that turns up.
9. **Edit Items**: no way yet to fix a typo in an Item name or change its Category or photo. (Deleting an Item is done: Items → tap its name → Delete item, history kept; `deleteItem` in `src/lib/items.ts`. An existing database needs `scripts/setup-db.mjs` run once more.)
10. **Small things**: admin tab in the URL (`?tab=`) so reload/back keeps it; history shows only the last 200 Trips (no paging); delete template leftovers in `public/` (`file.svg`, `globe.svg`, `next.svg`, `vercel.svg`, `window.svg`).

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
- `npm test`: 35 integration tests on real Postgres: accounts (who creates whom, unique emails, who sees whom; admin-only email change and delete with data kept, password reset by admins and by managers for employees, incl. delete and Check out at the same moment), restricted employees (no Check out or adding, Return still works), deactivation (who may, never yourself), adding Items (one barcode and photo per unit, typed Category reused or created), Items not brought back at Return reported Missing, Trip history (own Trips only, outcome per Item), Write-off (only Missing Items, closes the Trip and lifts the block, keeps it open while other Items are out, shows in the employee's history), one open Trip per employee (incl. two Check outs at once), adding forgotten Items before but not after Verify (incl. Verify and add at the same moment), employees see only their own history, login limit (per email, per IP, parallel attempts, window, reset), Check out (incl. two people checking out the same Item at once), all-or-nothing rejection, Verify/Missing/restore, someone else's or a closed Trip, Return closing the Trip, `findItems` filters, overdue and signed photo URLs, deleting an Item (refused while out, gone from lists and Check out, history kept, delete and Check out at the same moment).
- End to end in a browser (Playwright + Brave headless, fake camera) against the production build: login, check out, unknown and already-out scans, 409 body, 403 for employees on the dashboard, Verify with a Missing Item, dashboard counts, history, Return of a Missing Item as damaged, Trip closing. That script isn't in the repo (it would need `playwright-core` as a dev dependency).
- UI checked at 375, 640 and 1280 px, light and dark system settings, touch emulation: dark-mode phones showed white-on-white text (fixed by going light only), admin scrolled sideways on phones, low contrast, small touch targets; all fixed in PR #1.
- **Not tested yet:** see the next section.

## Not checked yet: do these after deploying

Everything below was impossible to test without the AWS account or a phone. Tick each box in a PR when it's done; if one fails, open an issue with what you saw.

- [ ] **Amplify build** works with `amplify.yml` and Node 22 (`docs/DEPLOY.md` A4). *Check:* the build log is green and the `https://main.<id>.amplifyapp.com` URL opens the login page. If pages give 500 but the API works, suspect `cacheComponents` in `next.config.ts` (see DEPLOY.md A6) and tell the team before changing it.
- [ ] **RDS** connects and the new `login_attempts` table exists. *Check:* run `node --env-file=.env.rds scripts/setup-db.mjs` (safe to rerun, it doesn't touch users or passwords), then sign in on the Amplify URL.
- [ ] **Demo passwords changed** on RDS (`scripts/set-password.mjs`, DEPLOY.md A1). The sign-in limit slows guessing down; it doesn't make `password123` safe.
- [ ] **S3 photo upload**: CORS rule and the Amplify compute role (DEPLOY.md A2, A3). *Check:* Admin → Items → add an Item with a photo; the thumbnail shows. A CORS error in the browser console means the Amplify URL isn't in the bucket's CORS rule; `AccessDenied` means the role or its policy is wrong.
- [ ] **Sign-in limit sees the real client IP on Amplify.** The per-IP limit takes the last `X-Forwarded-For` entry, which is the client only if CloudFront appends it last. *Check:* temporarily log `clientIp(req)` in `src/app/api/auth/login/route.ts`, sign in from two different networks (Wi-Fi and phone data) and compare in the Amplify logs (Monitoring → hosting compute logs), then remove the log. If both show the same address, the per-IP limit acts as one shared limit of 50 wrong passwords per 15 minutes for everyone: raise `MAX_PER_IP` in `src/lib/login-limit.ts` or read the right header. The per-email limit (5 per 15 min) works either way.
- [ ] **Security headers survive Amplify.** *Check:* `curl -sI https://main.<id>.amplifyapp.com/login` shows `X-Frame-Options: DENY`, `Strict-Transport-Security` and `Content-Security-Policy: frame-ancestors 'none'`; `curl -sI .../api/me` shows `Cache-Control: no-store`.
- [ ] **Real phones** (task 2): Android Chrome and iPhone Safari on the Amplify URL: install to home screen, the camera starts (the new `Permissions-Policy: camera=(self)` must not block it), scan a printed label, run Check out → Verify → Return.
- [ ] **RDS certificate** (task 5): only after everything above works, pin the AWS RDS CA bundle in `src/lib/db.ts` and confirm the app still connects. Don't do this right before the demo: a mistake cuts the app off from its database.
- [ ] **Sticky action bar on phones**: the bottom action bar (Check out / Verify / Return button) should sit right on top of the bottom menu at every width. The automatic check at 320-440 px could not find the bar, so it is unconfirmed. *Check:* on a phone, scroll a long Check out list; the button stays just above Scan / Stock / My items / History.
- [ ] **Reactivating an account**: a deactivated account that is reactivated within 12 hours gets its old sign-in back (the session cookie lasts 12 h). *Check:* decide if that's acceptable; if not, add a `deactivated_at` column and reject sessions issued before it.
- [ ] **Docker on a real server** (optional, DEPLOY.md B): a domain gets a real certificate; phones on a lab network accept the self-signed one and the camera starts.

## Known shortcuts
- RDS TLS certificate not pinned (task 5).
- No offline queue: scanning needs a connection.
- No migration tool: schema changes need a hand-written `ALTER TABLE` on RDS.
- No UI tests and no CI yet (task 4).

## History
- Dec 19, 2026: `fix/admin-stale-data`, `fix/a11y-forms`, `fix/scanner-strict-mode` merged (no PRs, `gh` wasn't set up yet); PR #1 (UI pass) and PR #2 (Trip lifecycle module, `findItems`, typed responses, tests, GLOSSARY) merged.
- Dec 19, 2026: PR #6 merged (one open Trip and step flow, Stock tab, Write-off, Trip history, add Items with a photo per unit, label reprint, People tab, phone fixes); its branch and the old `fix/admin-stale-data`, `fix/a11y-forms`, `fix/scanner-strict-mode` branches deleted.
- Dec 19, 2026: security quick check (15 checks, `security` skill): sign-in attempts limited, timing of unknown emails hidden, browser security headers and `no-store` on API answers, photo keys restricted; `npm audit` clean. Still open: RDS certificate (task 5). The report (`LOCKDOWN_REPORT.md`) stays out of git; ask the person who ran it.
