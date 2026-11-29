import type { DatabaseSync } from "node:sqlite";
import { validTemplateIdentity, validTemplateName } from "./templates-model.ts";
import type { CreateTemplate, TemplateReceipt } from "./templates-model.ts";

/** An independent fully local owner; it does not depend on Notes or Postgres. */
export function initializeTemplateOwner(database: DatabaseSync): void {
  database.exec(`
    CREATE TABLE IF NOT EXISTS templates (id TEXT PRIMARY KEY, label TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS applied (
      id TEXT PRIMARY KEY,
      template_id TEXT NOT NULL,
      label TEXT NOT NULL,
      result TEXT NOT NULL CHECK (result IN ('created', 'denied'))
    );
  `);
}

export function createTemplateOwner(database: DatabaseSync): (command: CreateTemplate) => Promise<TemplateReceipt> {
  return async (command) => {
    if (!validTemplateIdentity(command.requestId) || !validTemplateIdentity(command.templateId) ||
      !validTemplateName(command.name)) {
      return "denied";
    }
    database.exec("BEGIN IMMEDIATE");
    try {
      const previous = database.prepare("SELECT template_id, label, result FROM applied WHERE id = ?").get(command.requestId);
      if (previous !== undefined) {
        if (previous.result !== "created" && previous.result !== "denied") {
          throw new Error("Unrecognized stored template receipt");
        }
        const result = previous.template_id === command.templateId && previous.label === command.name
          ? previous.result : "denied";
        database.exec("COMMIT");
        return result;
      }
      const inserted = database.prepare("INSERT OR IGNORE INTO templates (id, label) VALUES (?, ?)").run(command.templateId, command.name);
      const result = inserted.changes === 1 ? "created" : "denied";
      database.prepare("INSERT INTO applied (id, template_id, label, result) VALUES (?, ?, ?, ?)")
        .run(command.requestId, command.templateId, command.name, result);
      database.exec("COMMIT");
      return result;
    } catch (error) {
      database.exec("ROLLBACK");
      throw error;
    }
  };
}
