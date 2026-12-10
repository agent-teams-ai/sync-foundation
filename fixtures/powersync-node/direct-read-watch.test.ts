import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { test } from "node:test";
import { Pool } from "pg";
import { startAuthority } from "./authority.ts";
import { directNotesReader } from "./notes-direct-read.ts";
import { cachedNotesReader } from "./notes-reader.cached.ts";
import type { NotesProjectionRead } from "./notes-reader.contracts.ts";
import {
  assertProjection,
  directOwnerJourney,
  directOwnerRecoveryJourney,
  ownerPost,
} from "./direct-read-watch.test-support.ts";
import { eventually, flowEvidence } from "./replication.test-support.ts";
import { observeRevision, serviceFixture } from "./reference-flows.test-support.ts";

await test(
  "direct owner read/watch recovers a lost acknowledgement without a replication client",
  { timeout: 120_000 },
  async (t) => {
    const pool = new Pool({
      connectionString: "postgresql://fixture:fixture@127.0.0.1:55432/fixture",
      connectionTimeoutMillis: 2_000,
      query_timeout: 2_000,
    });
    const authority = await startAuthority(pool, "http://unused-direct-reference", randomBytes(32));
    try {
      const scope = authority.readAccess(authority.session);
      for (const expiresAt of [
        Number.NaN,
        Number.POSITIVE_INFINITY,
        Number.NEGATIVE_INFINITY,
        Date.now() - 1,
      ]) {
        const denied = directNotesReader(pool, {
          ...scope,
          access: {
            current: () => ({ kind: "allowed", expiresAt }),
            subscribe: () => () => {},
          },
        });
        try {
          assert.deepEqual(await denied.reader.read(randomUUID()), {
            kind: "unavailable",
            source: "unavailable",
            freshness: "unconfirmed",
            reason: { code: "notes.access-expired" },
          });
        } finally {
          await denied.close();
        }
      }
      await directOwnerJourney(pool, authority, t, "direct-owner-read-watch");
    } finally {
      await authority.close();
      await pool.end();
    }
  },
);

await test(
  "direct close retries failed unsubscribe debt while releasing every actual PostgreSQL listener once",
  { timeout: 120_000 },
  async (t) => {
    const pool = new Pool({
      connectionString: "postgresql://fixture:fixture@127.0.0.1:55432/fixture",
      max: 2,
      connectionTimeoutMillis: 2_000,
      query_timeout: 2_000,
    });
    const authority = await startAuthority(pool, "http://unused-direct-reference", randomBytes(32));
    const scope = authority.readAccess(authority.session);
    const attempts: number[] = [];
    const retained = new Set<() => void>();
    let reenter: (() => Promise<void>) | undefined;
    let reentered: Promise<void> | undefined;
    const direct = directNotesReader(pool, {
      ...scope,
      access: {
        current: scope.access.current,
        subscribe(changed) {
          const index = attempts.length;
          attempts.push(0);
          const stop = scope.access.subscribe(changed);
          retained.add(changed);
          return () => {
            attempts[index] = (attempts[index] ?? 0) + 1;
            if (index === 0 && attempts[index] === 1) {
              assert.ok(reenter !== undefined);
              reentered = reenter();
              throw new Error("One-shot direct access unsubscribe failure");
            }
            stop();
            retained.delete(changed);
          };
        },
      },
    });
    reenter = direct.close;
    try {
      const noteId = randomUUID();
      await pool.query(
        "INSERT INTO notes (id, owner_id, title, revision) VALUES ($1, 'fixture-owner', 'cleanup owned', 1)",
        [noteId],
      );
      let published = 0;
      const ready = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
      for (const first of ready) {
        direct.reader.watch(noteId, (value) => {
          assert.equal(value.kind, "available");
          published++;
          first.resolve();
        });
      }
      await Promise.all(ready.map((first) => first.promise));
      assert.equal(pool.idleCount, 0, "both watches own actual LISTEN connections");
      const closing = direct.close();
      assert.equal(direct.close(), closing);
      await assert.rejects(closing, /Direct Notes watch cleanup failed/);
      assert.equal(reentered, closing, "a disposer joins the reserved close flight");
      assert.deepEqual(attempts, [1, 1]);
      assert.equal(retained.size, 1, "failed unsubscribe remains owned");
      assert.equal(pool.idleCount, 2, "access cleanup failure cannot strand PG connections");
      const count = published;
      for (const changed of retained) {
        changed();
      }
      assert.equal(published, count, "late access callbacks remain fenced");
      assert.deepEqual(await direct.reader.read(noteId), {
        kind: "unavailable",
        source: "unavailable",
        freshness: "unconfirmed",
        reason: { code: "notes.scope-closed" },
      });
      const retry = direct.close();
      assert.notEqual(retry, closing);
      assert.equal(direct.close(), retry);
      await retry;
      assert.equal(direct.close(), retry);
      assert.deepEqual(attempts, [2, 1], "retry attempts only failed unsubscribe debt");
      assert.equal(retained.size, 0);
      assert.equal(pool.idleCount, 2, "successful PG release is not repeated");
      await pool.query("UPDATE notes SET revision = revision + 1 WHERE id = $1", [noteId]);
      await pool.query("SELECT pg_sleep(0.05)");
      assert.equal(published, count);
      await flowEvidence(t, "direct-cleanup-retry", {
        unsubscribeAttempts: attempts,
        connectionsReturned: 2,
        reentrantCloseJoined: true,
        lateCallbacksFenced: true,
        borrowedPoolSurvives: true,
      });
    } finally {
      await direct.close();
      await authority.close();
      await pool.end();
    }
  },
);

await test(
  "the same narrow reader exposes owner snapshots and honest disconnected cached projections",
  { timeout: 180_000 },
  async (t) => {
    const fixture = await serviceFixture(t);
    const { pool, authority, transport } = fixture;
    const noteId = randomUUID();
    await pool.query(
      "INSERT INTO notes (id, owner_id, title, revision) VALUES ($1, 'fixture-owner', 'shared reader', 1)",
      [noteId],
    );
    const device = await fixture.device("shared-reader");
    const cached = cachedNotesReader(device.notes);
    const readPool = new Pool({
      connectionString: "postgresql://fixture:fixture@127.0.0.1:55432/fixture",
      connectionTimeoutMillis: 2_000,
      query_timeout: 2_000,
    });
    const direct = directNotesReader(readPool, authority.readAccess(authority.session));
    const cachedEvents: NotesProjectionRead[] = [];
    const ownerEvents: NotesProjectionRead[] = [];
    const cachedWatch = cached.watch(noteId, (value) => {
      cachedEvents.push(value);
    });
    const ownerWatch = direct.reader.watch(noteId, (value) => {
      ownerEvents.push(value);
    });
    try {
      await device.database.connect(transport);
      await observeRevision(device, noteId, 1, "shared reader");
      await assertProjection(cached, noteId, "cached", "shared reader", 1);
      await device.database.disconnect();
      const command = {
        requestId: randomUUID(),
        noteId,
        expectedRevision: 1,
        title: "owner advanced",
      };
      authority.loseNextAcknowledgement();
      await assert.rejects(() => ownerPost(authority, "/rename", command), TypeError);
      await eventually(
        async () =>
          ownerEvents.some(
            (value) => value.kind === "available" && value.projection?.revision === 2,
          ),
        "owner read watch advanced",
      );
      await assertProjection(direct.reader, noteId, "owner", "owner advanced", 2);
      await assertProjection(cached, noteId, "cached", "shared reader", 1);
      assert.equal(
        (await device.database.getUploadQueueStats()).count,
        0,
        "direct commands create no client upload queue",
      );
      await device.database.connect(transport);
      await eventually(
        async () =>
          cachedEvents.some(
            (value) => value.kind === "available" && value.projection?.revision === 2,
          ),
        "cached mapper observes native replication",
      );
      await assertProjection(cached, noteId, "cached", "owner advanced", 2);
      await flowEvidence(t, "shared-notes-reader", {
        owner: "snapshot-at-read",
        cached: "replication-unconfirmed",
        staleWhileDisconnected: true,
        nativeWatchCaughtUp: true,
        commandQueues: 0,
      });
    } finally {
      await cachedWatch.close();
      await ownerWatch.close();
      await direct.close();
      await readPool.end();
    }
  },
);

await test(
  "revocation during an actual blocked PostgreSQL read fences its late result",
  { timeout: 120_000 },
  async () => {
    const pool = new Pool({
      connectionString: "postgresql://fixture:fixture@127.0.0.1:55432/fixture",
      application_name: "direct-read-fence",
      connectionTimeoutMillis: 2_000,
      query_timeout: 2_000,
    });
    const authority = await startAuthority(pool, "http://unused-direct-reference", randomBytes(32));
    const direct = directNotesReader(pool, authority.readAccess(authority.session));
    const locker = await pool.connect();
    try {
      const noteId = randomUUID();
      await pool.query(
        "INSERT INTO notes (id, owner_id, title, revision) VALUES ($1, 'fixture-owner', 'must stay hidden', 1)",
        [noteId],
      );
      await locker.query("BEGIN");
      await locker.query("LOCK TABLE notes IN ACCESS EXCLUSIVE MODE");
      const pending = direct.reader.read(noteId);
      await eventually(
        async () =>
          (
            await pool.query(
              "SELECT pid FROM pg_stat_activity WHERE application_name = 'direct-read-fence' AND wait_event_type = 'Lock' AND query LIKE 'SELECT title,%'",
            )
          ).rows.length > 0,
        "real owner read is blocked",
      );
      authority.setSessionAccess(authority.session, { allowed: false });
      await locker.query("COMMIT");
      assert.deepEqual(await pending, {
        kind: "unavailable",
        source: "unavailable",
        freshness: "unconfirmed",
        reason: { code: "notes.access-expired" },
      });
    } finally {
      await locker.query("ROLLBACK");
      locker.release();
      await direct.close();
      await authority.close();
      await pool.end();
    }
  },
);

await test(
  "direct owner Host restart, actual listener disconnect and natural expiry",
  { timeout: 120_000 },
  async (t) => {
    await directOwnerRecoveryJourney({
      connectionString: "postgresql://fixture:fixture@127.0.0.1:55432/fixture",
      connectionTimeoutMillis: 2_000,
      query_timeout: 2_000,
    }, t);
  },
);
