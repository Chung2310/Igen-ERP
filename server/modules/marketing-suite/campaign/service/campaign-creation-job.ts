import { createHash } from "node:crypto";
import { model, Schema } from "mongoose";
import type { ReportProgress } from "./campaign-planning";
import { creationIdleTimeoutMs, temporaryPlanningError } from "./campaign-planning";

// Persist progress across API replicas. Never keep the brief, attachments or access token here.
const jobs = model("CampaignCreationJob", new Schema({
  _id: { type: String, required: true },
  companyCode: { type: String, required: true },
  userId: { type: String, required: true },
  fingerprint: { type: String, required: true },
  state: { type: String, required: true },
  message: { type: String, required: true },
  campaignId: String,
  onlineDevices: Number,
  expiresAt: { type: Date, expires: 0 },
}, { timestamps: true }));

type Owner = { userId: string; companyCode: string };
type Result = { campaignId: string; onlineDevices?: number };
const initial = "Đang kiểm tra lịch đăng, tài khoản và hạn mức AI…";

export function creationFailure(error: unknown, stage: string) {
  const e = error as { status?: number; code?: string; providerCode?: string; name?: string };
  const message = error instanceof Error ? error.message : "";
  if (e?.code === "AI_SUBSCRIPTION_LIMIT" || e?.code === "AI_SUBSCRIPTION_CONFLICT") return message;
  if (e?.providerCode === "INCOMPLETE_PLAN") return message + " Vui lòng thử lại.";
  if (e?.providerCode === "INVALID_JSON_COMPLETION" || error instanceof SyntaxError) return "AI trả về kế hoạch sai định dạng. Vui lòng thử lại.";
  if (e?.status === 429) return "Dịch vụ AI đang giới hạn lượt gọi. Vui lòng thử lại sau ít phút.";
  if (e?.status === 402) return "Dịch vụ AI đã hết hạn mức. Vui lòng liên hệ quản trị viên.";
  if (e?.status === 403 && /not available in your region|unavailable in your region/i.test(message)) return "Các model AI không khả dụng tại khu vực của request. Hệ thống đã thử model dự phòng; quản trị viên cần kiểm tra model và định tuyến OpenRouter.";
  if (e?.status === 403 && /OpenRouter/i.test(message)) return "OpenRouter từ chối yêu cầu. Quản trị viên hãy kiểm tra quyền API key và chính sách truy cập model.";
  if (/OPENROUTER_API_KEY/.test(message) || e?.status === 401) return "Quản trị viên cần kiểm tra cấu hình kết nối dịch vụ AI.";
  if (/timeout|deadline|timed out/i.test(message + e?.name)) return "AI phản hồi quá lâu. Hãy thử lại hoặc giảm số bài.";
  if (temporaryPlanningError(error) || /OpenRouter|fetch failed/i.test(message)) return "Kết nối với dịch vụ AI bị gián đoạn. Vui lòng thử lại sau.";
  if (stage === initial && e?.name === "Error" && /[À-ỹ]/u.test(message)) return message;
  if (e?.name === "ValidationError") return "Thông tin bài viết hoặc giờ đăng chưa đúng định dạng. Bạn hãy kiểm tra lại ngày giờ và nội dung rồi bấm tạo lại.";
  if (e?.name?.startsWith("Mongo")) return "Hệ thống chưa lưu được bản nháp do kết nối dữ liệu bị gián đoạn. Vui lòng thử bấm tạo lại sau ít phút.";
  return "Quá trình tạo bài bị gián đoạn giữa chừng. Vui lòng thử bấm tạo lại sau ít phút.";
}

export async function readCreation(owner: Owner, id: string) {
  const scope = { _id: id, ...owner };
  const job = await jobs.findOne(scope).lean();
  if (!job) return null;
  if (job.state === "running" && Date.now() - job.updatedAt.getTime() > creationIdleTimeoutMs) {
    const message = "Hệ thống xử lý lâu hơn bình thường. Bạn hãy mở mục Lịch sử để xem bài đã được tạo chưa trước khi thử lại.";
    const changed = await jobs.updateOne({ ...scope, state: "running", updatedAt: job.updatedAt },
      { $set: { state: "failed", message } });
    if (changed.matchedCount) return { state: "failed", message, campaignId: undefined };
  }
  return { state: job.state, message: job.message, campaignId: job.campaignId, onlineDevices: job.onlineDevices };
}

export async function startCreation(owner: Owner, id: string, input: unknown,
  create: (report: ReportProgress) => Promise<Result>) {
  const fingerprint = createHash("sha256").update(JSON.stringify(input)).digest("hex");
  const scope = { _id: id, ...owner, fingerprint };
  try {
    // The unique _id is the claim. A replay can check progress but cannot start a second AI run.
    await jobs.create({ ...scope, state: "running", message: initial, expiresAt: new Date(Date.now() + 86400_000) });
  } catch (error) {
    if ((error as { code?: number }).code !== 11000) throw error;
    if (!await jobs.exists(scope)) return false;
    return true;
  }
  const running = { ...scope, state: "running" };
  const run = async () => {
    let stage = initial;
    const report: ReportProgress = async message => {
      const update = await jobs.updateOne(running, { $set: { message } });
      if (!update.matchedCount) throw new Error("Job expired");
      stage = message;
    };
    let result: Result;
    try {
      result = await create(report);
    } catch (error) {
      const e = error as { status?: number; name?: string; providerCode?: string; code?: string };
      console.warn("[campaign.create]", { id, stage, name: e?.name, status: e?.status, code: e?.providerCode ?? e?.code });
      const message = creationFailure(error, stage);
      await jobs.updateOne(running, { $set: { state: "failed", message } });
      return;
    }
    await jobs.updateOne(running, { $set: { ...result, state: "completed", message: "Đã tạo chiến dịch." } });
  };
  setImmediate(() => void run().catch(() => console.error("[campaign.create] Không lưu được trạng thái", { id })));
  return true;
}
