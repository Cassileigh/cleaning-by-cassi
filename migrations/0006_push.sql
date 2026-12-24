-- Devices that show push notifications to the team. The address and keys come from the
-- browser and only work for messages to that browser. `device_id` is the sign-in that
-- saved it. It is not a foreign key on purpose: signing a device out removes its row,
-- but a sign-in that simply runs out after 30 days must not silence quote alerts.

CREATE TABLE push_devices (
  id INTEGER PRIMARY KEY,
  person_id INTEGER NOT NULL REFERENCES people (id) ON DELETE CASCADE,
  device_id TEXT NOT NULL,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  device TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_sent_at INTEGER
);
CREATE INDEX push_devices_person ON push_devices (person_id);
