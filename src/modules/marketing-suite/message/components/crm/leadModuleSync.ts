import type { LeadTargetModule } from "../../../../../../shared/marketing-suite/lead-intake";
import { getAccessToken } from "../../../shared/services/authService";
import { crmService, type ExtendedLeadCard } from "../../services/crmService";
export type LeadModuleValues = { fullName: string; phone: string; email: string; dateOfBirth: string; address: string; registrationDate: string };
export type LeadModuleTarget = { targetModule: LeadTargetModule; targetRecordId: string };
function normalized(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[đĐ]/g, "d").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}
function answerFor(lead: ExtendedLeadCard, aliases: string[]) {
  const wanted = new Set(aliases.map(normalized));
  for (const field of lead.intakeFields || []) {
    if (wanted.has(normalized(field.key)) || wanted.has(normalized(field.label))) {
      const answer = lead.answers?.[field.key]?.trim();
      if (answer) return answer;
    }
  }
  for (const [key, answer] of Object.entries(lead.answers || {})) if (wanted.has(normalized(key)) && answer.trim()) return answer.trim();
  return "";
}
export function initialValues(lead: ExtendedLeadCard): LeadModuleValues {
  const birthday = answerFor(lead, ["birthday", "date of birth", "ngay sinh"]);
  return {
    fullName: lead.customerName || answerFor(lead, ["name", "full name", "ho ten"]),
    phone: lead.phone || answerFor(lead, ["phone", "phone number", "so dien thoai", "sdt"]),
    email: lead.email || answerFor(lead, ["email", "thu dien tu"]),
    dateOfBirth: /^\d{4}-\d{2}-\d{2}$/.test(birthday) ? birthday : "",
    address: answerFor(lead, ["address", "dia chi"]),
    registrationDate: new Date().toISOString().slice(0, 10),
  };
}
export function collectedNotes(lead: ExtendedLeadCard) {
  const labels = new Map((lead.intakeFields || []).map(field => [field.key, field.label]));
  const answers = Object.entries(lead.answers || {}).filter(([, answer]) => answer.trim())
    .map(([key, answer]) => `${labels.get(key) || key}: ${answer}`);
  return [`Thông tin từ Lead${lead.sourcePlatform ? ` (${lead.sourcePlatform})` : ""}:`, ...answers].join("\n").slice(0, 1000);
}
async function postJson(path: string, body: unknown) {
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${getAccessToken()}` },
    body: JSON.stringify(body),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.message || result.error || "Không thể tạo hồ sơ trong module đích.");
  return result;
}
function recordId(value: unknown): string {
  const raw = value && typeof value === "object" ? (value as Record<string, unknown>) : null;
  const data = raw?.data && typeof raw.data === "object" ? (raw.data as Record<string, unknown>) : null;
  const worker = raw?.worker && typeof raw.worker === "object" ? (raw.worker as Record<string, unknown>) : null;
  const id = data?._id || data?.id || raw?._id || raw?.id || worker?._id || worker?.id;
  if (typeof id !== "string" || !id) throw new Error("Module đã phản hồi thành công nhưng không trả mã hồ sơ. Hãy kiểm tra module đích trước khi thử lại.");
  return id;
}

export async function createLeadModuleRecord(lead: ExtendedLeadCard, values: LeadModuleValues, activeTargetModule: LeadTargetModule, companyCode: string, branchId: string) {
  if (activeTargetModule === "students") {
    return recordId(await postJson("/api/v1/students", {
      fullName: values.fullName.trim(), phone: values.phone.trim(), email: values.email.trim(),
      registrationDate: values.registrationDate, birthday: values.dateOfBirth, address: values.address.trim(),
      referral: `Lead ${lead.sourcePlatform || "thủ công"}`,
    }));
  }
  if (activeTargetModule === "healthcare") {
    return recordId(await postJson("/api/v1/healthcare/patients", {
      name: values.fullName.trim(), phone: values.phone.trim(), dateOfBirth: values.dateOfBirth,
      address: values.address.trim(), note: collectedNotes(lead),
    }));
  }
  if (!companyCode) throw new Error("Không xác định được doanh nghiệp để tạo hồ sơ lao động.");
  const params = new URLSearchParams({ companyCode, ...(branchId ? { branchId } : {}) });
  return recordId(await postJson(`/api/v1/worker-management/workers?${params}`, {
    fullName: values.fullName.trim(), phone: values.phone.trim(), email: values.email.trim(),
    birthday: values.dateOfBirth, address: values.address.trim(), note: collectedNotes(lead),
  }));
}



export function missingModuleFields(values: LeadModuleValues, target: LeadTargetModule) {
  const missing: (keyof LeadModuleValues)[] = [];
  if (!values.fullName.trim()) missing.push("fullName");
  if (target === "students") {
    if (!values.phone.trim()) missing.push("phone");
    if (!values.email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email.trim())) missing.push("email");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(values.registrationDate)) missing.push("registrationDate");
  }
  return missing;
}
const pendingMemory = new Map<string, LeadModuleTarget>();
function pendingKey(company: string, branch: string, id: string) { return `lead-module-link:${company}:${branch}:${id}`; }
export function readPendingModuleTarget(company: string, branch: string, id: string): LeadModuleTarget | undefined {
  const key = pendingKey(company, branch, id);
  if (pendingMemory.has(key)) return pendingMemory.get(key);
  try {
    const stored = JSON.parse(sessionStorage.getItem(key) || "null");
    if (stored && ["students", "healthcare", "workers"].includes(stored.targetModule) && typeof stored.targetRecordId === "string" && stored.targetRecordId) return stored;
  } catch { /* Memory remains available when session storage is restricted. */ }
}
export function retainModuleTarget(company: string, branch: string, id: string, target: LeadModuleTarget) {
  const key = pendingKey(company, branch, id);
  pendingMemory.set(key, target);
  try { sessionStorage.setItem(key, JSON.stringify(target)); } catch { /* Preserve in memory. */ }
}
export async function linkLeadModuleRecord(company: string, branch: string, id: string, target: LeadModuleTarget) {
  const linked = await crmService.markLeadModuleSynced(id, target);
  const key = pendingKey(company, branch, id);
  pendingMemory.delete(key);
  try { sessionStorage.removeItem(key); } catch { /* Memory has been cleared. */ }
  return linked;
}
