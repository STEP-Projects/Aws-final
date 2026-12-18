# Project context (read this first)

Final project: **Asset Tracking & Equipment Management Platform**. Presentation: **Dec 21, 2026** (5 min + Q&A).
Repo: https://github.com/STEP-Projects/Aws-final.git

## Decisions already made (do not re-debate)
- **PWA, not a native app.** Installable, camera scanning in the browser. The lecturer confirmed a PWA counts as a mobile app (bonus marks).
- **One Next.js 16 app** (App Router, TypeScript, Tailwind) serves the employee scanner (`/scan`) and the admin back-end (`/admin`).
- **REST API** = Next route handlers in `src/app/api/**`.
- **AWS**: PostgreSQL on **RDS**, item photos on **S3**, hosting on **Amplify**. Code on **GitHub**.
- Raw SQL with `pg` (no ORM). Auth = signed JWT in an httpOnly cookie (`jose`), passwords hashed with `bcryptjs`.
- Barcodes: each physical unit gets its own `AST-000123`, Code128, scanned with `@zxing/browser`, drawn with `jsbarcode`.
- **Next.js 16 differs from older versions.** Read `node_modules/next/dist/docs/` before using a Next API (e.g. `params` and `cookies()` are async).

## Domain model (db/schema.sql)
- users (role: employee | inventory_manager | admin | management), categories, items (status: available | checked_out | missing; condition: good | damaged)
- trips = one employee takes a set of items to one destination, with a due date; trip_items = the items in it
- movements = append-only audit log (checkout, verified, missing, checkin) with who, when, where, condition

## Main flow
1. **Check out**: employee scans items, enters destination and due date, then POST /api/checkout.
2. **Verify** at the event: employee scans what they still have, then POST /api/verify. Unscanned items become `missing`.
3. **Return** at the office: employee scans items, then POST /api/checkin and the status goes back to `available`.
4. Management and inventory manager see the dashboard (out, overdue, missing) and the history log.

## Roles
- employee: check out, verify, return.
- inventory_manager: also create categories and items, print labels, see the dashboard and history.
- management: read-only dashboard and history. admin: everything.

## Run locally
1. `npm install`
2. Copy `.env.example` to `.env.local` and fill it in (local Postgres: `DATABASE_SSL=false`).
3. `node --env-file=.env.local scripts/setup-db.mjs` (creates tables, demo users, demo items)
4. `npm run dev`. Demo logins: employee@demo.com, manager@demo.com, admin@demo.com, management@demo.com. Password: `password123`

## AWS setup (not done yet unless ticked below)
- [ ] RDS PostgreSQL instance, security group open to Amplify, run `scripts/setup-db.mjs` against it
- [ ] S3 bucket (private) with a CORS rule allowing PUT from the app origin; set `S3_BUCKET`
- [ ] Amplify app connected to this GitHub repo; set env vars from `.env.example`
- Amplify's compute role needs `s3:PutObject` and `s3:GetObject` on the bucket (no access keys in code).

## Status
- [x] Repo scaffold, schema, auth, all REST endpoints (tested with curl against local Postgres)
- [x] UI: login, scanner (`/scan`), admin (`/admin`), label printing
- [x] PWA manifest, icons, minimal service worker
- [ ] Deploy to Amplify, test on a real phone over HTTPS
- [ ] Demo script and slides

## Merged branches
- `fix/admin-stale-data`, `fix/a11y-forms`, `fix/scanner-strict-mode` merged into main with `--no-ff` on Dec 19, 2026 (no GitHub PRs: `gh` was not logged in; pushed over SSH). Build, tsc and eslint pass after the merge.
- `fix/ui-unslop` (not merged yet): UI pass. Dark-mode devices got unreadable white-on-white, admin scrolled sideways at 375px, low-contrast barcodes, emoji-only verify state, tiny remove button, failed trip load shown as 'No open trips'. App is now light only. Report in `.unslop-anything/visits/`.
- Rule we agreed: fixes go on their own branch, one commit message per change saying what changed and what did not.

## How it was tested
- Full flow (login, check out, verify with a missing item, return, history, add items, labels, 403 on role limits) with a Playwright script against local Postgres, using Brave headless and a fake camera. The script is not in the repo.
- Not tested: a real phone camera, iOS Safari, the Amplify build, RDS, S3 uploads.

## Known shortcuts
- RDS TLS certificate is not pinned (`rejectUnauthorized:false` in `src/lib/db.ts`). Fine for the demo.
- No offline queue: scanning needs a connection.
- No tests beyond manual curl flow.
