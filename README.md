# Asset Tracker

Track company equipment that employees take to events: scan barcodes on a phone to check items out, verify them at the event, and return them at the office. Managers see what's out, overdue and missing, with a full history.

- **Phone (installable PWA):** `/scan`: Check out, Verify, Return with the camera
- **Admin:** `/admin`: dashboard, items, categories, history, printable barcode labels
- **Stack:** Next.js 16, TypeScript, Tailwind, PostgreSQL (AWS RDS), S3 for photos, hosted on AWS Amplify

## Start here

| File | What's in it |
|---|---|
| [CONTEXT.md](CONTEXT.md) | decisions, status, **next tasks**, rules for contributors and AI tools |
| [GLOSSARY.md](GLOSSARY.md) | the domain words: Item, Trip, Check out, Verify, Return, Movement |
| [docs/CODEMAP.md](docs/CODEMAP.md) | what each file does, every API route, how a request flows |
| [docs/DATABASE.md](docs/DATABASE.md) | tables, primary/foreign keys, relationships, diagram |
| [docs/DEPLOY.md](docs/DEPLOY.md) | deploy step by step: **A.** AWS (RDS + S3 + Amplify), **B.** Docker on any server |

## Run locally

```bash
npm install
cp .env.example .env.local      # local Postgres: DATABASE_SSL=false; AUTH_SECRET=$(openssl rand -hex 32)
node --env-file=.env.local scripts/setup-db.mjs
npm run dev                     # http://localhost:3000
```

Demo logins (password `password123`): `employee@demo.com`, `manager@demo.com`, `admin@demo.com`, `management@demo.com`.

## Checks

```bash
npx tsc --noEmit && npx eslint src test && npm run build
TEST_DATABASE_URL=postgres://postgres@localhost:5432/assets_test npm test   # database name must end in _test
```
