import { Types } from "mongoose";
import { AdminActionModel } from "../model/admin-action.model";
import { PublicErpPurchaseOrderModel } from "../model/public-erp-purchase-order.model";
import { UserModel } from "../model/user.model";

// The committed action receipts and activated orders are the source of truth.
// Reading them also covers changes made before this history view existed.
export async function planHistory(companyCode: string, superAdmin: boolean) {
  const [actions, orders] = await Promise.all([
    AdminActionModel.find({ "auditEvent.companyCode": companyCode, status: "succeeded",
      actionType: { $in: ["service.plan.assign", "service.plan.assign.standard", "service.plan.cancel", "service.plan.limits"] },
    }).sort({ createdAt: -1 }).limit(50).select("actionType actorId auditEvent.reason createdAt result.result.planName result.result.after.pricing.plan").lean(),
    PublicErpPurchaseOrderModel.find({ activatedCompanyCode: companyCode, status: "activated" })
      .sort({ activatedAt: -1 }).limit(50).select("planName change activatedBy activatedAt activationReason orderCode").lean(),
  ]);
  const rows = [
    ...actions.map(item => {
      const result = (item.result as { result?: { planName?: string } })?.result;
      return {
        at: item.createdAt,
        event: item.actionType === "service.plan.cancel" ? "Thu hồi" : item.actionType === "service.plan.limits" ? "Điều chỉnh hạn mức" : "Cấp gói",
        name: result?.planName || "", actor: superAdmin ? String(item.actorId) : "Superadmin",
        reason: superAdmin ? String(item.auditEvent?.reason || "") : "",
      };
    }),
    ...orders.map(order => {
      const kind = order.change?.kind;
      const event = kind === "next" ? "Đặt gói kỳ tiếp theo" : kind === "renew" ? "Gia hạn" :
        kind === "expand" ? "Nâng gói hoặc tăng hạn mức" : "Kích hoạt";
      return {
        at: order.activatedAt, event, name: order.planName,
        actor: order.change?.requestedBy || (order.activatedBy === "system:payos" ? "PayOS" : superAdmin ? order.activatedBy : "Superadmin"),
        reason: [`Đơn ${order.orderCode}`, superAdmin && order.activationReason].filter(Boolean).join(" · "),
      };
    }),
  ].sort((a, b) => Number(b.at) - Number(a.at)).slice(0, 50);
  const ids = rows.map(row => row.actor).filter(id => Types.ObjectId.isValid(id));
  const users = ids.length ? await UserModel.find({ _id: { $in: ids }, ...(!superAdmin && { companyCode }) }).select("displayName").lean() : [];
  const names = new Map(users.map(user => [String(user._id), user.displayName]));
  return rows.map(row => ({ ...row, actor: names.get(row.actor) || (Types.ObjectId.isValid(row.actor) ? "Tài khoản cũ" : row.actor) }));
}
