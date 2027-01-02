import { Router, type RequestHandler } from "express";
import Joi from "joi";
import multer from "multer";
import { model, Schema } from "mongoose";
import { getEffectivePermissions, hasAnyPermission, requirePermission, type AuthenticatedRequest } from "../../../../middleware/auth";
import { requireModule } from "../../../../middleware/require-module";
import { requireFinanceBranch, resolveFinanceScopeFromRequest } from "../../../finance/contracts";
import { openReceivableInTransaction } from "../../../finance/services/receivable-ledger.service";
import { DAY, financeToday, invalid, moneyInput } from "../../../finance/services/financial-calculations";
import { assertCashPeriodOpen, financeTransaction } from "../../../finance/services/finance-posting.service";
import { CRMTicketModel } from "../model/crm-ticket.model";
import { contractTags, fillContract, type FirmPolicy, type ContractFields, type TemplateSource } from "../../../../../shared/marketing-suite/legal-contract";
import { templateLimit, wordTemplate } from "../service/legal-contract-word";
import { archiveTemplate, listTemplates, loadTemplate, rememberFees } from "../service/legal-contract-library";
import { feeLines, extraLabel, extraNames, type FeeLine } from "../../../../../shared/marketing-suite/legal-contract";

const policyFields = { template: String, fixed: Number, rate: Number, days: Number, revision: Number, wordName: String,
  flexible: Boolean, fees: { type: [new Schema({ name: String, kind: String, value: Number, quantity: Number }, { _id: false })], default: undefined } };
const word = { type: Buffer, select: false };
const Policy = model("LeadFirmPolicy", new Schema({
  companyCode: { type: String, unique: true }, ...policyFields, updatedBy: String, word,
}, { timestamps: true }));
const schema = new Schema({
  companyCode: String, branchId: String, leadId: String, number: String, customer: String, phone: String,
  address: String, service: String, basis: Number, document: String, total: Number, policy: policyFields,
  extra: { type: [new Schema({ label: String, value: String }, { _id: false })], default: undefined },
  version: Number, updatedBy: String, signedBy: String, signedOn: String, dueOn: String, debtId: String, word,
}, { timestamps: true });
schema.index({ companyCode: 1, branchId: 1, leadId: 1 }, { unique: true });
schema.index({ companyCode: 1, branchId: 1, number: 1 }, { unique: true });
const Contract = model("LeadLegalContract", schema);

export async function attachLeadContracts(user: NonNullable<AuthenticatedRequest["user"]>, branchId: string, rows: Record<string, unknown>[]) {
  if (!rows.length || !user.companyCode) return;
  const scope = requireFinanceBranch(await resolveFinanceScopeFromRequest(user, { companyCode: user.companyCode, branchId }));
  const contracts = await Contract.find({ ...scope, leadId: { $in: rows.map(row => String(row._id || row.id)) } })
    .select("leadId number signedOn -_id").lean();
  const byLead = new Map(contracts.map(item => [item.leadId, item]));
  for (const row of rows) {
    const item = byLead.get(String(row._id || row.id));
    if (item) row.legalContract = { number: item.number, signed: Boolean(item.signedOn), branchId: scope.branchId };
  }
}
const version = Joi.number().integer().min(0).required();
const money = Joi.number().integer().min(0).max(1e14).required();
const template = Joi.string().max(60000);
const source = Joi.string().valid("company", "text", "upload", "history");
const historyId = Joi.when("source", { is: Joi.valid("history").required(), then: Joi.string().hex().length(24).required(), otherwise: Joi.forbidden() });
const fees = Joi.array().min(1).max(40).items(Joi.object({
  name: Joi.string().trim().max(100).pattern(/^[^{}\r\n]+$/).required(),
  kind: Joi.string().valid("fixed", "percent", "unit").required(),
  quantity: Joi.number().integer().min(1).max(1000000).required(),
  value: Joi.when("kind", { is: "percent", then: Joi.number().positive().max(100).precision(2).required(), otherwise: money.min(1) }),
}));
const settings = Joi.object({
  template: template.required(), source, fixed: money, historyId, fees, flexible: Joi.boolean(),
  rate: Joi.number().min(0).max(100).precision(2).required(), days: Joi.number().integer().min(0).max(3650).required(),
  revision: version,
});
const draft = Joi.object({
  template, source: source.valid("draft"), fees, historyId,
  extra: Joi.array().max(30).unique("label").items(Joi.object({
    label: Joi.string().trim().pattern(extraLabel).required(), value: Joi.string().trim().max(500).required(),
  })),
  number: Joi.string().trim().max(80).required(), customer: Joi.string().trim().max(200).required(),
  phone: Joi.string().trim().allow("").max(40).required(), address: Joi.string().trim().allow("").max(500).required(),
  service: Joi.string().trim().max(4000).required(), basis: money, version, revision: version,
});
function parse<T>(rule: Joi.Schema, body: unknown): T {
  const result = rule.required().validate(body, { convert: false });
  if (result.error) throw invalid("Kiểm tra trường " + result.error.details[0].path.join(".") + " và bỏ khoảng trắng ở hai đầu.");
  return result.value;
}
const conflict = () => invalid("Số hợp đồng đã tồn tại hoặc dữ liệu đã thay đổi. Hãy tải lại.", 409);
const publicFields = "-_id -__v -companyCode -branchId -leadId -updatedBy -signedBy -debtId";
export const legalContractRouter = Router();
const path = "/leads/:id/legal-contract";
const receive = multer({ storage: multer.memoryStorage(), limits: {
  files: 1, fields: 1, fileSize: templateLimit, fieldSize: 300000,
} }).single("file");
const upload: RequestHandler = (req,res,next) => receive(req,res,error => {
  if (error) return res.status(400).json({ message: "Chọn một tệp mẫu tối đa 5 MB." });
  if (req.file && !(req.path.endsWith("/templates") ? /\.(docx|txt)$/i : /\.docx$/i).test(req.file.originalname))
    return res.status(400).json({ message: "Chọn tệp .docx hoặc .txt." });
  if (req.is("multipart/form-data") && req.body.payload) {
    try { req.body = JSON.parse(req.body.payload); }
    catch { return res.status(400).json({ message: "Dữ liệu mẫu không hợp lệ." }); }
  }
  next();
});
function validateTemplate(value: string) {
  const tags = [...value.matchAll(/\{\{([^{}]+)\}\}/g)];
  if (tags.length > 200) throw invalid("Mẫu chỉ hỗ trợ tối đa 200 vị trí điền thông tin.");
  if (extraNames(value).length > 30) throw invalid("Mẫu chỉ hỗ trợ tối đa 30 thông tin bổ sung.");
  if (tags.some(m => !Object.hasOwn(contractTags, m[1]) && !(m[1].startsWith("them:") && extraLabel.test(m[1].slice(5)))) || /[{}]/.test(value.replace(/\{\{[^{}]+\}\}/g, "")))
    throw invalid("Tên trường trong mẫu không hợp lệ. Hãy dùng các nút chèn trường.");
  const missing = ["so","khach","dich_vu","phi"].filter(k => !tags.some(m => m[1] === k));
  if (missing.length) throw invalid("Mẫu còn thiếu " + missing.map(k => "{{" + k + "}}").join(", "));
}
type TemplateInput = { template?: string; source?: TemplateSource; historyId?: string; fees?: FeeLine[] };
function handle(action: "read" | "policy" | "save" | "sign" | "inspect" | "download" | "archive" | "history"): RequestHandler {
  return async (req: AuthenticatedRequest, res, next) => {
    try {
      const user = req.user!;
      const scope = requireFinanceBranch(await resolveFinanceScopeFromRequest(user, req.query));
      const { companyCode } = scope;
      const leadId = String(req.params.id);
      if (!/^[a-f\d]{24}$/i.test(leadId) || !await CRMTicketModel.exists({ companyCode, _id: leadId }))
        throw invalid("Không tìm thấy Lead.", 404);
      const key = { ...scope, leadId: leadId.toLowerCase() };
      const permissions = await getEffectivePermissions(user.id, user.role, companyCode);
      const canEdit = hasAnyPermission(permissions, ["omni-inbox:manage"]);
      const admin = canEdit && user.role === "admin";
      const canSign = canEdit && hasAnyPermission(permissions, ["finance-wallet:manage"]);
      if (action === "archive") {
        if (!req.file) throw invalid("Hãy chọn tệp mẫu.");
        const shared = req.query.shared === "true";
        if (shared && !admin) throw invalid("Chỉ quản trị viên được tải mẫu chung.", 403);
        return res.json(await archiveTemplate(key, user.id, shared, req.file));
      }
      if (action === "history") {
        const item = await loadTemplate(key, req.params.templateId);
        if (req.query.download === "true") {
          res.set("Cache-Control", "private, no-store");
          return res.attachment(item.name!).send(item.word || Buffer.from(item.template!));
        }
        return res.json({ template: item.mappedTemplate ?? item.template, wordName: item.word ? item.name : undefined, fees: item.fees });
      }
      if (action === "inspect") {
        if (!req.file) throw invalid("Hãy chọn một mẫu Word.");
        return res.json({ template: wordTemplate(req.file.buffer).template });
      }
      if (action === "download") {
        const company = req.query.source === "company";
        const item = company
          ? await Policy.findOne({ companyCode }).select("+word")
          : await Contract.findOne(key).select("+word");
        if (!item?.word) throw invalid("Không tìm thấy mẫu Word.", 404);
        const record = "policy" in item ? item : undefined;
        if (String(record ? record.version : item.get("revision")) !== req.query.version) throw conflict();
        let buffer: Buffer = item.word;
        if (record && req.query.source === "filled") {
          const fields = record.toObject() as ContractFields;
          buffer = wordTemplate(buffer, undefined, field =>
            fillContract({ ...record.policy, template: field } as FirmPolicy, fields).document).buffer;
        }
        res.set("Cache-Control", "private, no-store");
        return res.attachment("hop-dong.docx").send(buffer);
      }
      let archivedId: string | undefined;
      async function prepare(value: string, origin: TemplateSource = "company", draftVersion?: number) {
        validateTemplate(value);
        if (origin === "text") return { word: null, wordName: undefined };
        let bytes: Buffer | undefined;
        let wordName: string | undefined;
        if (origin === "history") {
          const previous = await loadTemplate(key, req.body.historyId, action === "policy");
          bytes = previous.word ?? undefined;
          wordName = bytes ? previous.name ?? undefined : undefined;
        } else if (origin === "upload") {
          if (!req.file) throw invalid("Hãy chọn lại tệp Word.");
          bytes = req.file.buffer;
          wordName = Buffer.from(req.file.originalname, "latin1").toString("utf8").slice(-180);
        } else if (origin === "draft") {
          const prior = await Contract.findOne({ ...key, version: draftVersion }).select("policy.wordName +word");
          if (!prior) throw conflict();
          bytes = prior.word ?? undefined;
          wordName = prior.policy?.wordName ?? undefined;
        } else {
          const current = await Policy.findOne({ companyCode }).select("revision wordName +word");
          if ((current?.revision ?? 0) !== req.body.revision) throw conflict();
          bytes = current?.word ?? undefined;
          wordName = current?.wordName ?? undefined;
        }
        const word = bytes ? wordTemplate(bytes, value).buffer : null;
        if (origin === "upload" && req.file) archivedId = (await archiveTemplate(key, user.id, action === "policy", req.file)).entry.id;
        return { word, wordName };
      }
      if (action === "policy") {
        if (!admin) throw invalid("Chỉ quản trị viên công ty được đặt biểu phí.", 403);
        const { revision, source, historyId, ...values } = parse<FirmPolicy & TemplateInput>(settings, req.body);
        if (!values.fees && !values.fixed && !values.rate) throw invalid("Cần đặt ít nhất một khoản phí.");
        const file = await prepare(values.template, source);
        const unset = { ...(!file.wordName && { wordName: 1 }), ...(!values.fees && { fees: 1 }), ...(values.flexible === undefined && { flexible: 1 }) };
        const result = await Policy.updateOne({ companyCode, revision },
          { $set: { ...values, ...file, updatedBy: user.id }, $unset: unset,
            $inc: { revision: 1 } }, { upsert: revision === 0 });
        if (!result.matchedCount && !result.upsertedCount) throw conflict();
        const entry = historyId ?? archivedId;
        if (entry) await rememberFees(key, entry, true, feeLines({ ...values, revision }), values.template);
      }
      const policy = await Policy.findOne({ companyCode }).select("template fixed rate days revision wordName fees flexible -_id").lean();
      if (action === "save") {
        const { version, revision, source, template, fees, historyId, ...fields } = parse<ContractFields & TemplateInput & { version: number; revision: number }>(draft, req.body);
        // An admin can price an individual draft from the library without publishing a firm policy.
        if (!policy && (!admin || revision !== 0 || !fees || !template || (source !== "history" && source !== "draft"))) throw conflict();
        if (policy && policy.revision !== revision) throw conflict();
        if (fees && !admin && !policy?.flexible) throw invalid("Công ty chưa cho phép điều chỉnh phí.", 403);
        const content = template ?? policy!.template!;
        const names = extraNames(content);
        if ((fields.extra?.length ?? 0) !== names.length || fields.extra?.some(item => !names.includes(item.label)))
          throw invalid("Kiểm tra lại các thông tin bổ sung trong mẫu hợp đồng.");
        const file = await prepare(content, source, version);
        const snapshot = { ...(policy ?? { revision: 0, days: 0, fixed: 0, rate: 0 }), ...(fees && { fees }), template: content, wordName: file.wordName } as FirmPolicy;
        if (feeLines(snapshot).some(line => line.kind === "percent") && !fields.basis) throw invalid("Nhập giá trị tính phí.");
        let filled;
        try { filled = fillContract(snapshot, fields); }
        catch (error) { throw invalid((error as Error).message); }
        if (!moneyInput(filled.total)) throw invalid("Phí hợp đồng phải lớn hơn 0 đồng.");
        const result = await Contract.updateOne({ ...key, version, signedOn: { $exists: false } },
          { $set: { ...fields, ...filled, policy: snapshot, word: file.word, updatedBy: user.id }, $inc: { version: 1 } }, { upsert: version === 0 });
        if (!result.matchedCount && !result.upsertedCount) throw conflict();
        const entry = historyId ?? archivedId;
        if (entry) await rememberFees(key, entry, false, feeLines(snapshot), content);
      }
      if (action === "sign") {
        const input = parse<{ version: number }>(Joi.object({ version }), req.body);
        await financeTransaction(scope, async session => {
          const record = await Contract.findOne(key).session(session);
          if (!record || record.version !== input.version) throw conflict();
          if (record.signedOn) return;
          const signedOn = financeToday();
          await assertCashPeriodOpen(scope, signedOn, session);
          const dueOn = new Date(Date.parse(signedOn) + record.policy!.days! * DAY).toISOString().slice(0, 10);
          const lead = await CRMTicketModel.findOne({ companyCode, _id: key.leadId })
            .select("customerId").session(session).lean();
          if (!lead) throw invalid("Không tìm thấy Lead.", 404);
          const sourceId = String(record._id);
          const debt = await openReceivableInTransaction(session, scope, {
            receivableCode: "HDPL-" + sourceId.toUpperCase(),
            sourceType: "legal_contract", sourceId, sourceCode: record.number!,
            sourceEventId: "legal_contract:" + sourceId,
            customerId: lead.customerId || "lead:" + key.leadId, customerName: record.customer!,
            originalAmount: record.total!, occurredAt: new Date(),
            dueDate: new Date(dueOn + "T00:00:00+07:00"),
          }, user);
          record.set({ signedOn, dueOn, debtId: String(debt._id), signedBy: user.id });
          await record.save({ session });
        });
      }
      const contract = await Contract.findOne(key).select(publicFields).lean();
      res.json({ data: { policy, contract, admin, canEdit, canSign, history: canEdit ? await listTemplates(key) : [] } });
    } catch (error: any) {
      const issue = error.code === 11000 ? conflict() : error;
      if (issue.status >= 400 && (issue.status < 500 || issue.status === 503)) return res.status(issue.status).json({ message: issue.message });
      next(issue);
    }
  };
}
const manage = requirePermission("omni-inbox:manage");
legalContractRouter.post(path + "/templates", manage, upload, handle("archive"));
legalContractRouter.get(path + "/templates/:templateId", manage, handle("history"));
legalContractRouter.get(path, requirePermission(["omni-inbox:read", "omni-inbox:manage"]), handle("read"));
legalContractRouter.get(path + "/word", requirePermission(["omni-inbox:read", "omni-inbox:manage"]), handle("download"));
legalContractRouter.post(path + "/inspect", manage, upload, handle("inspect"));
legalContractRouter.put(path + "/policy", manage, upload, handle("policy"));
legalContractRouter.put(path, manage, upload, handle("save"));
legalContractRouter.post(path + "/sign", manage, requireModule("finance"), requirePermission("finance-wallet:manage"), handle("sign"));
