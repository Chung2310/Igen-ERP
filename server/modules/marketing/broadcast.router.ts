import { Router } from "express";
import Joi from "joi";
import { BSON } from "mongodb";
import { requirePermission } from "../../middleware/auth";
import { requireModule } from "../../middleware/require-module";
import { CustomerModel } from "../customer-management/models/customer.model";
import { Student } from "../student-management/models/student.model";
import { Notification } from "../student-management/models/notification.model";
import { WorkerNotificationModel } from "../worker-management/models/worker-notification.model";
import { WorkerModel } from "../worker-management/models/worker.model";
import { WorkerProjectModel } from "../worker-management/models/worker-project.model";
import { getAllowedOwnerIds, resolveOwnerFilter } from "../student-management/utils/auth.util";
import { MarketingBroadcastModel } from "./models/marketing-broadcast.model";
import { prepareBroadcastRecipients, renderBroadcast, matchesBroadcastGroup } from "./services/marketing-broadcast.service";
import { BROADCAST_GROUPS, broadcastScheduledAt, type BroadcastSource } from "../../../shared/marketing-broadcast";
import { companyEmailService } from "../../service/company-email.service";

export const broadcastRouter = Router();
const fail = (message: string, status = 400) => Object.assign(new Error(message), { status });
const schema = Joi.object({ requestKey: Joi.string().guid().required(), title: Joi.string().trim().max(200).pattern(/^[^\r\n]+$/).required(), content: Joi.string().trim().max(10000).required(), search: Joi.string().trim().max(100).allow("").default(""), group: Joi.string().max(30).default("all"), sendAt: Joi.string().isoDate().strict().pattern(/(?:Z|[+-]\d{2}:\d{2})$/).allow(null).default(null) }).unknown(false);
const scheduleKey = (value: unknown) => value instanceof Date ? value.toISOString() : value ? new Date(String(value)).toISOString() : "";
const safe = (action: (req: any, res: any) => Promise<unknown>) => async (req: any, res: any, next: any) => {
  try { await action(req, res); } catch (error: any) {
    if (error.status) res.status(error.status).json({ message: error.message }); else next(error);
  }
};
broadcastRouter.use("/:source", (req: any, res, next) => {
  const source = req.params.source;
  if (!["retail", "student", "worker"].includes(source)) return res.status(400).json({ message: "Nguồn người nhận không hợp lệ." });
  req.broadcastSource = source;
  if (source === "student" && req.user?.role === "teacher") return res.status(403).json({ message: "Tài khoản giảng viên chưa được cấp quyền gửi thông báo toàn chi nhánh." });
  const write = req.method !== "GET";
  const permissions = source === "retail" ? (write ? ["customer:manage", "pos:manage"] : ["customer:read", "customer:manage", "pos:manage"]) : (write ? ["people:manage"] : ["people:read", "people:manage"]);
  return requireModule(source)(req, res, () => requirePermission(permissions)(req, res, next));
});
function scope(req: any) {
  const companyCode = String(req.user?.companyCode || "").trim().toUpperCase();
  const branchId = String(req.user?.branchId || "").trim();
  if (!companyCode || !branchId) throw fail("Vui lòng chọn doanh nghiệp và chi nhánh trước khi gửi thông báo.");
  return { companyCode, branchId, source: req.broadcastSource };
}
async function audience(req: any, search: string, group = "all") {
  const { companyCode, branchId, source } = scope(req);
  if (!BROADCAST_GROUPS[source as BroadcastSource].some(item => item.value === group)) throw fail("Nhóm người nhận không hợp lệ.");
  const filter: any = { branchId };
  let Model: any;
  if (source === "student") {
    const owners = await resolveOwnerFilter(await getAllowedOwnerIds({ ...req.user, uid: req.user.id } as any), companyCode);
    filter.ownerId = Array.isArray(owners) ? { $in: owners } : owners;
    Model = Student;
  } else {
    filter.companyCode = companyCode;
    if (source === "worker") { filter.deletedAt = null; Model = WorkerModel; }
    else { filter.status = "active"; Model = CustomerModel; }
  }
  if (search) {
    const match = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    filter.$or = [{ [source === "retail" ? "name" : "fullName"]: match }, { email: match }, { phone: match }];
  }
  const fields = source === "student" ? "fullName email phone rank fee paidAmount examDate exams status" : source === "worker" ? "fullName email phone laborType status" : "name email phone customerKind type customerCode tier";
  const people = [];
  const cursor = Model.find(filter).select(fields).sort({ _id: 1 }).lean().cursor();
  try {
    for await (const person of cursor) {
      if (matchesBroadcastGroup(person, source, group)) people.push(person);
      if (people.length > 500) break;
    }
  } finally { await cursor.close(); }
  if (people.length > 500) throw fail("Đợt gửi tối đa 500 hồ sơ. Vui lòng thu hẹp nhóm bằng tên, email hoặc số điện thoại.");
  if (source === "worker" && people.length) {
    const projects = await WorkerProjectModel.find({ companyCode, deletedAt: null, workerIds: { $in: people.map(person => person._id) }, $expr: { $eq: [{ $toString: "$branchId" }, branchId] } }).select("name workerIds").lean();
    for (const person of people) person.projectNames = projects.filter(project => project.workerIds?.some(id => String(id) === String(person._id))).map(project => project.name).join(", ");
  }
  return people;
}
const output = (row: any) => ({ ...row, recipients: row.recipients.map(({ recordId: _id, ...person }: any) => person) });

broadcastRouter.get("/:source", safe(async (req, res) => {
  const rows = await MarketingBroadcastModel.find({ ...scope(req), status: { $ne: "draft" } }).select("-recipients.subject -recipients.text -requestKey -createdBy").sort({ createdAt: -1 }).limit(20).lean();
  res.json({ data: rows.map(output) });
}));
broadcastRouter.get("/:source/audience", safe(async (req, res) => {
  const search = typeof req.query.search === "string" ? req.query.search.trim().slice(0, 100) : "";
  const group = typeof req.query.group === "string" ? req.query.group : "all";
  const people = prepareBroadcastRecipients(await audience(req, search, group), "", "", req.broadcastSource);
  const sendable = people.filter(person => person.status === "queued").length;
  res.json({ data: { total: people.length, sendable, skipped: people.length - sendable } });
}));
broadcastRouter.get("/:source/legacy", safe(async (req, res) => {
  const { companyCode, branchId, source } = scope(req);
  let rows: any[] = [];
  if (source === "worker") rows = await (WorkerNotificationModel as any).find({ companyCode, branchId }).sort({ createdAt: -1 }).limit(50).lean();
  if (source === "student") {
    const owners = await resolveOwnerFilter(await getAllowedOwnerIds({ ...req.user, uid: req.user.id } as any), companyCode);
    rows = await Notification.find({ branchId, ownerId: Array.isArray(owners) ? { $in: owners } : owners }).sort({ createdAt: -1 }).limit(50).lean();
  }
  res.json({ data: rows.map(row => ({ _id: String(row._id), title: row.title, content: row.content, recipientCount: row.recipientCount, createdAt: row.createdAt })) });
}));
broadcastRouter.post("/:source/preview", safe(async (req, res) => {
  const { value, error } = schema.validate(req.body);
  if (error?.details.some(item => item.path[0] === "sendAt")) throw fail("Ngày và giờ gửi không hợp lệ. Vui lòng chọn lại lịch gửi.");
  if (error) throw fail("Kiểm tra tiêu đề, nội dung và nhóm người nhận (tiêu đề tối đa 200 ký tự, nội dung tối đa 10.000 ký tự).");
  if (value.sendAt && !broadcastScheduledAt(value.sendAt.slice(0, 10), value.sendAt.slice(11, 16))) throw fail("Ngày và giờ gửi không hợp lệ. Vui lòng chọn lại lịch gửi.");
  value.sendAt = value.sendAt ? new Date(value.sendAt) : null;
  // Validate tokens even when the audience is empty.
  renderBroadcast(value.title + value.content, { name: "", email: "" }, {}, req.broadcastSource);
  const currentScope = scope(req);
  const createdBy = String(req.user.id);
  const prior: any = await MarketingBroadcastModel.findOne({ companyCode: currentScope.companyCode, createdBy, requestKey: value.requestKey }).lean();
  if (prior) {
    if (prior.branchId !== currentScope.branchId || prior.source !== currentScope.source || prior.title !== value.title || prior.content !== value.content || prior.audienceSearch !== value.search || (prior.audienceGroup || "all") !== value.group || scheduleKey(prior.sendAt) !== scheduleKey(value.sendAt)) throw fail("Yêu cầu đã được sử dụng cho nội dung hoặc lịch gửi khác.", 409);
    return res.json({ data: output(prior) });
  }
  if (value.sendAt && value.sendAt.valueOf() <= Date.now()) throw fail("Thời gian gửi phải ở tương lai. Vui lòng chọn lại ngày và giờ gửi.");
  const recipients = prepareBroadcastRecipients(await audience(req, value.search, value.group), value.title, value.content, req.broadcastSource);
  if (!recipients.some(person => person.status === "queued")) throw fail("Không có người nhận có email hợp lệ trong nhóm đã chọn.");
  if (BSON.calculateObjectSize({ recipients }) > 12 * 1024 * 1024) throw fail("Nội dung đợt gửi quá lớn. Vui lòng rút gọn nội dung hoặc thu hẹp nhóm người nhận.");
  const smtp = await companyEmailService.getSmtp(currentScope.companyCode);
  if (!smtp?.hasPassword) throw fail("Chưa cấu hình email gửi đi. Vào Cài đặt → Cấu hình ERP → Cấu hình email.");
  let row: any;
  try {
    row = await MarketingBroadcastModel.create({ ...currentScope, createdBy, ...value, audienceSearch: value.search, audienceGroup: value.group, recipients, status: "draft", expiresAt: new Date(Date.now() + 15 * 60_000) });
    row = row.toObject();
  } catch (error: any) {
    if (error.code !== 11000) throw error;
    row = await MarketingBroadcastModel.findOne({ companyCode: currentScope.companyCode, createdBy, requestKey: value.requestKey }).lean();
  }
  if (!row || row.branchId !== currentScope.branchId || row.source !== currentScope.source || row.title !== value.title || row.content !== value.content || row.audienceSearch !== value.search || (row.audienceGroup || "all") !== value.group || scheduleKey(row.sendAt) !== scheduleKey(value.sendAt)) throw fail("Yêu cầu đã được sử dụng cho nội dung hoặc lịch gửi khác.", 409);
  res.json({ data: output(row) });
}));
broadcastRouter.post("/:source/:id/send", safe(async (req, res) => {
  if (!/^[a-f\d]{24}$/i.test(req.params.id)) throw fail("Mã đợt gửi không hợp lệ.");
  const filter = { _id: req.params.id, ...scope(req), createdBy: String(req.user.id) };
  const draft: any = await MarketingBroadcastModel.findOne(filter).lean();
  if (!draft) throw fail("Không tìm thấy đợt gửi.", 404);
  if (draft.status === "draft" && draft.sendAt && new Date(draft.sendAt).valueOf() <= Date.now()) throw fail("Giờ hẹn đã qua. Vui lòng tạo lại thông báo với thời gian mới.", 409);
  const smtp = await companyEmailService.getSmtp(filter.companyCode);
  if (!smtp?.hasPassword) throw fail("Chưa cấu hình SMTP cho doanh nghiệp.");
  await MarketingBroadcastModel.updateOne({ ...filter, status: "draft", expiresAt: { $gt: new Date() } }, { $set: { status: "queued" } });
  const row: any = await MarketingBroadcastModel.findOne(filter).lean();
  if (!row) throw fail("Không tìm thấy đợt gửi.", 404);
  if (row.status === "draft") throw fail("Bản xem trước đã hết hạn. Vui lòng tạo lại.", 409);
  res.json({ data: output(row) });
}));
