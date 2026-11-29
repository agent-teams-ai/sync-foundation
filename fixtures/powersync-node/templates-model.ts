export interface CreateTemplate {
  readonly requestId: string;
  readonly templateId: string;
  readonly name: string;
}

export type TemplateReceipt = "created" | "denied";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function validTemplateIdentity(value: string): boolean {
  return uuid.test(value);
}

export function validTemplateName(value: string): boolean {
  return typeof value === "string" && value.trim().length > 0 && value.length <= 256;
}
