-- Regular clients brought in from the Apple calendar. The dates and time recorded here
-- are the Apple copies this site now keeps itself, so each visit is listed once. Any
-- other Apple event with the same title still shows.
CREATE TABLE apple_regulars (
  title TEXT PRIMARY KEY NOT NULL,
  client_id INTEGER NOT NULL REFERENCES clients (id) ON DELETE CASCADE,
  starts_on TEXT NOT NULL,
  start_time TEXT NOT NULL,
  repeats TEXT NOT NULL,
  repeats_until TEXT,
  created_at INTEGER NOT NULL
);
