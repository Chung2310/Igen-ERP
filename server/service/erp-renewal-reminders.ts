import { CompanyModel } from "../model/company.model";
import { UserModel } from "../model/user.model";
import { NotificationModel } from "../model/notification.model";

const day = 86400000;
const vietnamDay = (time: number) => Math.floor((time + 7 * 3600000) / day);

export async function sendRenewalReminders(now = new Date()) {
  const today = vietnamDay(+now);
  const start = today * day - 7 * 3600000;
  const due = CompanyModel.find({
    "serviceSubscription.status": "active",
    "serviceSubscription.startsAt": { $lte: now },
    "serviceSubscription.next": null,
    $or: [1, 7, 30].map(days => ({
      "serviceSubscription.expiresAt": { $gte: new Date(start + days * day), $lt: new Date(start + (days + 1) * day) },
    })),
  }).select("code serviceSubscription").lean().cursor();
  for await (const company of due) {
    const sub = company.serviceSubscription;
    if (!sub) continue;
    const days = vietnamDay(+sub.expiresAt) - today;
    const date = sub.expiresAt.toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
    const admins = await UserModel.find({ companyCode: company.code, role: "admin", isActive: { $ne: false } }).select("_id").lean();
    for (const admin of admins) {
      const filter = { companyCode: company.code, recipientUid: String(admin._id),
        idempotencyKey: `erp-renew:${+sub.expiresAt}:${days}` };
      await NotificationModel.updateOne(filter, { $setOnInsert: {
        ...filter, type: "he-thong", read: false, createdAt: now,
        title: `Gói ${sub.planName} còn ${days} ngày`,
        body: `Gói dịch vụ hết hạn ngày ${date}. Vào Gói dịch vụ và hạn mức để gia hạn và duy trì quyền truy cập.`,
      } }, { upsert: true });
    }
  }
}
