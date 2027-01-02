import { words } from "../vietnamese-currency-words";

export type FeeLine = { name: string; kind: "fixed" | "percent" | "unit"; value: number; quantity: number };
export type FirmPolicy = { template: string; fixed: number; rate: number; days: number; revision: number; wordName?: string; fees?: FeeLine[]; flexible?: boolean };
export type TemplateSource = "company" | "draft" | "text" | "upload" | "history";
export type TemplateEntry = { id: string; name: string; createdAt: string; shared: boolean };
export const contractTags = {
  so: "Số hợp đồng", khach: "Khách hàng", dich_vu: "Dịch vụ", phi: "Phí",
  dien_thoai: "Điện thoại", dia_chi: "Địa chỉ", gia_tri: "Giá trị", so_ngay: "Số ngày",
  bang_phi: "Chi tiết phí", phi_chu: "Tổng phí bằng chữ",
  ...Object.fromEntries(Array.from({ length: 40 }, (_, i) => ["phi_" + (i + 1), "Khoản phí " + (i + 1)])),
};
export const extraLabel = /^[\p{L}\p{M}\d][\p{L}\p{M}\d ()._/-]{0,59}$/u;
export function extraNames(template: string) {
  return [...new Set(Array.from(template.matchAll(/\{\{them:([^{}]+)\}\}/g), match => match[1]))];
}
export type ContractFields = { number: string; customer: string; phone: string; address: string; service: string; basis: number;
  extra?: { label: string; value: string }[] };
export type LegalDraft = ContractFields & {
  version: number; document: string; total: number; policy: FirmPolicy; signedOn?: string; dueOn?: string;
};
export type ContractState = { policy?: FirmPolicy; contract?: LegalDraft; admin: boolean; canSign: boolean; canEdit: boolean; history?: TemplateEntry[] };
export type LeadContractSummary = { number: string; signed: boolean; branchId: string };

export function feeLines(policy: FirmPolicy): FeeLine[] {
  if (policy.fees?.length) return policy.fees;
  const lines: FeeLine[] = [];
  if (policy.fixed) lines.push({ name: "Phí cố định", kind: "fixed", value: policy.fixed, quantity: 1 });
  if (policy.rate) lines.push({ name: "Phí theo tỷ lệ", kind: "percent", value: policy.rate, quantity: 1 });
  return lines;
}
export function lineAmount(line: FeeLine, basis: number) {
  if (line.kind === "percent") return Number((BigInt(basis) * BigInt(Math.round(line.value * 100)) + 5000n) / 10000n);
  return line.value * (line.kind === "unit" ? line.quantity : 1);
}
export function contractFee(policy: FirmPolicy, basis: number) {
  return feeLines(policy).reduce((sum, line) => sum + lineAmount(line, basis), 0);
}

export function fillContract(policy: FirmPolicy, fields: ContractFields) {
  const total = contractFee(policy, fields.basis);
  const values = new Map([
    ["so", fields.number], ["khach", fields.customer], ["dien_thoai", fields.phone],
    ["dia_chi", fields.address], ["dich_vu", fields.service], ["gia_tri", fields.basis.toLocaleString("vi-VN")],
    ["phi", total.toLocaleString("vi-VN")], ["phi_chu", words(total, "VND")], ["so_ngay", String(policy.days)],
    ["bang_phi", feeLines(policy).map(line => {
      const detail = line.kind === "percent" ? " (" + line.value + "%)" : line.kind === "unit" ? " (" + line.quantity + " × " + line.value.toLocaleString("vi-VN") + ")" : "";
      return line.name + detail + ": " + lineAmount(line, fields.basis).toLocaleString("vi-VN") + " đồng";
    }).join("; ")],
  ]);
  feeLines(policy).forEach((line, index) => values.set("phi_" + (index + 1), lineAmount(line, fields.basis).toLocaleString("vi-VN")));
  for (const field of fields.extra ?? []) values.set("them:" + field.label, field.value);
  const document = policy.template.replace(/\{\{([^{}]*)\}\}/g, (_, key) => {
    if (!values.has(key) || !values.get(key)) throw new Error("Thiếu dữ liệu hoặc sai tên trường " + key);
    return values.get(key)!;
  });
  return { document, total };
}
