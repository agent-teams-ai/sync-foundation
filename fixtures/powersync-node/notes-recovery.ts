import { selectedNoteOriginal } from "./notes-recovery.local.ts";
import { noteLookupFailure, resolveOriginalNote } from "./notes-recovery.lookup.ts";
import { NotesRecoveryContext } from "./notes-recovery.scope.ts";
import { recoveryUploadOptions } from "./notes-recovery.upload.ts";
import type { PrepareNotesRecovery } from "./notes-recovery.composition-contracts.ts";

/** Profile A local hydration; borrowed native storage and access remain Host-owned. */
export const prepareNotesRecovery: PrepareNotesRecovery = async (database, options) => {
  const context = new NotesRecoveryContext(database, options);
  await context.hydrate();
  return {
    ...(options.recoveryOnly === true ? { recoveryOnlyBinding: Object.freeze({ ...options.binding }) } : {}),
    current: () => context.current(),
    subscribe: (changed) => context.subscribe(changed),
    async refreshAuthority() {
      try { return await context.refresh(); }
      catch (error) {
        const failure = noteLookupFailure(error);
        return failure.kind === "unknown" || failure.kind === "unavailable" ? failure
          : { kind: "unavailable", reason: { code: "notes.recovery-contract-unavailable" } };
      }
    },
    async resolveCommandOutcome(selection) {
      try {
        return await context.run(async () => {
          const original = await selectedNoteOriginal(database, selection);
          context.assertAccess();
          return resolveOriginalNote(context, original);
        });
      } catch (error) { return noteLookupFailure(error); }
    },
    uploadOptions: (pass) => recoveryUploadOptions(context, pass),
    close: () => context.close(),
  };
};
