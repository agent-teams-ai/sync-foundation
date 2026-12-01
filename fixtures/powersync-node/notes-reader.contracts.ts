import type { NoteReason } from "./notes-client.contracts.ts";

/** Private Notes feature seam. Neither a draft API nor a Sync package export. */
export type NotesProjectionRead =
  | {
      readonly kind: "available";
      readonly source: "owner";
      readonly freshness: "snapshot-at-read";
      readonly noteId: string;
      readonly projection: { readonly title: string; readonly revision: number } | null;
    }
  | {
      readonly kind: "available";
      readonly source: "cached";
      readonly freshness: "replication-unconfirmed";
      readonly noteId: string;
      readonly projection: { readonly title: string; readonly revision: number } | null;
    }
  | {
      readonly kind: "unavailable";
      readonly source: "unavailable";
      readonly freshness: "unconfirmed";
      readonly reason: NoteReason;
    };

/** A null cached projection is unobserved; a null owner read is scope-filtered absence. */
export interface NotesReader {
  readonly read: (noteId: string) => Promise<NotesProjectionRead>;
  /** Latest snapshots, not a durable event log. Closing fences later callbacks. */
  readonly watch: (
    noteId: string,
    changed: (value: NotesProjectionRead) => void,
  ) => {
    readonly close: () => Promise<void>;
  };
}
