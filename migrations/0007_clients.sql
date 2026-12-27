-- Private client profiles. Existing visits keep their own historical details.
CREATE TABLE clients (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  pets TEXT NOT NULL DEFAULT '',
  frequency TEXT NOT NULL DEFAULT 'none'
    CHECK (frequency IN ('none', 'weekly', 'every-2-weeks', 'every-4-weeks', 'monthly')),
  preferred_day INTEGER CHECK (preferred_day IS NULL OR (typeof(preferred_day) = 'integer' AND preferred_day BETWEEN 0 AND 6)),
  preferred_time TEXT NOT NULL DEFAULT '',
  minutes INTEGER NOT NULL DEFAULT 180 CHECK (typeof(minutes) = 'integer' AND minutes BETWEEN 30 AND 720),
  rate_cents INTEGER NOT NULL DEFAULT 0 CHECK (typeof(rate_cents) = 'integer' AND rate_cents BETWEEN 0 AND 100000000),
  flexibility TEXT NOT NULL DEFAULT 'fixed' CHECK (flexibility IN ('fixed', 'day', 'time', 'flexible')),
  zone TEXT NOT NULL DEFAULT '' CHECK (zone IN ('', 'A', 'B', 'C', 'D', 'E')),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  updated_by INTEGER REFERENCES people (id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX clients_active_name ON clients (active, name COLLATE NOCASE);
