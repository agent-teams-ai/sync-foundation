/** Pure Notes command contract, shared by the reference owner and its adapters. */
export interface RenameIntent {
  readonly requestId: string;
  readonly noteId: string;
  readonly expectedRevision: number;
  readonly title: string;
}

export type Outcome = "committed" | "conflict" | "denied";
