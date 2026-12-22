/** Read-only reconciliation. No connection or tenant is selected implicitly. */
import mongoose from "mongoose";
import { CompanyModel } from "../server/model/company.model";
import { PublicErpPurchaseOrderModel } from "../server/model/public-erp-purchase-order.model";
import "../server/model/user.model";
import "../server/model/branch.model";
import "../server/model/resource-item.model";
import "../server/model/role-permission.model";
import "../server/modules/marketing-suite/shared/model/ai-subscription.model";
import { aiUsage, sourceUsage } from "../server/service/erp-usage";
import { metrics } from "../src/shared/erpLimits";

async function report() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("Cần cấu hình MONGODB_URI cho cơ sở dữ liệu cần đối soát.");
  await mongoose.connect(uri, { autoIndex: false, autoCreate: false });
  const now = new Date();
  try {
    for await (const company of CompanyModel.find().select("code serviceSubscription").lean().cursor()) {
      const { code, serviceSubscription: sub } = company;
      const orders = await PublicErpPurchaseOrderModel.find({ status: "activated", activatedCompanyCode: code })
        .select("orderCode activatedAt planName contract.revision scale").sort({ activatedAt: -1 }).lean();
      const ai = sub && await aiUsage(code, sub.startsAt, now);
      const usage = {
        ...await sourceUsage("User", code), ...await sourceUsage("Branch", code),
        ...await sourceUsage("ResourceItem", code), chat: 0, creative: 0, ...ai?.used,
      };
      const contract = sub?.contract;
      const exceeded = contract ? metrics.filter(key => (usage[key] || 0) > contract.limits[key]) : [];
      const status = !sub ? "no_subscription" : !contract ? (orders.length > 1 ? "multiple_orders" : "review_required") :
        exceeded.length ? "over_limit" : "configured";
      console.log(JSON.stringify({ code, status, plan: sub?.planName, usage, exceeded, limits: contract?.limits,
        monitor: contract?.monitor, orders: orders.map(o => ({ orderCode: o.orderCode, scale: o.scale, activatedAt: o.activatedAt })) }));
    }
  } finally { await mongoose.disconnect(); }
}
void report().catch(error => { console.error(error.message); process.exitCode = 1; });
