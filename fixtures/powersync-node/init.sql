CREATE DATABASE powersync_storage;
CREATE TABLE notes (
  id uuid PRIMARY KEY,
  owner_id text NOT NULL,
  title text NOT NULL,
  revision integer NOT NULL CHECK (revision > 0)
);
CREATE TABLE command_receipts (
  actor text NOT NULL,
  request_id uuid NOT NULL,
  fingerprint text NOT NULL,
  status text CHECK (status IN ('committed', 'conflict', 'denied')),
  PRIMARY KEY (actor, request_id)
);
CREATE PUBLICATION powersync FOR TABLE notes;
