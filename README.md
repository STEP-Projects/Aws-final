# Asset Tracker

Track company equipment that employees take to events: scan barcodes on a phone to check items out, verify them at the event, and return them at the office. Managers see what's out, overdue and missing, with a full history.

- **Phone (installable PWA):** `/scan`: Check out, Verify, Return with the camera
- **Admin:** `/admin`: dashboard (Missing Items, Trips out, overdue first), Items (Category filter, add with photos, tap one for its details and history, delete, printable barcode labels), History, People (accounts, restrict, deactivate, password reset)
- **Stack:** Next.js 16, TypeScript, Tailwind, PostgreSQL (AWS RDS), S3 for photos, hosted on AWS Amplify
- **Live** on AWS since Dec 21, 2026: every merge to `main` redeploys in about 3 minutes

## Start here

| File | What's in it |
|---|---|
| [CONTEXT.md](CONTEXT.md) | decisions, status, **next tasks**, rules for contributors and AI tools |
| [GLOSSARY.md](GLOSSARY.md) | the domain words: Item, Trip, Check out, Verify, Return, Movement |
| [docs/CODEMAP.md](docs/CODEMAP.md) | what each file does, every API route, how a request flows |
| [docs/DATABASE.md](docs/DATABASE.md) | tables, primary/foreign keys, relationships, diagram |
| [docs/AWS_CLOUDSHELL.md](docs/AWS_CLOUDSHELL.md) | **the AWS setup in one script** from CloudShell (how the live app was made), re-runs, admin password resets |
| [docs/DEPLOY.md](docs/DEPLOY.md) | deploy by hand: **A.** AWS console (RDS + S3 + Amplify), **B.** Docker on any server |

## Run locally

```bash
npm install
cp .env.example .env.local      # local Postgres: DATABASE_SSL=false; AUTH_SECRET=$(openssl rand -hex 32)
node --env-file=.env.local scripts/setup-db.mjs
npm run dev                     # http://localhost:3000
```

Demo logins (password `password123`): `employee@demo.com`, `manager@demo.com`, `admin@demo.com`. On AWS these passwords are changed by the setup script.

## Roles

**employee** scans (Check out, Verify, Return) · **manager** also adds Items, prints labels, sees the dashboard and history, manages employees · **admin** also manages managers, changes emails and deletes accounts (history kept). Admins themselves are managed on the database for now; a super admin is future scope (see [CONTEXT.md](CONTEXT.md)).

## Checks

```bash
npx tsc --noEmit && npx eslint src test && npm run build
TEST_DATABASE_URL=postgres://postgres@localhost:5432/assets_test npm test   # database name must end in _test
```
