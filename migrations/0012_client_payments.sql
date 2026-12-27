-- A money or mileage record can belong to a client. Existing records stay unlinked.
ALTER TABLE business_records
  ADD COLUMN client_id INTEGER REFERENCES clients (id) ON DELETE SET NULL;
CREATE INDEX business_records_client ON business_records (client_id, date);
