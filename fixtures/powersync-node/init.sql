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
  target_id text NOT NULL DEFAULT 'sync-reference-target',
  command_format text NOT NULL DEFAULT 'legacy',
  incarnation text,
  valid_until bigint,
  result_expires_at bigint,
  reuse_expires_at bigint,
  PRIMARY KEY (actor, request_id)
);
CREATE INDEX command_receipts_result_expiry
  ON command_receipts (target_id, result_expires_at) WHERE result_expires_at IS NOT NULL;
CREATE INDEX command_receipts_guard_expiry
  ON command_receipts (target_id, reuse_expires_at) WHERE reuse_expires_at IS NOT NULL;
CREATE PUBLICATION powersync FOR TABLE notes;
