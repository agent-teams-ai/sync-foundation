import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { openClient } from "./client.ts";
import { recoveryContractFailure } from "./notes-recovery.failure.ts";
import type { CreateFreshNotesTestStore } from "./notes-recovery.composition-contracts.ts";

/** Only this physical creation path supplies first-open provenance. */
export const createFreshNotesTestStore: CreateFreshNotesTestStore = async (binding, assertCurrent = () => {}) => {
  const directory = await mkdtemp(join(tmpdir(), "notes-recovery-"));
  const filename = join(directory, "notes.sqlite");
  let db: Awaited<ReturnType<typeof openClient>>;
  try { db = await openClient(filename); }
  catch (error) {
    try { await rm(directory, { recursive: true, force: true }); }
    catch (cleanupError) { throw new AggregateError([error, cleanupError], "Fresh Notes database open and directory cleanup failed", { cause: cleanupError }); }
    throw error;
  }
  const scope = { ...binding };
  let active = true;
  let consumed = false;
  let cleaning: Promise<void> | undefined;
  return {
    filename, db,
    storeOrigin: {
      kind: "created-for-this-open",
      beginEstablishment(database, selected) {
        const reused = consumed;
        consumed = true;
        const fence = () => {
          assertCurrent();
          if (!active || db.closed || database !== db || selected.targetId !== scope.targetId ||
              selected.actorId !== scope.actorId) { throw recoveryContractFailure(); }
        };
        fence();
        if (reused) { throw recoveryContractFailure(); }
        return fence;
      },
    },
    cleanup() {
      active = false;
      cleaning ??= (async () => {
        if (!db.closed) { await db.close(); }
        await rm(directory, { recursive: true, force: true });
      })().catch((error: unknown) => {
        cleaning = undefined;
        throw error;
      });
      return cleaning;
    },
  };
};
