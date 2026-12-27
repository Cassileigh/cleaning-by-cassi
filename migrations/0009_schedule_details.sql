-- Optional profile links preserve the appointment's original name and contact snapshot.
ALTER TABLE cleanings ADD COLUMN client_id INTEGER REFERENCES clients (id) ON DELETE SET NULL;
ALTER TABLE cleanings ADD COLUMN rate_cents INTEGER NOT NULL DEFAULT 0 CHECK (rate_cents BETWEEN 0 AND 100000000);

CREATE TABLE time_blocks (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  starts_on TEXT NOT NULL,
  ends_on TEXT NOT NULL,
  start_time TEXT NOT NULL,
  minutes INTEGER NOT NULL CHECK (minutes BETWEEN 15 AND 1440),
  kind TEXT NOT NULL CHECK (kind IN ('personal', 'unavailable', 'vacation', 'holiday')),
  updated_by INTEGER REFERENCES people (id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  CHECK (ends_on >= starts_on)
);
CREATE INDEX time_blocks_dates ON time_blocks (starts_on, ends_on);

CREATE TABLE visit_completion (
  cleaning_id INTEGER NOT NULL REFERENCES cleanings (id) ON DELETE CASCADE,
  visit_on TEXT NOT NULL,
  completed_at INTEGER NOT NULL,
  updated_by INTEGER REFERENCES people (id) ON DELETE SET NULL,
  PRIMARY KEY (cleaning_id, visit_on)
);
