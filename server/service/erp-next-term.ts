import { CompanyModel } from "../model/company.model";
import { syncCompanyPlan } from "./erp-plan-sync";
import { sendRenewalReminders } from "./erp-renewal-reminders";

// A single conditional write switches modules and limits together, even with multiple workers.
export async function activateDueTerms(now = new Date()) {
  const due = CompanyModel.find({ "serviceSubscription.status": "active",
    "serviceSubscription.next.startsAt": { $lte: now } }).select("code serviceSubscription.next").lean().cursor();
  for await (const company of due) {
    const next = company.serviceSubscription?.next;
    if (!next) continue;
    const changed = await CompanyModel.updateOne({
      _id: company._id, "serviceSubscription.status": "active",
      "serviceSubscription.next.contract.revision": next.contract.revision,
    }, { $set: { enabledModules: next.modules, serviceSubscription: next } });
    if (changed.modifiedCount) await syncCompanyPlan(company.code);
  }
}

let timer: ReturnType<typeof setInterval> | undefined;
export function startTermActivation() {
  if (timer) return;
  const run = () => void activateDueTerms().catch(error => console.error("[ERP] Lỗi chuyển kỳ", error));
  const remind = () => void sendRenewalReminders().catch(error => console.error("[ERP] Lỗi nhắc gia hạn", error));
  remind();
  setInterval(remind, 3600000).unref();
  run();
  timer = setInterval(run, 30000);
  timer.unref();
}
