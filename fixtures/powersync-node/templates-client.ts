import type { CommonPowerSyncDatabase } from "@powersync/common";
import type {
  TemplateAdmission, TemplateAuthoring, TemplateCreation, TemplateCreationRead, TemplateCreationState,
  TemplateDraft, TemplateRead, TemplateReason, TemplateSave,
} from "./templates-client.contracts.ts";
import { validTemplateIdentity, validTemplateName } from "./templates-model.ts";

interface DraftRow {
  readonly label: unknown;
  readonly revision: unknown;
}

interface CreationRow {
  readonly id: unknown;
  readonly draft_revision: unknown;
  readonly status: unknown;
}

interface AdmissionRow extends CreationRow {
  readonly template_id: unknown;
  readonly label: unknown;
}

function draftValue(row: DraftRow): TemplateDraft {
  if (typeof row.label !== "string" || !validTemplateName(row.label) ||
    typeof row.revision !== "number" || !Number.isSafeInteger(row.revision) || row.revision < 1) {
    throw new Error("Unreadable template draft");
  }
  return { name: row.label, revision: row.revision };
}

function creationState(value: unknown): TemplateCreationState {
  if (value !== "pending-or-unknown" && value !== "created" && value !== "denied") {
    throw new Error("Unreadable template creation");
  }
  return value;
}

function creationValue(row: CreationRow): TemplateCreation {
  if (typeof row.id !== "string" || !validTemplateIdentity(row.id) ||
    typeof row.draft_revision !== "number" || !Number.isSafeInteger(row.draft_revision) || row.draft_revision < 1) {
    throw new Error("Unreadable template admission");
  }
  return { requestId: row.id, draftRevision: row.draft_revision, state: creationState(row.status) };
}

class TemplateClient implements TemplateAuthoring {
  private closed = false;
  private readonly active = new Set<Promise<unknown>>();

  private readonly database: CommonPowerSyncDatabase;
  private readonly nextId: () => string;

  constructor(database: CommonPowerSyncDatabase, nextId: () => string) {
    this.database = database;
    this.nextId = nextId;
  }

  private perform<Outcome>(
    work: () => Promise<Outcome>,
    refuse: (reason: TemplateReason) => Outcome,
  ): Promise<Outcome> {
    if (this.closed) { return Promise.resolve(refuse({ code: "templates.scope-closed" })); }
    const pending: Promise<Outcome> = Promise.resolve().then(work)
      .catch(() => refuse({ code: "templates.storage-unavailable" }))
      .finally(() => { this.active.delete(pending); });
    this.active.add(pending);
    return pending;
  }

  readDraft(): Promise<TemplateRead> {
    return this.perform<TemplateRead>(() => this.database.readTransaction<TemplateRead>(async (tx) => {
      const drafts = await tx.getAll<DraftRow>("SELECT label, revision FROM template_drafts WHERE id = 'current'");
      const creations = await tx.getAll<CreationRow>(
        "SELECT id, draft_revision, status FROM template_receipts ORDER BY draft_revision DESC LIMIT 1",
      );
      return {
        kind: "available",
        draft: drafts[0] === undefined ? null : draftValue(drafts[0]),
        creation: creations[0] === undefined ? null : creationValue(creations[0]),
      };
    }), (reason) => ({ kind: "unavailable", reason }));
  }

  saveName(name: string, expectedRevision: number): Promise<TemplateSave> {
    return this.perform<TemplateSave>(async () => {
      if (!validTemplateName(name)) { return { kind: "refused", reason: { code: "templates.invalid-name" } }; }
      return this.database.writeTransaction<TemplateSave>(async (tx) => {
        const rows = await tx.getAll<DraftRow>("SELECT label, revision FROM template_drafts WHERE id = 'current'");
        const current = rows[0] === undefined ? null : draftValue(rows[0]);
        const currentRevision = current?.revision ?? 0;
        if (!Number.isSafeInteger(expectedRevision) || expectedRevision !== currentRevision) {
          return { kind: "refused", reason: { code: "templates.stale-draft", currentRevision } };
        }
        if (!Number.isSafeInteger(currentRevision + 1)) {
          return { kind: "refused", reason: { code: "templates.capacity" } };
        }
        const draft = { name, revision: currentRevision + 1 };
        await tx.execute("INSERT OR REPLACE INTO template_drafts (id, label, revision) VALUES ('current', ?, ?)",
          [draft.name, draft.revision]);
        return { kind: "saved", draft };
      });
    }, (reason) => ({ kind: "refused", reason }));
  }

  createFromDraft(revision: number): Promise<TemplateAdmission> {
    return this.perform<TemplateAdmission>(() => this.database.writeTransaction<TemplateAdmission>(async (tx) => {
      if (!Number.isSafeInteger(revision) || revision < 1) {
        const rows = await tx.getAll<DraftRow>("SELECT label, revision FROM template_drafts WHERE id = 'current'");
        return {
          kind: "refused",
          reason: { code: "templates.stale-draft", currentRevision: rows[0] === undefined ? 0 : draftValue(rows[0]).revision },
        };
      }
      const previous = await tx.getAll<AdmissionRow>(
        "SELECT id, draft_revision, template_id, label, status FROM template_receipts WHERE draft_revision = ?", [revision],
      );
      const admitted = previous[0];
      if (admitted !== undefined) {
        const creation = creationValue(admitted);
        if (typeof admitted.template_id !== "string" || !validTemplateIdentity(admitted.template_id) ||
          typeof admitted.label !== "string" || !validTemplateName(admitted.label)) {
          throw new Error("Unreadable retained template command");
        }
        return { kind: "admitted", requestId: creation.requestId, repeated: true };
      }
      const drafts = await tx.getAll<DraftRow>("SELECT label, revision FROM template_drafts WHERE id = 'current'");
      if (drafts[0] === undefined) { return { kind: "refused", reason: { code: "templates.draft-missing" } }; }
      const draft = draftValue(drafts[0]);
      if (revision !== draft.revision) {
        return { kind: "refused", reason: { code: "templates.stale-draft", currentRevision: draft.revision } };
      }
      const retained = await tx.getAll<CreationRow>("SELECT id, draft_revision, status FROM template_receipts");
      for (const row of retained) {
        if (creationValue(row).state === "pending-or-unknown") {
          return { kind: "refused", reason: { code: "templates.pending-creation" } };
        }
      }
      if (retained.length >= 8) { return { kind: "refused", reason: { code: "templates.capacity" } }; }
      const requestId = this.nextId();
      const templateId = this.nextId();
      if (!validTemplateIdentity(requestId) || !validTemplateIdentity(templateId)) {
        throw new Error("Invalid template admission identity");
      }
      const collision = await tx.getAll<{ id: string }>(
        "SELECT id FROM template_receipts WHERE id = ? OR template_id = ?", [requestId, templateId],
      );
      if (collision.length !== 0) { throw new Error("Template admission identity already retained"); }
      await tx.execute(
        "INSERT INTO template_receipts (id, draft_revision, template_id, label, status) VALUES (?, ?, ?, ?, 'pending-or-unknown')",
        [requestId, draft.revision, templateId, draft.name],
      );
      await tx.execute("INSERT INTO template_intents (id, template_id, label) VALUES (?, ?, ?)",
        [requestId, templateId, draft.name]);
      return { kind: "admitted", requestId, repeated: false };
    }), (reason) => ({ kind: "refused", reason }));
  }

  readCreation(requestId: string): Promise<TemplateCreationRead> {
    return this.perform<TemplateCreationRead>(async () => {
      const rows = await this.database.getAll<{ status: unknown }>(
        "SELECT status FROM template_receipts WHERE id = ?", [requestId],
      );
      return rows[0] === undefined
        ? { kind: "unknown" }
        : { kind: "known", state: creationState(rows[0].status) };
    }, (reason) => ({ kind: "unavailable", reason }));
  }

  async close(): Promise<void> {
    this.closed = true;
    await Promise.all(this.active);
  }
}

/** The local Host supplies its borrowed durable store and identity generator. */
export function createTemplateAuthoring(database: CommonPowerSyncDatabase, nextId: () => string): TemplateAuthoring {
  return new TemplateClient(database, nextId);
}
