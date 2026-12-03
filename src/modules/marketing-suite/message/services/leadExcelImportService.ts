import { getAccessToken } from "../../shared/services/authService";
import type { LeadExcelBindings, LeadExcelFieldMapping, LeadExcelScope, LeadImportHistory, LeadImportJob, LeadImportMapping, LeadWorkbookInspection } from "../../../../../shared/marketing-suite/lead-excel-import";

const base = "/api/v1/omni-inbox";
async function response(path: string, init?: RequestInit) {
  const res = await fetch(`${base}${path}`, { ...init, headers: { Authorization: `Bearer ${getAccessToken()}`, ...init?.headers } });
  if (!res.ok) {
    const error = await res.json().catch(() => ({}));
    throw new Error(error.message || error.error?.message || "Không thể xử lý file Excel.");
  }
  return res;
}
async function request<T>(path: string, init?: RequestInit): Promise<T> { return (await (await response(path, init)).json()).data; }
function upload(file: File, mapping?: LeadImportMapping, source?: string, bindings?: LeadExcelBindings) {
  const body = new FormData(); body.append("file", file);
  if (mapping) body.append("mapping", JSON.stringify(mapping));
  if (source) body.append("source", source);
  if (bindings && Object.keys(bindings).length) body.append("bindings", JSON.stringify(bindings));
  return { method: "POST", body };
}
export const leadExcelImportService = {
  fieldMapping: (id: string) => request<LeadExcelFieldMapping>(`/lead-imports/${encodeURIComponent(id)}/field-mapping`),
  confirmMapping: (id: string, bindings: LeadExcelBindings) => request<boolean>(`/lead-imports/${encodeURIComponent(id)}/field-mapping`, {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ bindings }),
  }),
  inspect: (file: File, scope?: LeadExcelScope) => request<LeadWorkbookInspection>(`/lead-imports/inspect${scopeQuery(scope)}`, upload(file)),
  preview: (file: File, mapping: LeadImportMapping, source: string, bindings?: LeadExcelBindings, scope?: LeadExcelScope) => request<LeadImportJob>(`/lead-imports${scopeQuery(scope)}`, upload(file, mapping, source, bindings)),
  list: () => request<Array<Pick<LeadImportJob, "id" | "fileName" | "source" | "status" | "createdAt">>>("/lead-imports"),
  get: (id: string) => request<LeadImportJob>(`/lead-imports/${encodeURIComponent(id)}`),
  process: (id: string) => request<LeadImportJob>(`/lead-imports/${encodeURIComponent(id)}/process`, { method: "POST" }),
  history: (id: string, before?: string) => request<{ items: LeadImportHistory[]; before?: string }>(`/leads/${encodeURIComponent(id)}/excel-history${before ? `?before=${encodeURIComponent(before)}` : ""}`),
  async downloadIssues(id: string) {
    const blob = await (await response(`/lead-imports/${encodeURIComponent(id)}/issues`)).blob();
    const url = URL.createObjectURL(blob); const link = document.createElement("a");
    link.href = url; link.download = "lead-import-can-kiem-tra.xlsx"; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
};
function scopeQuery(scope?: LeadExcelScope) {
  return scope ? `?${new URLSearchParams({ platform: scope.platform, accountId: scope.accountId })}` : "";
}
