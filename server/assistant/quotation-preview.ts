import type { AssistantInputField, AssistantValue, AssistantWorkflow } from "../../src/shared/assistant-workflow";
import { documentInfoKeys } from "../../src/shared/quotation-document-info";
import type { AssistantOperation } from "./catalog";

const editable = new Set([
  "settings.update", "catalog.create", "catalog.update", "catalog.duplicate", "template.update",
  "customer-quote.create", "customer-quote.clone", "estimate.clone", "estimate.direct", "estimate.create", "estimate.from-customer",
  "quote.update", "quote.reject", "contract.create", "contract.update", "contract.sign",
  "acceptance.create", "acceptance.update", "budget.create", "budget.quantity", "budget.answer",
  "budget.assumption", "budget.missing", "request.create",
]);
const contacts = ["customerName", "customerEmail", "customerPhone"];
const excluded = new Set(["sourceRequirements", "requestText", "question", "index", "removeProduct", "targetBranch"]);
const info = new Set<string>(documentInfoKeys);

export function quotationPreviewFields(op: AssistantOperation, workflow: AssistantWorkflow,
  values: Record<string, AssistantValue>, defaulted: string[]): AssistantInputField[] {
  if (op.module !== "quotation" || op.readOnly || !editable.has(op.id.slice("quotation.".length))) return [];
  const existing = JSON.parse(String(values.__assistantQuotationRecord || "{}"));
  const customer = op.id === "quotation.quote.update" && existing?.kind === "customer";
  if (customer && !contacts.some(key => values[key] !== undefined)) return [];
  const documentUpdate = ["quotation.contract.update", "quotation.acceptance.update"].includes(op.id);
  const editingInfo = documentInfoKeys.some(key => values[key] !== undefined && !key.startsWith("project"))
    || !workflow.fields.some(f => f.source === "body" && !info.has(f.key) && values[f.key] !== undefined);
  const result: AssistantInputField[] = [];
  for (const field of workflow.fields) {
    const { key, label, type, min, max, integer, pattern } = field;
    if (!op.fields.some(f => f.key === key && f.source === "body") || field.reference || field.options
      || type === "reference" || type === "json" || type === "datetime" || excluded.has(key)
      || key.endsWith("Confirmed") || key.endsWith("Id") && !/taxId$/i.test(key)
      || customer && !contacts.includes(key) || op.id === "quotation.budget.missing" && key === "name") continue;
    if (documentUpdate && info.has(key) !== editingInfo && !(op.id === "quotation.contract.update" && key.startsWith("project"))) continue;
    const raw = defaulted.includes(key) ? undefined : values[key] ?? (op.id.endsWith(".update") ? existing?.[key] : undefined);
    const value = typeof raw === "string" || typeof raw === "number" || typeof raw === "boolean" ? raw : undefined;
    const required = !!field.required || !!(field.requiredWhen?.present && values[field.requiredWhen.field]);
    result.push({ key, label, type, min, max, integer, pattern, value, required: required && !defaulted.includes(key) });
  }
  return result;
}
