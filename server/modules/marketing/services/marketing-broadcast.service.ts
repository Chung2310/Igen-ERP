import { MarketingBroadcastModel } from "../models/marketing-broadcast.model";
import { companyEmailService } from "../../../service/company-email.service";
import { BROADCAST_VARIABLES as variableRegistry, type BroadcastSource } from "../../../../shared/marketing-broadcast";
import { formatAssistantTemporalValue } from "../../../../src/shared/assistant-date";

export const BROADCAST_VARIABLES = ["ten", "email", "sdt"] as const;
export function renderBroadcast(template: string, person: { name: string; email: string; phone?: string }, extra: Record<string, string> = {}, source?: BroadcastSource) {
  const values: Record<string, string> = { ten: person.name, email: person.email, sdt: person.phone || "", ...extra };
  const allowed: readonly string[] = source ? variableRegistry[source].map(item => item.key) : BROADCAST_VARIABLES;
  return template.replace(/\{([^{}]+)\}/g, (_, key: string) => {
    if (!allowed.includes(key)) throw Object.assign(new Error(`Biến không được hỗ trợ: {${key}}.`), { status: 400 });
    return values[key] || "";
  });
}
export const broadcastDebt = (person: any) => Math.max(0, Number(String(person.fee || "0").replace(/\D/g, "")) - Number(person.paidAmount || 0));
export function matchesBroadcastGroup(person: any, source: BroadcastSource, group: string) {
  if (group === "all") return true;
  if (source === "worker") return ["active", "placed"].includes(group) ? person.status === group : person.laborType === group;
  if (source === "retail") return group === "vat" ? person.type === "vat" : person.customerKind === group;
  if (group === "debt") return broadcastDebt(person) > 0;
  if (group === "exam") return (person.status || []).includes("Đang thi") || person.exams?.some((exam: any) => exam.status === "Sắp thi");
  if (group === "retake") return ["Thi lại", "Học lại", "Cần học lại"].some(status => (person.status || []).includes(status));
  return (person.status || []).includes(({ studying: "Đang học", exam: "Đang thi", retake: "Thi lại" } as Record<string, string>)[group]);
}
export function prepareBroadcastRecipients(people: Array<{ _id: unknown; name?: string; fullName?: string; email?: string; phone?: string; [key: string]: any }>, title: string, content: string, source?: BroadcastSource) {
  const seen = new Set<string>();
  return people.map(person => {
    const email = String(person.email || "").trim().toLowerCase();
    const name = String(person.name || person.fullName || "");
    const date = person.exams?.find((exam: any) => exam.status === "Sắp thi")?.date || person.examDate || "";
    const debt = new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" }).format(broadcastDebt(person));
    const extra: Record<string, string> = source === "student" ? { hang: String(person.rank || ""), ngaythi: formatAssistantTemporalValue(date) || "Chưa có lịch", sotien: debt, nhac_dong_phi: `Đề nghị bạn hoàn thành học phí còn lại ${debt}.` }
      : source === "worker" ? { loai: ({ official: "Chính thức", seasonal: "Thời vụ", foreign: "Nước ngoài" } as Record<string, string>)[person.laborType] || "", du_an: String(person.projectNames || "Chưa phân công") }
      : source === "retail" ? { ma_khach: String(person.customerCode || ""), hang: String(person.tier?.name || "") } : {};
    let error = "";
    if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email)) error = "Thiếu email hoặc email không hợp lệ.";
    else if (seen.has(email)) error = "Email trùng trong cùng đợt gửi.";
    else seen.add(email);
    return { recordId: String(person._id), name, email,
      subject: renderBroadcast(title, { name, email, phone: person.phone }, extra, source).replace(/[\r\n]/g, " "),
      text: renderBroadcast(content, { name, email, phone: person.phone }, extra, source),
      status: error ? "skipped" : "queued", error };
  });
}

/** Claims are atomic across server processes. Never automatically resend uncertain mail. */
export async function processBroadcastQueue() {
  const stale = new Date(Date.now() - 20 * 60_000);
  await MarketingBroadcastModel.updateMany({ status: "sending", updatedAt: { $lt: stale } }, {
    $set: { status: "interrupted", "recipients.$[pending].status": "failed", "recipients.$[pending].error": "Tiến trình bị gián đoạn. Kiểm tra thư đã gửi trước khi tạo đợt mới để tránh trùng." },
  }, { arrayFilters: [{ "pending.status": { $in: ["queued", "sending"] } }] });
  const job: any = await MarketingBroadcastModel.findOneAndUpdate({ status: "queued", $or: [{ sendAt: null }, { sendAt: { $lte: new Date() } }] }, { $set: { status: "sending" } }, { sort: { createdAt: 1 }, returnDocument: "after" }).lean();
  if (!job) return;
  for (const person of job.recipients) {
    if (person.status !== "queued") continue;
    const claim = await MarketingBroadcastModel.updateOne({ _id: job._id, status: "sending", recipients: { $elemMatch: { _id: person._id, status: "queued" } } }, { $set: { "recipients.$.status": "sending" } });
    if (!claim.modifiedCount) continue;
    let result: Record<string, unknown>;
    try {
      await companyEmailService.send(job.companyCode, { to: person.email, subject: person.subject, text: person.text });
      result = { "recipients.$.status": "sent", "recipients.$.sentAt": new Date(), "recipients.$.error": "" };
    } catch {
      result = { "recipients.$.status": "failed", "recipients.$.error": "Không xác nhận được kết quả gửi. Kiểm tra SMTP và hộp thư trước khi gửi lại." };
    }
    await MarketingBroadcastModel.updateOne({ _id: job._id, status: "sending", "recipients._id": person._id }, { $set: result });
  }
  await MarketingBroadcastModel.updateOne({ _id: job._id, status: "sending" }, { $set: { status: "completed" } });
}
export function startBroadcastQueue() {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try { await processBroadcastQueue(); } catch (error) { console.error("[marketing-broadcast]", error); }
    finally { running = false; }
  };
  const timer = setInterval(() => void tick(), 3_000);
  timer.unref();
  void tick();
}
