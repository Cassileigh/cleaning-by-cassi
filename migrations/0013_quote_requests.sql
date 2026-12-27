-- A private copy of each accepted quote request, cleared 60 days after it arrived.
CREATE TABLE quote_requests (
  id INTEGER PRIMARY KEY,
  delivery_key TEXT NOT NULL UNIQUE CHECK (length(delivery_key) = 64),
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
  email TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  frequency TEXT NOT NULL DEFAULT '',
  -- The other answers, as a JSON list of [question, answer] pairs.
  answers TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(answers)),
  received_at INTEGER NOT NULL,
  client_id INTEGER REFERENCES clients (id) ON DELETE SET NULL
);
CREATE INDEX quote_requests_received ON quote_requests (received_at);
