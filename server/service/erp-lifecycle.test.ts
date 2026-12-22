import { afterAll, beforeAll, expect, it, vi } from "vitest";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { CompanyModel } from "../model/company.model";
import { UserModel } from "../model/user.model";
import { NotificationModel } from "../model/notification.model";
import { PublicErpPurchaseOrderModel } from "../model/public-erp-purchase-order.model";
import { AdminActionModel } from "../model/admin-action.model";
import { sendRenewalReminders } from "./erp-renewal-reminders";
import { activateDueTerms } from "./erp-next-term";
import { planHistory } from "./erp-plan-history";
import { isServiceSubscriptionBlocked } from "../middleware/require-module";
import { exceededCapacity, type Limits } from "../../src/shared/erpLimits";
import { checkIncrease } from "./erp-usage";
import { includesAdvancedFeatures, includesCompleteFeatures } from "./erp-features";
import { groupReport } from "../../src/shared/financeCustomReport";
import { reportTemplates } from "../modules/finance/services/custom-report.service";

const emit = vi.hoisted(() => vi.fn());
vi.mock("../socket", () => ({ emitToCompany: emit }));
let replica: MongoMemoryReplSet;
const code = "TESTTERM";
const actor = new mongoose.Types.ObjectId();
const expiresAt = new Date("2030-03-01T17:05:00Z");
const sub = {
  status: "active" as const, planName: "Toàn diện", modules: ["hr","inventory"], assignedBy: "test", priceVnd: 1,
  planId: new mongoose.Types.ObjectId(), startsAt: new Date("2029-03-01T17:05:00Z"), expiresAt,
};
beforeAll(async () => {
  replica = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(replica.getUri());
  await NotificationModel.init();
  await CompanyModel.create({ code, name: "Test", ownerEmail: "test@example.org", serviceSubscription: sub });
  await UserModel.collection.insertMany(["admin","user"].map((role, i) => ({
    _id: i ? new mongoose.Types.ObjectId() : actor, companyCode: code, email: role + "@test.dev", role, isActive: true, displayName: "Quản trị",
  })));
}, 90000);
afterAll(async () => { await mongoose.disconnect(); await replica?.stop(); }, 30000);

it("sends one reminder per admin and Vietnam calendar milestone, skips prepaid terms", async () => {
  for (const days of [30, 7, 2, 1]) {
    const today = new Date(+expiresAt - days * 86400000 + 7200000);
    await sendRenewalReminders(today);
    await sendRenewalReminders(today);
  }
  const notifications = await NotificationModel.find({ companyCode: code }).lean();
  expect(notifications).toHaveLength(3);
  expect(notifications.every(row => row.recipientUid === String(actor))).toBe(true);
  const next = { ...sub, planName: "Cơ bản", modules: ["hr"], startsAt: expiresAt,
    expiresAt: new Date("2031-03-01T17:05:00Z"), contract: { revision: "prepaid" } };
  await CompanyModel.updateOne({ code }, { $set: { "serviceSubscription.next": next } });
  await NotificationModel.deleteMany({ companyCode: code });
  await sendRenewalReminders(new Date(+expiresAt - 86400000));
  expect(await NotificationModel.countDocuments()).toBe(0);
  await activateDueTerms(expiresAt);
  await activateDueTerms(expiresAt);
  expect(emit).toHaveBeenCalledExactlyOnceWith(code, "company_modules_updated", { companyCode: code, enabledModules: ["hr"] });
  expect((await CompanyModel.findOne({ code }))?.serviceSubscription?.planName).toBe("Cơ bản");
});

it("blocks at the exact end and preserves the unassigned tenant policy", () => {
  const full = { ...sub, contract: { pricing: { plan: "complete" } } };
  expect(includesCompleteFeatures(full, new Date(+expiresAt - 1))).toBe(true);
  expect(includesAdvancedFeatures(full, expiresAt)).toBe(false);
  expect(isServiceSubscriptionBlocked({ subscriptionStatus: "active", subscriptionEndsAt: expiresAt }, expiresAt)).toBe(true);
  expect(includesAdvancedFeatures(undefined)).toBe(true);
});

it("preserves existing overages but rejects growth across contracted resources", () => {
  const limits: Limits = { employees: 10, operators: 3, sales: 1, branches: 1, storage: 5e9, chat: 500, creative: 58 };
  const used = { ...limits, employees: 12, operators: 5, sales: 2, branches: 4, storage: 6e9 };
  for (const key of ["employees", "operators", "sales", "branches", "storage"] as const) {
    const contract = { limits, monitor: [], revision: "downgraded" };
    expect(() => checkIncrease(used, { ...used, [key]: used[key] - 1 }, contract)).not.toThrow();
    expect(() => checkIncrease(used, { ...used, [key]: used[key] + 1 }, contract)).toThrow(/Vượt hạn mức/);
  }
  const usage = { used, social: 5, warehouses: 4, extraStorage: 0 };
  expect(exceededCapacity(usage, limits, "basic")).toHaveLength(7);
  expect(exceededCapacity({ ...usage, extraStorage: 1e9 }, limits, "complete")).toHaveLength(4);
});

it("combines receipts and paid renewals without showing internal reasons to tenants", async () => {
  await AdminActionModel.collection.insertOne({ actorId: actor, status: "succeeded", createdAt: new Date(1000),
    actionType: "service.plan.assign.standard", auditEvent: { companyCode: code, reason: "Điều chỉnh nội bộ" },
    result: { result: { planName: "Nâng cao" } } });
  await PublicErpPurchaseOrderModel.collection.insertOne({
    orderCode: 1234, activatedCompanyCode: code, activatedAt: new Date(2000), status: "activated", planName: "Nâng cao",
    change: { requestedBy: String(actor), kind: "renew" }, activatedBy: "system:payos",
  });
  const history = await planHistory(code, true);
  expect(history.map(item => item.event)).toEqual(["Gia hạn", "Cấp gói"]);
  expect(history[0].actor).toBe("Quản trị");
  expect(history[1].reason).toBe("Điều chỉnh nội bộ");
  expect((await planHistory(code, false))[1].reason).toBe("");
  expect(await planHistory("OTHER", true)).toEqual([]);
});

it("keeps report layouts scoped and never treats a missing cost as zero", async () => {
  const scope = { companyCode: code, branchId: "A" };
  const template = { name: "Lãi theo quý", group: "quarter" as const, columns: ["revenue","expense","netProfit"] as const };
  await reportTemplates(scope, "A", template);
  expect(await reportTemplates(scope, "A")).toHaveLength(1);
  expect(await reportTemplates(scope, "B")).toHaveLength(0);
  expect(await reportTemplates({ ...scope, branchId: "B" }, "A")).toHaveLength(0);
  await expect(reportTemplates(scope, "A", { ...template, columns: ["actorId"] })).rejects.toMatchObject({ status: 400 });
  expect(groupReport([
    { date: "2026-02-02", revenue: 10, cost: 5, expense: 2 },
    { date: "2026-03-05", revenue: 5, cost: 3, expense: 1 },
    { date: "2026-04-01", revenue: 30, cost: null, expense: 0 },
  ], { group: "quarter", columns: [...template.columns] })).toEqual([
    { period: "Quý 1/2026", values: [15, 3, 4] }, { period: "Quý 2/2026", values: [30, 0, null] },
  ]);
});
