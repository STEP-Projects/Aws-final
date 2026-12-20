CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('employee','inventory_manager','admin')),
  restricted BOOLEAN NOT NULL DEFAULT false, -- a manager blocked this employee from Check out (e.g. until compensation is paid)
  deactivated BOOLEAN NOT NULL DEFAULT false, -- can't sign in, history kept; can be reactivated
  deleted_at TIMESTAMPTZ -- an admin deleted it: hidden, can't sign in, email freed (renamed), history kept
);
CREATE TABLE IF NOT EXISTS categories (
  id SERIAL PRIMARY KEY,
  name TEXT UNIQUE NOT NULL
);
CREATE TABLE IF NOT EXISTS items (
  id SERIAL PRIMARY KEY,
  barcode TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  category_id INT NOT NULL REFERENCES categories(id),
  status TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available','checked_out','missing','lost')),
  condition TEXT NOT NULL DEFAULT 'good' CHECK (condition IN ('good','damaged')),
  photo_key TEXT,
  deleted_at TIMESTAMPTZ -- deleted by a manager or admin: gone from lists and Check out, history kept
);
-- one trip = one employee taking a set of items to one destination
CREATE TABLE IF NOT EXISTS trips (
  id SERIAL PRIMARY KEY,
  user_id INT NOT NULL REFERENCES users(id),
  destination TEXT NOT NULL,
  out_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  due_at TIMESTAMPTZ NOT NULL,
  closed_at TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS trip_items (
  trip_id INT NOT NULL REFERENCES trips(id),
  item_id INT NOT NULL REFERENCES items(id),
  returned_at TIMESTAMPTZ,
  PRIMARY KEY (trip_id, item_id)
);
-- append-only audit log: who, what, when, where, condition
CREATE TABLE IF NOT EXISTS movements (
  id SERIAL PRIMARY KEY,
  item_id INT NOT NULL REFERENCES items(id),
  user_id INT NOT NULL REFERENCES users(id),
  trip_id INT REFERENCES trips(id),
  type TEXT NOT NULL CHECK (type IN ('checkout','verified','missing','checkin','written_off')),
  location TEXT,
  condition TEXT,
  notes TEXT,
  at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS movements_at ON movements (at DESC);
-- recent sign-in attempts, to slow down password guessing (src/lib/login-limit.ts); not linked to users on purpose
CREATE TABLE IF NOT EXISTS login_attempts (
  id BIGSERIAL PRIMARY KEY,
  email TEXT NOT NULL,
  ip TEXT,
  at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS login_attempts_email_at ON login_attempts (email, at);
CREATE INDEX IF NOT EXISTS login_attempts_ip_at ON login_attempts (ip, at);
-- Write-off (Dec 19, 2026): databases created before it get the 'lost' status and the 'written_off' Movement type
ALTER TABLE items DROP CONSTRAINT IF EXISTS items_status_check;
ALTER TABLE items ADD CONSTRAINT items_status_check CHECK (status IN ('available','checked_out','missing','lost'));
ALTER TABLE movements DROP CONSTRAINT IF EXISTS movements_type_check;
ALTER TABLE movements ADD CONSTRAINT movements_type_check CHECK (type IN ('checkout','verified','missing','checkin','written_off'));
-- Dec 19, 2026: no more management role (the demo account goes if it never did anything; any other becomes a manager),
-- and managers can restrict an employee from Check out
DELETE FROM users WHERE email = 'management@demo.com' AND role = 'management'
  AND NOT EXISTS (SELECT 1 FROM trips WHERE user_id = users.id) AND NOT EXISTS (SELECT 1 FROM movements WHERE user_id = users.id);
UPDATE users SET role = 'inventory_manager' WHERE role = 'management';
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('employee','inventory_manager','admin'));
ALTER TABLE users ADD COLUMN IF NOT EXISTS restricted BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS deactivated BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
-- Dec 21, 2026: deleting an Item keeps its row and history
ALTER TABLE items ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
