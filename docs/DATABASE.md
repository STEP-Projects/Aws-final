# Database

PostgreSQL (local for development, AWS RDS in production). The whole schema is one file: [`db/schema.sql`](../db/schema.sql). It only uses `CREATE ... IF NOT EXISTS`, so running it again is safe but **it never alters an existing table**: a column change needs its own `ALTER TABLE` migration (there is no migration tool yet).

Domain words (Item, Trip, Verify, Return, Movement...) are defined in [`GLOSSARY.md`](../GLOSSARY.md).

## Diagram

GitHub renders this diagram. `||--o{` means "one to many".

```mermaid
erDiagram
    users ||--o{ trips : "takes"
    users ||--o{ movements : "did"
    categories ||--o{ items : "groups"
    trips ||--|{ trip_items : "contains"
    items ||--o{ trip_items : "is on"
    items ||--o{ movements : "history of"
    trips |o--o{ movements : "during"

    users {
        serial id PK
        text name
        text email UK
        text password_hash
        text role "employee | inventory_manager | admin"
        bool restricted
        bool deactivated
        timestamptz deleted_at
    }
    categories {
        serial id PK
        text name UK
    }
    items {
        serial id PK
        text barcode UK "AST-000123"
        text name
        int category_id FK
        text status "available | checked_out | missing"
        text condition "good | damaged"
        text photo_key "S3 key, nullable"
        timestamptz deleted_at "null = in use"
    }
    trips {
        serial id PK
        int user_id FK
        text destination
        timestamptz out_at
        timestamptz due_at
        timestamptz closed_at "null while open"
    }
    trip_items {
        int trip_id PK, FK
        int item_id PK, FK
        timestamptz returned_at "null while out"
    }
    movements {
        serial id PK
        int item_id FK
        int user_id FK
        int trip_id FK "nullable"
        text type "checkout | verified | missing | checkin"
        text location
        text condition
        text notes
        timestamptz at
    }
```

## Tables

### `users`: people who sign in
| Column | Type | Key / rule |
|---|---|---|
| `id` | serial | **PK** |
| `name` | text | shown in the UI and history |
| `email` | text | **UNIQUE**, used to log in; login compares with `lower(input)`, so store it lower-case |
| `password_hash` | text | bcrypt hash, never the password |
| `role` | text | CHECK: `employee`, `inventory_manager`, `admin` (the old `management` role was removed; `db/schema.sql` turns any left into `inventory_manager`) |
| `restricted` | boolean | default false; a manager blocked this employee from Check out and adding Items (e.g. until compensation is paid). Verify and Return still work |
| `deactivated` | boolean | default false; can't sign in, and every request checks it, so an open session ends too. Trips and history stay. Can be reactivated |
| `deleted_at` | timestamptz | null; set when an admin deletes the account: it also becomes `deactivated`, disappears from People, and its `email` gets `#deleted-<id>` appended so a new account can use the address. The row, its Trips and history stay. Refused while the person has an open Trip |

Accounts are created in Admin → People (`createUser` in `src/lib/users.ts`): a manager creates employees, an admin creates managers and employees. The same rule decides who may deactivate whom (never yourself). Only an admin changes a manager's or employee's email, resets their password, or deletes their account (`setEmail`, `setPassword`, `deleteUser`); nobody changes another admin or themselves this way. Demo users still come from `scripts/setup-db.mjs`.

### `categories`: kinds of Item
| Column | Type | Key / rule |
|---|---|---|
| `id` | serial | **PK** |
| `name` | text | **UNIQUE** (Camera, Battery...) |

### `items`: one row per physical piece of equipment
| Column | Type | Key / rule |
|---|---|---|
| `id` | serial | **PK** |
| `barcode` | text | **UNIQUE**, always `'AST-' + id padded to 6 digits`, made in the same INSERT as the id |
| `name` | text | two identical cameras are two rows with the same name |
| `category_id` | int | **FK → categories.id** |
| `status` | text | CHECK: `available`, `checked_out`, `missing`, `lost` (default `available`) |
| `condition` | text | CHECK: `good`, `damaged` (default `good`), set at Return |
| `photo_key` | text | S3 object key or null; the browser gets a signed URL, never the key's file |
| `deleted_at` | timestamptz | null; set when a manager or admin deletes the Item: it leaves every list, Stock and the dashboard counts, and its barcode can't be checked out. The row and its history stay. Only an Available or Lost Item that isn't on an open Trip |

### `trips`: one employee taking Items to one place
| Column | Type | Key / rule |
|---|---|---|
| `id` | serial | **PK** |
| `user_id` | int | **FK → users.id**: who took the Items |
| `destination` | text | event location typed at Check out |
| `out_at` | timestamptz | default now() |
| `due_at` | timestamptz | the promised return time; overdue = `due_at < now()` |
| `closed_at` | timestamptz | **null = open**; set when the last Item of the Trip is Returned |

### `trip_items`: which Items are on which Trip (join table)
| Column | Type | Key / rule |
|---|---|---|
| `trip_id` | int | **PK part**, **FK → trips.id** |
| `item_id` | int | **PK part**, **FK → items.id** |
| `returned_at` | timestamptz | **null = still out**; set at Return or Write-off |

Composite primary key `(trip_id, item_id)`: an Item appears once per Trip. Over time one Item is on many Trips (one row per Trip).

### `movements`: append-only history (audit log)
| Column | Type | Key / rule |
|---|---|---|
| `id` | serial | **PK** |
| `item_id` | int | **FK → items.id** |
| `user_id` | int | **FK → users.id**: who did it |
| `trip_id` | int | **FK → trips.id**, nullable (every current type has a Trip) |
| `type` | text | CHECK: `checkout`, `verified`, `missing`, `checkin` (`checkin` = Return), `written_off` (notes = compensation paid) |
| `location` | text | destination for checkout/verify, `'Office'` for Return, Write-off and Missing reported at Return |
| `condition` | text | only on `checkin` |
| `notes` | text | optional on `checkin`; on `written_off`, the compensation paid (required) |
| `at` | timestamptz | default now(); index `movements_at` for newest-first history |

Rows are only ever inserted, never updated or deleted.

### `login_attempts`: recent sign-in attempts (slows down password guessing)
| Column | Type | Key / rule |
|---|---|---|
| `id` | bigserial | **PK** |
| `email` | text | the email typed, lower-cased; **not** an FK on purpose, so unknown emails count too |
| `ip` | text | client IP from our proxy's `X-Forwarded-For` entry, or null |
| `at` | timestamptz | default now(); indexes `(email, at)` and `(ip, at)` |

Kept by [`src/lib/login-limit.ts`](../src/lib/login-limit.ts): each attempt is recorded before the password is checked; more than 5 per email or 50 per IP in 15 minutes gets `429`. A correct password deletes that email's rows. Rows older than a day are deleted. Not part of the domain: no other table points here.

**Existing database** (created before this table): run `node --env-file=<env file> scripts/setup-db.mjs` once more. It only adds what's missing; it doesn't touch existing users, passwords or Items.

## Relationships in plain words

- A **category** has many **items**; every item has exactly one category.
- A **user** takes many **trips**; a trip belongs to one user.
- A **trip** has one or more **items** through `trip_items`; an item can be on many trips over time, but **on at most one open trip at a time** (see rules below).
- Every status change of an **item** writes one **movement** that points at the item, the user who did it and the trip.

## Rules the code keeps (not enforced by the database)

These are kept by [`src/lib/trips.ts`](../src/lib/trips.ts), the only code that changes `items.status`, `trip_items` or `trips.closed_at`. Change them there, and only there, and run `npm test`.

1. **Status matches trip_items.** `status = 'available'` or `'lost'` ⇔ the item has no `trip_items` row with `returned_at IS NULL`. `checked_out` or `missing` ⇔ exactly one such row.
2. **Only Available items can be checked out**, and Check out is all or nothing: one unknown or unavailable barcode rejects the whole Trip. Rows are locked with `SELECT ... FOR UPDATE`, so two people can't take the same Item (there's a test for this).
2a. **One open Trip per employee.** Check out is refused while the user has a trip with `closed_at IS NULL`; the user's row is locked (`SELECT ... FROM users FOR UPDATE`) so two Check outs at once can't both start one. Existing databases that already hold several open trips for one user keep them; nothing new is added.
2b. **Forgotten Items join the open Trip only before Verify** (`addToTrip`): same all-or-nothing check, a `checkout` movement at the Trip's destination. A Trip counts as verified once it has a `verified` or `missing` movement; after that only Return is left.
3. **Verify**: scanned items on the Trip become `checked_out` (a `missing` one comes back), unscanned ones become `missing`. Each gets a `verified` or `missing` movement.
4. **Return**: sets `returned_at`, `status = 'available'`, the condition, writes a `checkin` movement, then closes the Trip if none of its items is still out. A `missing` item can be Returned.
4a. **Write-off** (`writeOff`, inventory_manager/admin): only a `missing` item on an open Trip. Sets `returned_at`, `status = 'lost'`, writes a `written_off` movement by the manager with the compensation note, then closes the Trip like Return.
4b. **Not brought back** (`reportMissing`, the Trip's own employee): at the end of Return, the Trip's `checked_out` items that are still out become `missing` with a `missing` movement at `'Office'`. Already Missing ones are untouched; the Trip stays open.
5. **One movement per item per change**, written in the same transaction as the change.

## Lifecycle of an Item

```mermaid
stateDiagram-v2
    [*] --> available: item created
    available --> checked_out: Check out
    checked_out --> missing: Verify, not scanned / not brought back at Return
    missing --> checked_out: Verify, scanned again
    checked_out --> available: Return
    missing --> available: Return
    missing --> lost: Write-off (compensation paid)
```

A Lost Item stays Lost: there is no screen to bring one back if it turns up.

**Existing databases:** `db/schema.sql` ends with `ALTER TABLE ... DROP/ADD CONSTRAINT` for the `lost` status and `written_off` type; run `scripts/setup-db.mjs` once more (safe to rerun).

## Useful queries

```sql
-- Who has what right now
SELECT i.barcode, i.name, i.status, u.name AS holder, t.destination, t.due_at
FROM items i
JOIN trip_items ti ON ti.item_id = i.id AND ti.returned_at IS NULL
JOIN trips t ON t.id = ti.trip_id
JOIN users u ON u.id = t.user_id;

-- Full history of one item
SELECT m.at, m.type, u.name, m.location, m.condition, m.notes
FROM movements m JOIN users u ON u.id = m.user_id
WHERE m.item_id = (SELECT id FROM items WHERE barcode = 'AST-000001')
ORDER BY m.at;

-- Check rule 1 (should return no rows)
SELECT i.barcode, i.status, count(ti.*) AS open_rows
FROM items i LEFT JOIN trip_items ti ON ti.item_id = i.id AND ti.returned_at IS NULL
GROUP BY i.id
HAVING (i.status = 'available') <> (count(ti.*) = 0) OR count(ti.*) > 1;
```

## Setting up a database

```bash
# creates tables (if missing), 4 demo users, 4 categories, 10 demo items (only if items is empty)
node --env-file=.env.local scripts/setup-db.mjs
```

Demo logins (password `password123`): `employee@demo.com`, `manager@demo.com` (inventory_manager), `admin@demo.com`. Do not run the demo users against the real production database without changing their passwords.
