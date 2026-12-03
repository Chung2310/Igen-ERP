import * as XLSX from "xlsx";
import { describe, expect, it } from "vitest";
import { parseImportPhones, prepareLeadImport, readLeadWorkbook } from "./lead-excel-parser";
import { buildZbsRows } from "../zbs/core";

export function workbook(sheets: Record<string, unknown[][]>) {
  const book = XLSX.utils.book_new();
  for (const [name, rows] of Object.entries(sheets)) XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), name);
  return XLSX.write(book, { type: "buffer", bookType: "xlsx" }) as Buffer;
}
const headers = ["STT", "Tên bệnh nhân", "Mã bệnh nhân", "Số điện thoại", "Ngày sinh", "Ngày giờ khám", "Thanh toán", "Chẩn đoán"];
describe("Lead Excel parsing", () => {
  it("reads every sheet, detects offset headers and skips totals, blank rows and repeated headers", () => {
    const parsed = readLeadWorkbook(workbook({
      "Tháng 10": [["Báo cáo"], ["Từ ngày..."], headers, ["Tổng"], [1, "An", "KH1", "0912345678", "1978", "02/10/2026 14:00", "X", "Ghi chú"], headers],
      "Tháng 9": [headers, [], [1, "Bình", "KH2", "0987654321", "03/12/1963"]],
      "Trống": [], "Ghi chú": [["Thông tin báo cáo"]],
    }));
    expect(parsed.totalRows).toBe(2);
    expect(parsed.sheets.map(s => s.name)).toEqual(["Tháng 10", "Tháng 9", "Trống", "Ghi chú"]);
    expect(parsed.sheets[0].headerRow).toBe(3);
    const result = prepareLeadImport(parsed, {}, "Phòng khám");
    expect(result.candidates).toHaveLength(2);
    expect(result.candidates[0].row).toBe(5);
    expect(result.candidates[0].values).toContainEqual({ label: "Ngày sinh", value: "1978" });
    expect(result.candidates[0].values).toContainEqual({ label: "Thanh toán", value: "X" });
    expect(result.candidates[0]).not.toHaveProperty("status");
    expect(result.candidates[0]).not.toHaveProperty("value");
  });
  it("splits valid contacts, deduplicates a repeated phone in one cell, and never repairs invalid numbers", () => {
    expect(parseImportPhones("0978533542/0987012103")).toEqual({ valid: ["0978533542", "0987012103"], invalid: [] });
    expect(parseImportPhones("0912 345 678; +84 912 345 678, 378865706 | 03271749786\n039542473 / 0 / 09abc12345678")).toEqual({
      valid: ["0912345678"], invalid: ["378865706", "03271749786", "039542473", "0", "09abc12345678"],
    });
    expect(parseImportPhones("0912345678 0987654321").valid).toHaveLength(2);
  });
  it("drops missing/invalid contacts, keeps the valid half, and preserves different patient codes sharing a phone", () => {
    const parsed = readLeadWorkbook(workbook({ A: [headers,
      [1, "An", "KH1", "0912345678/0987654321"], [2, "Bình", "KH2", "0912345678"],
      [3, "Chi", "KH3", ""], [4, "Dũng", "KH4", "378865706"], [5, "Em", "KH5", "0 / 0978533542"],
    ] }));
    const result = prepareLeadImport(parsed, {}, "Excel");
    expect(result.candidates.map(r => r.phone)).toEqual(["0912345678", "0987654321", "0912345678", "0978533542"]);
    expect(result.skippedRows).toBe(2);
    expect(result.invalidPhones).toBe(2);
    expect(result.candidates[0].key).not.toBe(result.candidates[1].key);
    expect(result.candidates[0].key).not.toBe(result.candidates[2].key);
    const again = prepareLeadImport(parsed, {}, "Excel");
    expect(again.candidates.map(r => r.key)).toEqual(result.candidates.map(r => r.key));
    expect(prepareLeadImport(parsed, {}, "Nguồn khác").candidates[0].key).not.toBe(result.candidates[0].key);
  });
  it("supports remapping and skipping fields, and requires a phone mapping", () => {
    const parsed = readLeadWorkbook(workbook({ A: [headers, [1, "An", "KH1", "0912345678", "1978", "", "", "Không nhập"]] }));
    const diagnosis = parsed.columns.find(c => c.label === "Chẩn đoán")!;
    expect(prepareLeadImport(parsed, { [diagnosis.key]: "ignore" }, "Excel").candidates[0].values.some(v => v.label === diagnosis.label)).toBe(false);
    const phone = parsed.columns.find(c => c.target === "phone")!;
    expect(() => prepareLeadImport(parsed, { [phone.key]: "ignore" }, "Excel")).toThrow("Số điện thoại");
    expect(() => prepareLeadImport(parsed, { unexpected: "extra" }, "Excel")).toThrow("ghép cột");
  });
  it("rejects broken workbooks and ambiguous duplicate headers", () => {
    expect(() => readLeadWorkbook(Buffer.from("not excel"))).toThrow(".xlsx");
    expect(() => readLeadWorkbook(workbook({ A: [["Tên khách hàng", "SĐT", "SĐT"], ["An", "0912345678", "0987654321"]] }))).toThrow("trùng nhau");
  });
  it("makes imported contacts usable by phone for Zalo templates without inventing a UID", () => {
    const parsed = readLeadWorkbook(workbook({ A: [headers, [1, "An", "KH1", "0912345678/0987654321"], [2, "Bình", "KH2", "0912345678"]] }));
    const leads = prepareLeadImport(parsed, {}, "Excel").candidates.map((r, i) => ({ ...r, id: String(i) }));
    const template = { templateId: "1", name: "Chăm sóc khách hàng", status: "ENABLE", params: [{ name: "ten", required: true, type: "STRING", minLength: 1, maxLength: 100, acceptNull: false }],
      buttons: [], previewUrl: "", uidSupported: true, phoneSupported: true, priceUid: 0, pricePhone: 0, mapping: {} };
    const mapping = { ten: { source: "lead" as const, key: "customerName" } };
    const phoneRows = buildZbsRows(template, "phone", mapping, leads, "OA");
    expect(phoneRows.map(r => r.status)).toEqual(["pending", "pending", "blocked"]);
    expect(phoneRows[0]).toMatchObject({ recipient: "84912345678", data: { ten: "An" } });
    expect(phoneRows[2].reason).toContain("Trùng người nhận");
    expect(buildZbsRows(template, "uid", mapping, leads, "OA").every(r => r.status === "blocked")).toBe(true);
  });
});
