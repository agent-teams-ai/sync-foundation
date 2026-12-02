import type { Notification, Pool, PoolClient } from "pg";
import type { NoteReason } from "./notes-client.contracts.ts";
import type { NotesDirectReadAccess } from "./notes-direct-read.contracts.ts";
import type { NotesProjectionRead, NotesReader } from "./notes-reader.contracts.ts";

const channel = "sync_reference_notes";
const validId = (value: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu.test(value);
const unavailable = (reason: NoteReason): NotesProjectionRead => ({
  kind: "unavailable",
  source: "unavailable",
  freshness: "unconfirmed",
  reason,
});

function restriction(scope: NotesDirectReadAccess, closed: boolean): NoteReason | null {
  if (closed) {
    return { code: "notes.scope-closed" };
  }
  const access = scope.access.current();
  return access.kind === "allowed" &&
    Number.isFinite(access.expiresAt) &&
    access.expiresAt > Date.now()
    ? null
    : { code: "notes.access-expired" };
}

async function snapshot(
  reader: Pool | PoolClient,
  scope: NotesDirectReadAccess,
  noteId: string,
  isClosed: () => boolean,
): Promise<NotesProjectionRead> {
  const denied = restriction(scope, isClosed());
  if (denied !== null) {
    return unavailable(denied);
  }
  if (!validId(noteId)) {
    return unavailable({ code: "notes.invalid-input" });
  }
  try {
    const result = await reader.query<{ title: unknown; revision: unknown }>(
      "SELECT title, revision FROM notes WHERE id = $1 AND owner_id = $2",
      [noteId, scope.actorId],
    );
    const after = restriction(scope, isClosed());
    if (after !== null) {
      return unavailable(after);
    }
    const row = result.rows[0];
    let projection: { readonly title: string; readonly revision: number } | null = null;
    if (row !== undefined) {
      const { title, revision } = row;
      if (
        typeof title !== "string" ||
        typeof revision !== "number" ||
        !Number.isSafeInteger(revision) ||
        revision < 1
      ) {
        throw new Error("Invalid owner projection");
      }
      projection = { title, revision };
    }
    return {
      kind: "available",
      source: "owner",
      freshness: "snapshot-at-read",
      noteId: noteId.toLowerCase(),
      projection,
    };
  } catch {
    return unavailable(restriction(scope, isClosed()) ?? { code: "notes.storage-unavailable" });
  }
}

interface WatchOwner {
  readonly closed: () => boolean;
  readonly watches: Set<ReturnType<NotesReader["watch"]>>;
}

function watchOwner(
  pool: Pool,
  scope: NotesDirectReadAccess,
  noteId: string,
  changed: (value: NotesProjectionRead) => void,
  owner: WatchOwner,
): ReturnType<NotesReader["watch"]> {
  let stopped = false;
  let listening = false;
  let dirty = false;
  let failed = false;
  let client: PoolClient | undefined;
  let running: Promise<void> | undefined;
  let stopping: Promise<void> | undefined;
  let last = "";
  let callbackFailure: unknown;
  const visible = () => !owner.closed() && !stopped;
  const invalidated = () => dirty;
  const publish = async () => {
    while (dirty && visible()) {
      dirty = false;
      const value =
        client === undefined || failed
          ? unavailable(restriction(scope, owner.closed()) ?? { code: "notes.storage-unavailable" })
          : await snapshot(client, scope, noteId, () => owner.closed() || stopped);
      const denied = restriction(scope, owner.closed());
      const current = denied === null ? value : unavailable(denied);
      const key = JSON.stringify(current);
      if (visible() && !invalidated() && key !== last) {
        last = key;
        changed(current);
      }
    }
  };
  const refresh = () => {
    if (!visible()) {
      return;
    }
    dirty = true;
    if (!listening) {
      return;
    }
    running ??= publish()
      .catch((error: unknown) => {
        callbackFailure = error;
        stopped = true;
      })
      .finally(() => {
        running = undefined;
        if (dirty && visible()) {
          refresh();
        }
      });
  };
  const notification = (value: Notification) => {
    if (value.channel === channel && value.payload === noteId) {
      refresh();
    }
  };
  const disconnected = () => {
    failed = true;
    refresh();
  };
  const remainingStops = new Set([scope.access.subscribe(refresh)]);
  const start = (async () => {
    const connected = await pool.connect();
    client = connected;
    connected.on("error", disconnected);
    remainingStops.add(() => {
      connected.removeListener("error", disconnected);
    });
    connected.on("end", disconnected);
    remainingStops.add(() => {
      connected.removeListener("end", disconnected);
    });
    connected.on("notification", notification);
    remainingStops.add(() => {
      connected.removeListener("notification", notification);
    });
    // Autocommit LISTEN completes before the first snapshot. Notifications only
    // invalidate; every delivered value is reread with the current owner scope.
    await client.query("LISTEN " + channel);
    listening = true;
    refresh();
  })().catch(() => {
    failed = true;
    listening = true;
    refresh();
  });
  const subscription = {
    close(): Promise<void> {
      if (stopping !== undefined) {
        return stopping;
      }
      stopped = true;
      // Reserve the flight before a disposer can reenter. Keep failed
      // cleanup owned for an explicit retry, including a failed unsubscribe.
      const attempt: Promise<void> = Promise.resolve()
        .then(async () => {
          await start;
          await running;
          const failures: unknown[] = [];
          if (client !== undefined) {
            try {
              if (listening && !failed) {
                await client.query("UNLISTEN " + channel);
                listening = false;
              }
            } catch (error) {
              failed = true;
              failures.push(error);
            }
          }
          for (const stop of remainingStops) {
            try {
              stop();
              remainingStops.delete(stop);
            } catch (error) {
              failures.push(error);
            }
          }
          if (client !== undefined) {
            try {
              client.release(failed);
              client = undefined;
              listening = false;
            } catch (error) {
              failed = true;
              failures.push(error);
            }
          }
          if (callbackFailure !== undefined) {
            failures.push(new Error("Direct Notes observer failed", { cause: callbackFailure }));
            callbackFailure = undefined;
          }
          if (failures.length !== 0) {
            throw new AggregateError(failures, "Direct Notes subscription cleanup failed");
          }
          owner.watches.delete(subscription);
          return;
        })
        .catch((error: unknown) => {
          if (stopping === attempt) {
            stopping = undefined;
          }
          throw error;
        });
      stopping = attempt;
      return attempt;
    },
  };
  owner.watches.add(subscription);
  return subscription;
}

/** Host borrows a bounded PG pool; this private adapter owns only its LISTEN subscriptions. */
export function directNotesReader(
  pool: Pool,
  scope: NotesDirectReadAccess,
): {
  readonly reader: NotesReader;
  readonly close: () => Promise<void>;
} {
  let closed = false;
  let closing: Promise<void> | undefined;
  const watches = new Set<{ readonly close: () => Promise<void> }>();
  const reader: NotesReader = {
    read: (noteId) => snapshot(pool, scope, noteId, () => closed),
    watch(inputId, changed) {
      const noteId = inputId.toLowerCase();
      if (closed || !validId(noteId)) {
        changed(unavailable(restriction(scope, closed) ?? { code: "notes.invalid-input" }));
        return { close: async () => {} };
      }
      return watchOwner(pool, scope, noteId, changed, { closed: () => closed, watches });
    },
  };
  return {
    reader,
    close() {
      if (closing !== undefined) {
        return closing;
      }
      closed = true;
      const attempt: Promise<void> = Promise.resolve()
        .then(async () => {
          const results = await Promise.allSettled([...watches].map((watch) => watch.close()));
          const failures: unknown[] = [];
          for (const result of results) {
            if (result.status === "rejected") {
              failures.push(result.reason);
            }
          }
          if (failures.length !== 0) {
            throw new AggregateError(failures, "Direct Notes watch cleanup failed");
          }
          return;
        })
        .catch((error: unknown) => {
          if (closing === attempt) {
            closing = undefined;
          }
          throw error;
        });
      closing = attempt;
      return attempt;
    },
  };
}
