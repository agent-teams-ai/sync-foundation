import { Schema, Table, column } from "@powersync/node";
import { createPowerSyncGroup } from "@agent-teams/sync-foundation/get-modular";
import type { PowerSyncUploadOptions } from "@agent-teams/sync-foundation/powersync";
import { validTemplateIdentity, validTemplateName } from "./templates-model.ts";
import type { CreateTemplate, TemplateReceipt } from "./templates-model.ts";

export function createTemplateTables() {
  return {
    template_intents: Table.createInsertOnly({ template_id: column.text, label: column.text }),
    template_drafts: Table.createLocalOnly({ label: column.text, revision: column.integer }),
    template_receipts: Table.createLocalOnly({
      draft_revision: column.integer,
      template_id: column.text,
      label: column.text,
      status: column.text,
    }),
  };
}

export const templateSchema = new Schema(createTemplateTables());

function validatedReceipt(value: unknown): TemplateReceipt {
  if (value !== "created" && value !== "denied") {
    throw new Error("Unrecognized template receipt");
  }
  return value;
}

export function templateUploadOptions(
  submit: (command: CreateTemplate) => Promise<TemplateReceipt>,
): PowerSyncUploadOptions<CreateTemplate, TemplateReceipt> {
  return {
    table: "template_intents",
    decode(requestId, payload) {
      if (!validTemplateIdentity(requestId) || typeof payload !== "object" || payload === null ||
        !("template_id" in payload) || typeof payload.template_id !== "string" ||
        !validTemplateIdentity(payload.template_id) || !("label" in payload) ||
        typeof payload.label !== "string" || !validTemplateName(payload.label)) {
        throw new Error("Unrecognized template command");
      }
      return { requestId, templateId: payload.template_id, name: payload.label };
    },
    submit,
    async persistReceipt(database, command, receipt) {
      const result = validatedReceipt(receipt);
      await database.writeTransaction(async (tx) => {
        const rows = await tx.getAll<{ template_id: string; label: string; status: string }>(
          "SELECT template_id, label, status FROM template_receipts WHERE id = ?", [command.requestId],
        );
        const original = rows[0];
        if (original === undefined || original.template_id !== command.templateId || original.label !== command.name ||
          (original.status !== "pending-or-unknown" && original.status !== result)) {
          throw new Error("Template receipt does not match its retained admission");
        }
        await tx.execute("UPDATE template_receipts SET status = ? WHERE id = ?", [result, command.requestId]);
      });
    },
  };
}

export function createTemplateSyncGroup(submit: (command: CreateTemplate) => Promise<TemplateReceipt>) {
  return createPowerSyncGroup({
    ...templateUploadOptions(submit),
    fetchCredentials: async () => null,
  });
}
