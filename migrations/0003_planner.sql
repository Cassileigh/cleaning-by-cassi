-- Where the working day starts and ends, as a ZIP code only. Never a street address.

CREATE TABLE planner (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  home_zip TEXT NOT NULL
);
