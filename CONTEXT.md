# Project context (read this first)

Final project: **Asset Tracking & Equipment Management Platform**. Presentation: **Dec 21, 2026** (5 min + Q&A).
Repo: https://github.com/STEP-Projects/Aws-final

Employees take company equipment (cameras, batteries, tripods...) to events. Each physical piece has its own barcode. The app records who took what, where, when it's due back, what went missing at the event, and when it came back.

**Read next, in this order:**
1. [`GLOSSARY.md`](GLOSSARY.md): the domain words (Item, Trip, Check out, Verify, Return, Movement). Use them exactly.
2. [`docs/CODEMAP.md`](docs/CODEMAP.md): what every file does, every API route, request flow, recipes.
3. [`docs/DATABASE.md`](docs/DATABASE.md): tables, primary/foreign keys, relationships, the rules the code keeps.
4. [`docs/AWS_CLOUDSHELL.md`](docs/AWS_CLOUDSHELL.md): how the live AWS setup was made, with one script from CloudShell (and how to re-run it, reset passwords, clean up). [`docs/DEPLOY.md`](docs/DEPLOY.md) has the same by hand in the console, and Docker on any server.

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
- **AWS deploy: Amplify + a public RDS database** (Dec 21, 2026, the user's decision for the demo). Classic Amplify Hosting can't reach a private VPC, so RDS (plain PostgreSQL, `asset-tracker-db`, `ap-southeast-1`) is publicly reachable on 5432, protected by TLS and a 32-character random password. Not Aurora: the free plan only offers Aurora Express, which signs in with IAM only and would need `db.ts` changes. A private database (the API inside the VPC, or Aurora with IAM) is future scope. Set up with `scripts/aws-setup.sh` (see `docs/AWS_CLOUDSHELL.md`); real data, no demo Items.
- **Admin accounts are managed on the database, not in the app** (Dec 21, 2026, the user's decision). The app will later get a super admin (super admin → admin → manager → employee) who manages admins, and the project may grow in several directions, so admin management isn't built in now. Reset an admin's password with `scripts/set-password.mjs <email> <password>` from CloudShell; add an admin by creating them as a manager in People, then `UPDATE users SET role = 'admin' WHERE email = '...';` on the database.
- **Lists load live; only photos are cached** (Dec 21, 2026). API answers are `no-store`, so nobody sees an Item as free after someone else took it. Photo URLs stay the same for an hour and carry `Cache-Control: private, max-age=3600`, so the browser downloads each photo once an hour instead of on every list load (`src/lib/s3.ts`).
- **Next.js 16 differs from older versions.** Read `node_modules/next/dist/docs/` before using a Next API (`params` and `cookies()` are async; `cacheComponents` is on).

## Roles
| Role | Can |
|---|---|
| employee | Check out, Verify, Return (`/scan`) |
| inventory_manager (manager) | the above, plus add Items (and new Categories), print labels, dashboard, history, write-off; sees every employee, creates employee accounts; in People → Edit: restricts an employee from Check out (e.g. until compensation is paid), resets their password, deactivates them |
| admin | everything, and for managers and employees: creates, deactivates, resets passwords, changes emails, deletes accounts (data kept). Admins themselves are managed on the database (see Decisions) |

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

## Status (Dec 21, 2026)
- [x] Schema, auth, all REST endpoints
- [x] UI: login, scanner (`/scan`), admin (`/admin`), label printing; reviewed at 375/1280 px, 44 px touch targets, keyboard-scrollable tables
- [x] PWA manifest, icons, minimal service worker
- [x] Trip lifecycle and Item queries in `src/lib`, typed API responses, 15 integration tests (`npm test`)
- [x] Everything above merged to `main` (PR #1 UI pass, PR #2 refactor + tests)
- [x] AWS (Dec 21, 2026): live on Amplify (branch `main`, the URL is in the Amplify console), RDS PostgreSQL `asset-tracker-db`, private S3 bucket for photos, compute role `asset-tracker-compute`; set up with `scripts/aws-setup.sh` from CloudShell. Every merge to `main` redeploys in about 3 minutes. Remaining checks: "Not checked yet" below
- [x] Scan screen as a step flow (Check out → Verify → Return) with a bottom bar Scan / Stock / My items / History and product photos (Stock: how many of each Item are free, who has the rest, by Category, with search; labels show photos; History (employees: their own Trips; admin History tab: everyone's): tap a Trip for what became of each Item, red = Missing/written off, yellow = damaged, green = all good; Return can report Items not brought back as Missing); one open Trip per employee (branch `feat/one-open-trip-scan-bar`)
- [x] Add Item: type any Category (new ones are created), take one photo per unit, each unit gets its own barcode; "Print these labels" prints just the new ones
- [x] Tested on a real phone over HTTPS (Docker on the local network, Dec 19, 2026): scanning, the step flow and the screen no longer sliding sideways are OK. Still to do on the Amplify URL (task 2)
- [x] Dec 21, 2026 (PRs #11–#15, #17): People has search, Hide deactivated and one Edit box per account (Restrict, Deactivate, password reset; admins also change emails and delete with data kept); Items has a Category filter and a Category dropdown with "+ New category…" (the Categories tab is gone); the Dashboard shows Missing Items and Trips out as cards, overdue first; photos can be picked from the phone's library; the scanner reads Code128 only and asks the camera for HD; employees have a Refresh button; Sign out asks first. PR #17: tap an Item's name for its details (photo, status, holder, history, Print its label) and Delete item (history kept); one button style across the admin screens
- [x] Demo script (15 slides, about 5 min)
- [ ] Demo rehearsed on the live URL

## Next tasks (in priority order)

Each task: what to do, and how you know it's done. Take one, make a branch, open a PR.

1. ~~**Deploy to AWS**~~ Done Dec 21, 2026 with `scripts/aws-setup.sh` (`docs/AWS_CLOUDSHELL.md`). Since PR #10 (merged Dec 21) the script waits for a just-created compute role instead of failing, which the first run hit; not yet run against AWS.
2. **Test on real phones** (Android Chrome and iPhone Safari) on the Amplify URL: install to home screen, scan a printed label, run the full flow. **Done when:** every step works on both, or each problem is written up as an issue. Dec 21: on the first try the camera showed the label but didn't read it; PR #14 now asks for HD video and reads Code128 only. Retest; if Android still misses labels, use the browser's built-in `BarcodeDetector` there and keep zxing for iPhone.
3. **Demo** for Dec 21: script written (15 slides). **Done when:** rehearsed once within 5 minutes on the live URL, with a real employee account (the demo becomes real history) and the Trip closed with Return afterwards.
4. **CI**: GitHub Actions workflow running `npx tsc --noEmit`, `npx eslint src test`, `npm run build` and `npm test` (with a `postgres` service container and `TEST_DATABASE_URL=.../assets_test`) on every PR. **Done when:** a PR shows a green check.
5. **Pin the RDS TLS certificate**: `src/lib/db.ts` uses `rejectUnauthorized: false`, so someone in the network path could pose as the database (the Dec 19 security check left this open: it needs testing against the real RDS). Load the AWS RDS CA bundle instead. **Done when:** the app connects to RDS with `rejectUnauthorized: true`.
6. ~~**User management**~~ Done: Admin → People (`src/lib/users.ts`, `/api/users`): create accounts, restrict an employee from Check out, deactivate; search and Hide deactivated; an admin changes a manager's or employee's email and deletes accounts; delete asks three times, keeps the data and frees the email; password resets: an admin for managers and employees, a manager for employees. Still open: no screen to change your own password; a password reset doesn't end a session already open (deactivate to do that). Admin accounts are managed on the database (see Decisions).
7. ~~**Login rate limiting**~~ Done: more than 5 attempts per email or 50 per IP in 15 minutes get `429` (`src/lib/login-limit.ts`, table `login_attempts`). An existing database needs `scripts/setup-db.mjs` run once more.
8. ~~**Write-off for lost Items**~~ Done: Dashboard → Missing items → "Write off (paid)" (`writeOff` in `src/lib/trips.ts`, `POST /api/writeoff`). An existing database needs `scripts/setup-db.mjs` run once more. Still open: no way to bring back a Lost Item that turns up.
9. **Edit Items**: no way yet to fix a typo in an Item name or change its Category or photo. (Deleting an Item is done: Items → tap its name → Delete item, history kept; `deleteItem` in `src/lib/items.ts`. An existing database needs `scripts/setup-db.mjs` run once more.)
10. **Future scope** (Dec 21, 2026; pick when the project's direction is clear):
   - **Super admin** above admin, who manages admins in the app (super admin → admin → manager → employee); until then, the database.
   - **Private database**: run the API inside the VPC (or Aurora with IAM sign-in) so RDS has no public address.
   - **Offline scanning**: queue scans on the phone and send them when the connection returns.
   - **Own password screen**, and ending open sessions on a password reset (`sessions_valid_after`).
   - **Bring back a Lost Item** that turns up after a Write-off.
   - **Live updates** instead of Refresh (polling or server-sent events), and list caching with ETags if lists get large.
11. **Small things**: admin tab in the URL (`?tab=`) so reload/back keeps it; history shows only the last 200 Trips (no paging); delete template leftovers in `public/` (`file.svg`, `globe.svg`, `next.svg`, `vercel.svg`, `window.svg`).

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

- [x] **Amplify build** (Dec 21, 2026: green, the login page opens; check the first build-log line says Node `v22`) works with `amplify.yml` and Node 22 (`docs/DEPLOY.md` A4). *Check:* the build log is green and the `https://main.<id>.amplifyapp.com` URL opens the login page. If pages give 500 but the API works, suspect `cacheComponents` in `next.config.ts` (see DEPLOY.md A6) and tell the team before changing it.
- [x] **RDS** (Dec 21, 2026: `aws-setup.sh` created the tables, sign-in reaches the database) connects and the new `login_attempts` table exists. *Check:* run `node --env-file=.env.rds scripts/setup-db.mjs` (safe to rerun, it doesn't touch users or passwords), then sign in on the Amplify URL.
- [x] **Demo passwords changed** (Dec 21, 2026: the script set a new admin password and gave the demo manager and employee random ones; deactivate those two in People) on RDS (`scripts/set-password.mjs`, DEPLOY.md A1). The sign-in limit slows guessing down; it doesn't make `password123` safe.
- [ ] **S3 photo upload**: CORS rule and the Amplify compute role (DEPLOY.md A2, A3). *Check:* Admin → Items → add an Item with a photo; the thumbnail shows. A CORS error in the browser console means the Amplify URL isn't in the bucket's CORS rule; `AccessDenied` means the role or its policy is wrong.
- [ ] **Sign-in limit sees the real client IP on Amplify.** The per-IP limit takes the last `X-Forwarded-For` entry, which is the client only if CloudFront appends it last. *Check:* temporarily log `clientIp(req)` in `src/app/api/auth/login/route.ts`, sign in from two different networks (Wi-Fi and phone data) and compare in the Amplify logs (Monitoring → hosting compute logs), then remove the log. If both show the same address, the per-IP limit acts as one shared limit of 50 wrong passwords per 15 minutes for everyone: raise `MAX_PER_IP` in `src/lib/login-limit.ts` or read the right header. The per-email limit (5 per 15 min) works either way.
- [x] **Security headers survive Amplify** (Dec 21, 2026: all four present, `/api/me` is `no-store`). *Check:* `curl -sI https://main.<id>.amplifyapp.com/login` shows `X-Frame-Options: DENY`, `Strict-Transport-Security` and `Content-Security-Policy: frame-ancestors 'none'`; `curl -sI .../api/me` shows `Cache-Control: no-store`.
- [ ] **Real phones** (task 2): Android Chrome and iPhone Safari on the Amplify URL: install to home screen, the camera starts (the new `Permissions-Policy: camera=(self)` must not block it), scan a printed label, run Check out → Verify → Return.
- [ ] **RDS certificate** (task 5): only after everything above works, pin the AWS RDS CA bundle in `src/lib/db.ts` and confirm the app still connects. Don't do this right before the demo: a mistake cuts the app off from its database.
- [ ] **Sticky action bar on phones**: the bottom action bar (Check out / Verify / Return button) should sit right on top of the bottom menu at every width. The automatic check at 320-440 px could not find the bar, so it is unconfirmed. *Check:* on a phone, scroll a long Check out list; the button stays just above Scan / Stock / My items / History.
- [ ] **Reactivating an account**: a deactivated account that is reactivated within 12 hours gets its old sign-in back (the session cookie lasts 12 h). *Check:* decide if that's acceptable; if not, add a `deactivated_at` column and reject sessions issued before it.
- [ ] **Docker on a real server** (optional, DEPLOY.md B): a domain gets a real certificate; phones on a lab network accept the self-signed one and the camera starts.

## Known shortcuts
- RDS TLS certificate not pinned (task 5).
- RDS is reachable from the internet on 5432 (password + TLS only); see the AWS decision above.
- No offline queue: scanning needs a connection.
- No migration tool: schema changes need a hand-written `ALTER TABLE` on RDS.
- No UI tests and no CI yet (task 4).

## History
- Dec 19, 2026: `fix/admin-stale-data`, `fix/a11y-forms`, `fix/scanner-strict-mode` merged (no PRs, `gh` wasn't set up yet); PR #1 (UI pass) and PR #2 (Trip lifecycle module, `findItems`, typed responses, tests, GLOSSARY) merged.
- Dec 19, 2026: PR #6 merged (one open Trip and step flow, Stock tab, Write-off, Trip history, add Items with a photo per unit, label reprint, People tab, phone fixes); its branch and the old `fix/admin-stale-data`, `fix/a11y-forms`, `fix/scanner-strict-mode` branches deleted.
- Dec 19, 2026: security quick check (15 checks, `security` skill): sign-in attempts limited, timing of unknown emails hidden, browser security headers and `no-store` on API answers, photo keys restricted; `npm audit` clean. Still open: RDS certificate (task 5). The report (`LOCKDOWN_REPORT.md`) stays out of git; ask the person who ran it.
- Dec 21, 2026: deployed to AWS (PR #8 `scripts/aws-setup.sh` + `docs/AWS_CLOUDSHELL.md`; PR #9 a teammate's `docs/AWS_SETUP_SIMPLE.md`; PR #10 the script's retry for a just-created compute role); PR #11 People (search, Hide deactivated, email change, password reset, delete with data kept), #12 photos from the library, #13 Edit box, #14 scanner HD + Code128, employee Refresh, Sign out asks first, #15 Restrict/Deactivate in Edit, managers reset employees' passwords, Category filter and dropdown (Categories tab removed), Dashboard cards, cached photos; #17 Item details and Delete item (`items.deleted_at`), one button style, tidier Edit box.
