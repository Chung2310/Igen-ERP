export const LEAD_IMPORT_TARGETS = [
  { value: "name", label: "Tên khách hàng" },
  { value: "phone", label: "Số điện thoại" },
  { value: "code", label: "Mã khách hàng / bệnh nhân" },
  { value: "email", label: "Email" },
  { value: "company", label: "Doanh nghiệp" },
  { value: "extra", label: "Thông tin bổ sung" },
  { value: "ignore", label: "Bỏ qua" },
] as const;
export type LeadImportTarget = typeof LEAD_IMPORT_TARGETS[number]["value"];
export type LeadImportMapping = Record<string, LeadImportTarget>;
export type LeadImportColumn = { key: string; label: string; sample: string; target: LeadImportTarget };
export type LeadImportSheet = { name: string; headerRow: number; rows: number; issue?: string };
export type LeadWorkbookInspection = { columns: LeadImportColumn[]; sheets: LeadImportSheet[]; totalRows: number; targets?: LeadExcelFieldMapping["targets"]; suggestions?: LeadExcelBindings };
export type LeadImportIssue = { sheet: string; row: number; value: string; reason: string };
export type LeadImportSample = { sheet: string; row: number; customerName: string; phone: string; code: string; exists: boolean };
export type LeadImportJob = {
  id: string; fileName: string; source: string; createdAt: string;
  status: "ready" | "running" | "complete";
  sheets: LeadImportSheet[]; totalRows: number; skippedRows: number; invalidPhones: number;
  total: number; processed: number; created: number; existing: number; failed: number;
  expectedNew: number; expectedExisting: number;
  issues: LeadImportIssue[]; issueCount: number; samples: LeadImportSample[];
};
export type LeadImportHistory = {
  id: string; fileName: string; source: string; sheet: string; row: number; importedAt: string;
  values: Array<{ label: string; value: string }>;
};
export type LeadExcelColumnSource = { key: string; label: string; path: string };
export type LeadExcelBindings = Record<string, string>;
export type LeadExcelScope = { platform: "facebook" | "zalo" | "tiktok"; accountId: string };
export type LeadExcelFieldMapping = {
  columns: LeadExcelColumnSource[];
  targets: Array<{ key: string; label: string }>;
  bindings: LeadExcelBindings;
  confirmed: boolean;
};
