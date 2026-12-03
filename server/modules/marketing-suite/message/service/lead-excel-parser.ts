import { createHash } from "node:crypto";
import * as XLSX from "xlsx";
import { LEAD_IMPORT_TARGETS, type LeadImportColumn, type LeadImportIssue, type LeadImportMapping, type LeadImportSheet, type LeadImportTarget } from "../../../../../shared/marketing-suite/lead-excel-import";

const MAX_ROWS = 20_000;
const MAX_COLUMNS = 30;
export const importError = (message: string, statusCode = 400) => Object.assign(new Error(message), { statusCode });
export const normalizeImportLabel = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
export const importHash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
export const columnKey = (label: string) => `excel_${importHash(normalizeImportLabel(label)).slice(0, 16)}`;
const aliases: Partial<Record<LeadImportTarget, string[]>> = {
  name: ["ten benh nhan", "ten khach hang", "ho ten", "ho va ten", "customer name", "customername", "name"],
  phone: ["so dien thoai", "dien thoai", "sdt", "phone", "phone number", "mobile"],
  code: ["ma benh nhan", "ma khach hang", "ma kh", "customer code", "patient code"],
  email: ["email", "email address"], company: ["doanh nghiep", "cong ty", "company"],
  ignore: ["stt", "so thu tu"],
};
function suggest(label: string): LeadImportTarget {
  const normalized = normalizeImportLabel(label);
  return (Object.entries(aliases).find(([, names]) => names?.includes(normalized))?.[0] as LeadImportTarget) || "extra";
}
function text(cell?: XLSX.CellObject) {
  if (!cell) return "";
  // Keep displayed values: phone leading zeroes and dates formatted by Excel.
  return String(cell.w ?? cell.v ?? "").trim();
}
export function readLeadWorkbook(bytes: Buffer) {
  if (bytes.length > 10 * 1024 * 1024 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw importError("Chọn file Excel .xlsx tối đa 10 MB.");
  let workbook: XLSX.WorkBook;
  try { workbook = XLSX.read(bytes, { type: "buffer", sheetRows: MAX_ROWS + 32, cellHTML: false, cellFormula: false }); }
  catch { throw importError("Không đọc được file Excel. Hãy lưu lại dưới định dạng .xlsx."); }
  if (workbook.SheetNames.length > 100) throw importError("File vượt quá 100 sheet.");
  const columns = new Map<string, LeadImportColumn>();
  const sheets: LeadImportSheet[] = [];
  const rows: Array<{ sheet: string; row: number; cells: Record<string, string> }> = [];
  let inspectedRows = 0;
  for (const name of workbook.SheetNames) {
    const sheet = workbook.Sheets[name];
    if (!sheet?.["!ref"]) { sheets.push({ name, headerRow: 0, rows: 0, issue: "Sheet trống" }); continue; }
    const range = XLSX.utils.decode_range(sheet["!fullref"] || sheet["!ref"]);
    inspectedRows += range.e.r - range.s.r + 1;
    if (inspectedRows > MAX_ROWS + 32 * workbook.SheetNames.length || range.e.c > 255) throw importError("File vượt quá giới hạn 20.000 dòng dữ liệu hoặc 256 cột.");
    let header = -1;
    let headers: Array<{ key: string; col: number; label: string; target: LeadImportTarget }> = [];
    for (let r = range.s.r; r <= Math.min(range.e.r, range.s.r + 29); r++) {
      const found = [];
      for (let c = range.s.c; c <= range.e.c; c++) {
        const label = text(sheet[XLSX.utils.encode_cell({ r, c })]);
        if (label) found.push({ key: columnKey(label), col: c, label: label.slice(0, 100), target: suggest(label) });
      }
      if (found.some(h => h.target === "phone") || found.some(h => h.target === "name") && found.some(h => h.target === "code")) {
        header = r; headers = found; break;
      }
    }
    if (header < 0) { sheets.push({ name, headerRow: 0, rows: 0, issue: "Không nhận diện được dòng tiêu đề có cột tên hoặc số điện thoại" }); continue; }
    if (headers.length > MAX_COLUMNS || new Set(headers.map(h => h.key)).size !== headers.length) throw importError(`Sheet “${name}” có quá 30 cột hoặc tên cột trùng nhau.`);
    const summary: LeadImportSheet = { name, headerRow: header + 1, rows: 0 };
    for (const h of headers) if (!columns.has(h.key)) columns.set(h.key, { key: h.key, label: h.label, target: h.target, sample: "" });
    for (let r = header + 1; r <= range.e.r; r++) {
      const cells = Object.fromEntries(headers.map(h => [h.key, text(sheet[XLSX.utils.encode_cell({ r, c: h.col })])]));
      const first = Object.values(cells).find(Boolean) || "";
      if (!first || /^(tong|tong cong|total|grand total)$/.test(normalizeImportLabel(first))) continue;
      if (headers.every(h => !cells[h.key] || normalizeImportLabel(cells[h.key]) === normalizeImportLabel(h.label))) continue;
      if (Object.values(cells).some(v => v.length > 10_000)) throw importError(`Sheet “${name}”, dòng ${r + 1}: nội dung một ô vượt quá 10.000 ký tự.`);
      for (const h of headers) if (!columns.get(h.key)!.sample && cells[h.key]) columns.get(h.key)!.sample = cells[h.key].slice(0, 100);
      rows.push({ sheet: name, row: r + 1, cells }); summary.rows++;
      if (rows.length > MAX_ROWS) throw importError("File vượt quá 20.000 dòng dữ liệu.");
    }
    sheets.push(summary);
  }
  if (!rows.length) throw importError("Không tìm thấy dòng khách hàng. Cần cột Tên khách hàng và Số điện thoại hoặc SĐT.");
  if (columns.size > MAX_COLUMNS) throw importError("Các sheet có tổng cộng hơn 30 loại cột. Hãy thống nhất tên cột trước khi nhập.");
  return { columns: [...columns.values()], sheets, totalRows: rows.length, rows };
}

export function parseImportPhones(raw: string) {
  const valid = new Set<string>(); const invalid: string[] = [];
  // A slash/comma separates contacts; formatting spaces, dots and hyphens do not.
  const tokens = raw.split(/[\/;,|\r\n]+/).flatMap(part => {
    const spaced = part.trim().split(/\s+/);
    return spaced.length > 1 && spaced.every(v => /^(?:0\d{9}|\+?84\d{9})$/.test(v)) ? spaced : [part];
  }).map(v => v.trim()).filter(Boolean);
  for (const token of tokens) {
    let phone = token.replace(/[\s.()-]/g, "");
    if (/^\+?84[35789]\d{8}$/.test(phone)) phone = `0${phone.replace(/^\+?84/, "")}`;
    if (/^0[35789]\d{8}$/.test(phone)) valid.add(phone);
    else invalid.push(token);
  }
  return { valid: [...valid], invalid };
}

export type ParsedLeadImportRow = {
  sheet: string; row: number; customerName: string; phone: string; code: string; email: string; company: string;
  key: string; eventKey: string; answers: Record<string, string>; values: Array<{ label: string; value: string }>;
  phoneColumnKeys: string[];
};
export function prepareLeadImport(workbook: ReturnType<typeof readLeadWorkbook>, mapping: LeadImportMapping, source: string) {
  if (!source.trim() || source.trim().length > 100) throw importError("Nhập tên hệ thống nguồn, tối đa 100 ký tự.");
  const targets = new Set(LEAD_IMPORT_TARGETS.map(t => t.value));
  if (Object.keys(mapping).some(k => !workbook.columns.some(c => c.key === k)) || Object.values(mapping).some(t => !targets.has(t))) throw importError("Cấu hình ghép cột không hợp lệ.");
  const mapped = workbook.columns.map(c => ({ ...c, target: mapping[c.key] ?? c.target }));
  if (!mapped.some(c => c.target === "phone")) throw importError("Chọn ít nhất một cột Số điện thoại.");
  const fields = mapped.filter(c => c.target === "extra" || c.target === "code").map(c => ({ key: c.key, label: c.label, question: c.label, type: "text", required: false, options: [] as string[] }));
  const issues: LeadImportIssue[] = []; const candidates: ParsedLeadImportRow[] = [];
  let skippedRows = 0; let invalidPhones = 0;
  for (const row of workbook.rows) {
    const read = (target: LeadImportTarget) => mapped.filter(c => c.target === target).map(c => row.cells[c.key] || "").filter(Boolean).join(target === "phone" ? "/" : " ");
    const rawPhone = read("phone");
    const phones = parseImportPhones(rawPhone);
    invalidPhones += phones.invalid.length;
    for (const value of phones.invalid) issues.push({ sheet: row.sheet, row: row.row, value, reason: "Số điện thoại không hợp lệ; không nhập số này" });
    if (!phones.valid.length) {
      skippedRows++;
      if (!rawPhone) issues.push({ sheet: row.sheet, row: row.row, value: "", reason: "Không có số điện thoại; bỏ qua dòng" });
      continue;
    }
    const code = read("code"); const customerName = read("name");
    const answers = Object.fromEntries(fields.filter(f => row.cells[f.key]).map(f => [f.key, row.cells[f.key].slice(0, 3000)]));
    const values = mapped.filter(c => c.target !== "ignore" && c.target !== "phone" && row.cells[c.key]).map(c => ({ label: c.label, value: row.cells[c.key] }));
    for (const phone of phones.valid) {
      const key = importHash([source.trim().toLowerCase(), code ? ["code", code.trim().toUpperCase()] : ["name", normalizeImportLabel(customerName)], phone]);
      const phoneColumnKeys = mapped.filter(c => c.target === "phone" && parseImportPhones(row.cells[c.key] || "").valid.includes(phone)).map(c => c.key);
      candidates.push({ ...row, customerName: (customerName || `Khách ${phone}`).slice(0, 200), phone, code, key, phoneColumnKeys,
        email: read("email").slice(0, 254), company: read("company").slice(0, 200), answers,
        values: [...values, { label: "Số điện thoại", value: phone }],
        eventKey: importHash([key, values.slice().sort((a, b) => a.label.localeCompare(b.label))]),
      });
    }
    if (candidates.length > 40_000) throw importError("File tạo ra hơn 40.000 Lead. Hãy chia thành file nhỏ hơn.");
  }
  return { candidates, fields, issues, skippedRows, invalidPhones };
}
