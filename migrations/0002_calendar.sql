-- Cleanings on the private calendar. Dates and times are Central wall-clock text,
-- so a 9:00 visit stays at 9:00 when the clocks change.

CREATE TABLE cleanings (
  id INTEGER PRIMARY KEY,
  client TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  starts_on TEXT NOT NULL,
  start_time TEXT NOT NULL,
  minutes INTEGER NOT NULL CHECK (minutes BETWEEN 30 AND 720),
  repeats TEXT NOT NULL DEFAULT 'none'
    CHECK (repeats IN ('none', 'weekly', 'every-2-weeks', 'every-4-weeks', 'monthly')),
  repeats_until TEXT,
  updated_by INTEGER REFERENCES people (id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX cleanings_dates ON cleanings (starts_on, repeats_until);

-- Single visits taken out of a repeating cleaning.
CREATE TABLE skipped_visits (
  cleaning_id INTEGER NOT NULL REFERENCES cleanings (id) ON DELETE CASCADE,
  visit_on TEXT NOT NULL,
  PRIMARY KEY (cleaning_id, visit_on)
);
