-- The published Apple calendar and the last good copy of its visits. The link works
-- like a password for that calendar, so no page ever shows it again once saved.

CREATE TABLE apple_calendar (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  link TEXT NOT NULL,
  visits TEXT NOT NULL DEFAULT '[]',
  skipped INTEGER NOT NULL DEFAULT 0,
  unclear INTEGER NOT NULL DEFAULT 0,
  read_at INTEGER NOT NULL,
  tried_at INTEGER NOT NULL
);
