import express, { type ErrorRequestHandler, type RequestHandler } from "express";
import type { Server } from "node:http";
import * as XLSX from "xlsx";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { leadExcelImportRouter } from "./lead-excel-import.router";
import * as service from "../service/lead-excel-import.service";
const auth = vi.hoisted(() => ({ allowed: true, permissions: [] as unknown[] }));
vi.mock("../../../../middleware/auth", () => ({ requirePermission: (permission: unknown) => ((req, res, next) => {
  auth.permissions.push(permission);
  if (!auth.allowed) return res.status(403).json({ message: "Forbidden" });
  Object.assign(req, { user: { companyCode: "CALLER", id: "staff" } }); next();
}) as RequestHandler }));
vi.mock("../service/lead-excel-import.service", () => ({
  createLeadImport: vi.fn(), getLeadImport: vi.fn(), listLeadImports: vi.fn(), processLeadImportBatch: vi.fn(), leadImportIssues: vi.fn(), readLeadExcelHistory: vi.fn(),
}));
vi.mock("../service/lead-excel-field-mapping", () => ({ excelTargetFields: vi.fn(async () => [{ key: "gioi_tinh", label: "Giới tính" }]) }));
let server: Server; let url: string;
beforeAll(async () => {
  const app = express(); app.use(express.json()); app.use(leadExcelImportRouter);
  app.use(((error, _req, res, _next) => { void _next; res.status(error.statusCode || 500).json({ message: error.message }); }) as ErrorRequestHandler);
  await new Promise<void>(resolve => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address(); if (!address || typeof address === "string") throw new Error("No server");
  url = `http://127.0.0.1:${address.port}`;
});
afterAll(async () => { await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())); });
beforeEach(() => { vi.clearAllMocks(); auth.allowed = true; auth.permissions = []; });
function upload(mapping = "{}", filename = "customers.xlsx") {
  const book = XLSX.utils.book_new();
  for (const sheet of ["Tháng 9", "Tháng 10"]) XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([["Tên khách hàng", "SĐT", "GIOI TINH"], ["An", "0912345678", "Nữ"]]), sheet);
  const form = new FormData(); form.append("file", new Blob([XLSX.write(book, { type: "array", bookType: "xlsx" })]), filename);
  form.append("source", "Phòng khám"); form.append("mapping", mapping); return form;
}
it("inspects all sheets without creating anything and uses caller scope when previewing", async () => {
  const inspection = await fetch(`${url}/lead-imports/inspect`, { method: "POST", body: upload() });
  expect(inspection.status).toBe(200); const data = (await inspection.json()).data; expect(data.sheets).toHaveLength(2); expect(Object.values(data.suggestions)).toEqual(["gioi_tinh"]); expect(data.targets).toEqual([{ key: "gioi_tinh", label: "Giới tính" }]);
  expect(service.createLeadImport).not.toHaveBeenCalled();
  vi.mocked(service.createLeadImport).mockResolvedValue({ id: "preview" } as never);
  const preview = await fetch(`${url}/lead-imports?companyCode=OTHER&platform=zalo&accountId=oa-1`, { method: "POST", body: upload() });
  expect(preview.status).toBe(200);
  expect(service.createLeadImport).toHaveBeenCalledWith("CALLER", "staff", "customers.xlsx", expect.any(Buffer), {}, "Phòng khám", undefined, { platform: "zalo", accountId: "oa-1" });
  expect(service.processLeadImportBatch).not.toHaveBeenCalled();
});
it("requires manage permission for inspection, preview, processing, reports and history of import jobs", async () => {
  auth.allowed = false;
  for (const [path, method] of [["/lead-imports/inspect", "POST"], ["/lead-imports", "POST"], ["/lead-imports/job/process", "POST"], ["/lead-imports", "GET"], ["/lead-imports/job", "GET"], ["/lead-imports/job/issues", "GET"]]) {
    expect((await fetch(`${url}${path}`, { method })).status).toBe(403);
  }
  expect(auth.permissions.every(p => p === "omni-inbox:manage")).toBe(true);
  expect(service.processLeadImportBatch).not.toHaveBeenCalled();
});
it("rejects invalid mapping and wrong file types", async () => {
  for (const mapping of ["not json", "[]", "null"]) expect((await fetch(`${url}/lead-imports`, { method: "POST", body: upload(mapping) })).status).toBe(400);
  expect((await fetch(`${url}/lead-imports/inspect`, { method: "POST", body: upload("{}", "customers.csv") })).status).toBe(400);
  expect(service.createLeadImport).not.toHaveBeenCalled();
});
it("preserves Vietnamese filenames from multipart uploads", async () => {
  vi.mocked(service.createLeadImport).mockResolvedValue({ id: "preview" } as never);
  const response = await fetch(`${url}/lead-imports`, { method: "POST", body: upload("{}", "KHÁCH_HÀNG.xlsx") });
  expect(response.status).toBe(200);
  expect(service.createLeadImport).toHaveBeenCalledWith("CALLER", "staff", "KHÁCH_HÀNG.xlsx", expect.any(Buffer), {}, "Phòng khám", undefined, undefined);
});
it("scopes processing and downloads to caller and writes issue text as spreadsheet strings", async () => {
  vi.mocked(service.processLeadImportBatch).mockResolvedValue({ id: "job" } as never);
  expect((await fetch(`${url}/lead-imports/job/process`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ companyCode: "OTHER" }) })).status).toBe(200);
  expect(service.processLeadImportBatch).toHaveBeenCalledWith("CALLER", "job");
  vi.mocked(service.leadImportIssues).mockResolvedValue([{ sheet: "Tháng 10", row: 5, value: "=1+1", reason: "Sai số" }]);
  const report = await fetch(`${url}/lead-imports/job/issues`);
  expect(report.status).toBe(200);
  const book = XLSX.read(await report.arrayBuffer(), { type: "array" });
  expect(book.Sheets[book.SheetNames[0]].C2).toMatchObject({ t: "s", v: "=1+1" });
  expect(service.leadImportIssues).toHaveBeenCalledWith("CALLER", "job");
});
