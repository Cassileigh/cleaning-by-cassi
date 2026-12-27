-- Explicit private records; calendar plans never create money or mileage entries.
CREATE TABLE business_records (
  id INTEGER PRIMARY KEY,
  submission_key TEXT NOT NULL UNIQUE CHECK (length(submission_key) = 64),
  type TEXT NOT NULL CHECK (type IN ('income', 'expense', 'mileage')),
  date TEXT NOT NULL CHECK (length(date) = 10),
  label TEXT NOT NULL CHECK (length(label) BETWEEN 1 AND 250),
  amount_cents INTEGER NOT NULL CHECK (typeof(amount_cents) = 'integer' AND amount_cents BETWEEN 0 AND 100000000),
  miles_tenths INTEGER NOT NULL CHECK (typeof(miles_tenths) = 'integer' AND miles_tenths BETWEEN 0 AND 1000000),
  minutes INTEGER NOT NULL CHECK (typeof(minutes) = 'integer' AND minutes BETWEEN 0 AND 1440),
  status TEXT NOT NULL CHECK (status IN ('planned', 'actual')),
  updated_by INTEGER NOT NULL REFERENCES people(id),
  created_at INTEGER NOT NULL,
  CHECK ((type = 'mileage' AND amount_cents = 0) OR (type != 'mileage' AND miles_tenths = 0))
);
CREATE INDEX business_records_date ON business_records (date, id);
