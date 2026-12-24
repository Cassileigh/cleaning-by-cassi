-- Photo bytes are never stored. Extracted rows need owner review before a visit exists.
CREATE TABLE planner_imports (
  token TEXT PRIMARY KEY NOT NULL,
  person_id INTEGER NOT NULL REFERENCES people (id) ON DELETE CASCADE,
  month TEXT NOT NULL,
  rows TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX planner_import_expiry ON planner_imports (expires_at);

-- Global reservation, before invoking AI: failures still count toward the daily cap.
CREATE TABLE planner_import_usage (
  day TEXT PRIMARY KEY NOT NULL,
  attempts INTEGER NOT NULL CHECK (attempts BETWEEN 1 AND 2)
);

-- Insert the claim in the same D1 transaction as the final calendar write.
-- Duplicate claims abort that transaction instead of creating another visit.
CREATE TABLE planner_import_claims (
  token TEXT NOT NULL REFERENCES planner_imports (token) ON DELETE CASCADE,
  row_index INTEGER NOT NULL CHECK (typeof(row_index) = 'integer' AND row_index >= 0),
  claimed_at INTEGER NOT NULL,
  PRIMARY KEY (token, row_index)
);
