import { Router, type Request, type Response, type NextFunction } from "express";
import multer from "multer";
import * as XLSX from "xlsx";
import { requirePermission, type AuthenticatedRequest } from "../../../../middleware/auth";
import type { LeadExcelScope, LeadImportMapping } from "../../../../../shared/marketing-suite/lead-excel-import";
import { importError, normalizeImportLabel, readLeadWorkbook } from "../service/lead-excel-parser";
import { readExcelFieldMapping, confirmExcelFieldMapping, excelTargetFields } from "../service/lead-excel-field-mapping";
import { createLeadImport, getLeadImport, leadImportIssues, listLeadImports, processLeadImportBatch, readLeadExcelHistory } from "../service/lead-excel-import.service";

export const leadExcelImportRouter = Router();
const manage = requirePermission("omni-inbox:manage");
const read = requirePermission(["omni-inbox:read", "omni-inbox:manage"]);
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 3, fieldSize: 20_000 } }).single("file");
const run = (fn: (req: AuthenticatedRequest, res: Response) => Promise<unknown>) => (req: Request, res: Response, next: NextFunction) => { void fn(req as AuthenticatedRequest, res).catch(next); };
function file(req: Request, res: Response, next: NextFunction) {
  upload(req, res, error => {
    if (error) return res.status(error.code === "LIMIT_FILE_SIZE" ? 413 : 400).json({ message: "Chọn một file Excel .xlsx tối đa 10 MB." });
    if (!req.file?.originalname.toLowerCase().endsWith(".xlsx")) return res.status(400).json({ message: "Chọn file Excel .xlsx." });
    next();
  });
}
function fieldScope(req: Request): LeadExcelScope | undefined {
  const { platform, accountId } = req.query;
  if (platform === undefined && accountId === undefined) return undefined;
  if ((platform !== "facebook" && platform !== "zalo" && platform !== "tiktok") || typeof accountId !== "string" || !accountId.trim() || accountId.length > 200) {
    throw importError("Phạm vi bộ trường Lead không hợp lệ.");
  }
  return { platform, accountId: accountId.trim() };
}
leadExcelImportRouter.post("/lead-imports/inspect", manage, file, run(async (req, res) => {
  const { rows: _rows, ...inspection } = readLeadWorkbook(req.file!.buffer);
  const fields = await excelTargetFields(req.user!.companyCode, fieldScope(req));
  const suggestions: Record<string, string> = {};
  for (const column of inspection.columns) {
    const matches = fields.filter(field => normalizeImportLabel(field.label) === normalizeImportLabel(column.label));
    if (matches.length === 1) suggestions[column.key] = matches[0].key;
  }
  return res.json({ data: { ...inspection, suggestions, targets: fields.map(({ key, label }) => ({ key, label })) } });
}));
leadExcelImportRouter.post("/lead-imports", manage, file, run(async (req, res) => {
  let mapping: LeadImportMapping;
  try { mapping = JSON.parse(req.body.mapping || "{}"); } catch { throw importError("Cấu hình ghép cột không hợp lệ."); }
  if (!mapping || typeof mapping !== "object" || Array.isArray(mapping)) throw importError("Cấu hình ghép cột không hợp lệ.");
  const source = typeof req.body.source === "string" ? req.body.source : "Excel";
  const originalName = req.file!.originalname;
  const decodedName = Buffer.from(originalName, "latin1").toString("utf8");
  const fileName = decodedName.includes("\uFFFD") ? originalName : decodedName;
  let bindings: unknown;
  if (req.body.bindings) {
    try { bindings = JSON.parse(req.body.bindings); } catch { throw importError("Trường Lead đã chọn không hợp lệ."); }
  }
  return res.json({ data: await createLeadImport(req.user!.companyCode, req.user!.id, fileName, req.file!.buffer, mapping, source, bindings, fieldScope(req)) });
}));
leadExcelImportRouter.get("/lead-imports", manage, run(async (req, res) => res.json({ data: await listLeadImports(req.user!.companyCode) })));
leadExcelImportRouter.get("/lead-imports/:id", manage, run(async (req, res) => res.json({ data: await getLeadImport(req.user!.companyCode, String(req.params.id)) })));
leadExcelImportRouter.get("/lead-imports/:id/field-mapping", manage, run(async (req, res) =>
  res.json({ data: await readExcelFieldMapping(req.user!.companyCode, String(req.params.id)) })));
leadExcelImportRouter.put("/lead-imports/:id/field-mapping", manage, run(async (req, res) => {
  await confirmExcelFieldMapping(req.user!.companyCode, String(req.params.id), req.body?.bindings);
  return res.json({ data: true });
}));
leadExcelImportRouter.post("/lead-imports/:id/process", manage, run(async (req, res) => res.json({ data: await processLeadImportBatch(req.user!.companyCode, String(req.params.id)) })));
leadExcelImportRouter.get("/lead-imports/:id/issues", manage, run(async (req, res) => {
  const issues = await leadImportIssues(req.user!.companyCode, String(req.params.id));
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([["Sheet", "Dòng", "Giá trị", "Lý do"], ...issues.map(i => [i.sheet, i.row, i.value, i.reason])]), "Cần kiểm tra");
  res.type("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet").attachment("lead-import-issues.xlsx");
  return res.send(XLSX.write(book, { type: "buffer", bookType: "xlsx" }));
}));
leadExcelImportRouter.get("/leads/:id/excel-history", read, run(async (req, res) => res.json({ data: await readLeadExcelHistory(req.user!.companyCode, String(req.params.id), typeof req.query.before === "string" ? req.query.before : undefined) })));
