/** The template reference owns one mutable draft, independently of Notes. */
export type TemplateDraft = {
  readonly name: string;
  readonly revision: number;
};

export type TemplateReason =
  | { readonly code: "templates.stale-draft"; readonly currentRevision: number }
  | { readonly code: "templates.invalid-name" }
  | { readonly code: "templates.draft-missing" }
  | { readonly code: "templates.pending-creation" }
  | { readonly code: "templates.capacity" }
  | { readonly code: "templates.storage-unavailable" }
  | { readonly code: "templates.scope-closed" };

export type TemplateCreationState = "pending-or-unknown" | "created" | "denied";

export type TemplateCreation = {
  readonly requestId: string;
  readonly draftRevision: number;
  readonly state: TemplateCreationState;
};

export type TemplateRead =
  | {
    readonly kind: "available";
    readonly draft: TemplateDraft | null;
    readonly creation: TemplateCreation | null;
  }
  | { readonly kind: "unavailable"; readonly reason: TemplateReason };

export type TemplateSave =
  | { readonly kind: "saved"; readonly draft: TemplateDraft }
  | { readonly kind: "refused"; readonly reason: TemplateReason };

export type TemplateAdmission =
  | { readonly kind: "admitted"; readonly requestId: string; readonly repeated: boolean }
  | { readonly kind: "refused"; readonly reason: TemplateReason };

export type TemplateCreationRead =
  | { readonly kind: "known"; readonly state: TemplateCreationState }
  | { readonly kind: "unknown" }
  | { readonly kind: "unavailable"; readonly reason: TemplateReason };

/** Fixed-scope authoring over a borrowed store; closing never erases its data. */
export interface TemplateAuthoring {
  readonly readDraft: () => Promise<TemplateRead>;
  readonly saveName: (name: string, expectedRevision: number) => Promise<TemplateSave>;
  /** Repeated admission of one draft revision returns its original identity. */
  readonly createFromDraft: (revision: number) => Promise<TemplateAdmission>;
  readonly readCreation: (requestId: string) => Promise<TemplateCreationRead>;
  /** Seal authoring and settle local calls; the Host still owns the database. */
  readonly close: () => Promise<void>;
}
