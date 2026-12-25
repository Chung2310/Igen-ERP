// @vitest-environment node
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import mongoose from "mongoose";
import { getEffectivePermissions } from "../middleware/auth";
import { rolePermissionService } from "./role-permission.service";
import { activeRoleConfig } from "../model/role-permission.model";
import { CompanyModel } from "../model/company.model";
import { UserModel } from "../model/user.model";
import { BranchModel } from "../model/branch.model";
import { ResourceItemModel } from "../model/resource-item.model";
import { AiUsageModel } from "../modules/marketing-suite/shared/model/ai-subscription.model";
import { benefits, creditPeriod, monthAt, seatQuote, threshold, type Contract } from "../../src/shared/erpLimits";
import { servicePlanService } from "./service-plan.service";
import { activateDueTerms } from "./erp-next-term";
import { quoteChange } from "./erp-change";
import { resolvePublicErpPurchaseModules } from "./public-erp-purchase-entitlements";
import { publicErpPurchaseService } from "./public-erp-purchase.service";
import { PublicErpPurchaseOrderModel } from "../model/public-erp-purchase-order.model";
import { summary } from "../router/erp-limits.router";
import { WarehouseModel } from "../model/warehouse.model";
import { ErpTopUp } from "../model/erp-top-up.model";
import { withUploadQuota, reserveErpCredit, sourceUsage } from "./erp-usage";

vi.mock("./account-setup.service", () => ({
  createAccountSetupCredential: () => ({ token: "fake", tokenHash: "test-hash", expiresAt: new Date(Date.now() + 60000) }),
  sendAccountSetupEmail: vi.fn(),
}));
vi.mock("./payroll-policy-operations.service", () => ({ ensureDefaultPayrollPolicy: vi.fn(async () => undefined) }));

it("shows active warehouse and separate prepaid balances only for the Superadmin summary", async ({ onTestFinished }) => {
  const companyCode = "QUOTAS";
  onTestFinished(async () => {
    await Promise.all([CompanyModel.deleteOne({ code: companyCode }), WarehouseModel.deleteMany({ companyCode }), ErpTopUp.deleteMany({ companyCode })]);
  });
  await CompanyModel.create({ code: companyCode, name: "Quotas", ownerEmail: "qa@example.test", serviceSubscription: sub });
  await WarehouseModel.collection.insertMany(["selling", "transit"].map(kind => ({
    companyCode, branchId: "MAIN", kind, code: kind, isActive: true,
  })));
  await ErpTopUp.collection.insertMany(["credit", "assistant", "storage"].map((kind, index) => ({
    companyCode, actorId: "test", requestId: kind, orderCode: 999000 + index, kind, status: "paid", remaining: index + 2, expiresAt: new Date(Date.now() + 86400000),
  })));
  expect(await summary(companyCode, true)).toMatchObject({
    extraStorage: 4e9, adminUsage: {
      warehouses: { used: 1, limit: 1 }, social: { used: 0, limit: 0 }, assistant: 3, credit: 2,
    },
  });
  expect((await summary(companyCode)).adminUsage).toBeUndefined();
});

const seats = { employees: 10, operators: 3, sales: 1, branches: 1 };
const quote = seatQuote("basic", "year", seats, "none");
const contract: Contract = { revision: "first", limits: benefits(seats, quote), monitor: [],
  pricing: { version: 5, payment: "year", plan: "basic", included: ["gym"], industry: "none", seats, due: quote.due } };
const startsAt = new Date("2026-01-30T19:00:00Z");
const sub = { contract, startsAt, expiresAt: monthAt(startsAt, 12), planId: new mongoose.Types.ObjectId(),
  planName: "Cơ bản", priceVnd: quote.due, modules: ["gym"], status: "active" as const, assignedBy: "test" };
let replica: MongoMemoryReplSet;
beforeAll(async () => {
  replica = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(replica.getUri());
  await Promise.all([BranchModel.init(), ResourceItemModel.init(), CompanyModel.init(), UserModel.init(), AiUsageModel.init()]);
  await CompanyModel.create({ code: "ERP", ownerEmail: "a@example.test", name: "ERP", serviceSubscription: sub });
}, 90000);
afterAll(async () => { await mongoose.disconnect(); await replica?.stop(); }, 30000);

it("preserves monthly benefits, handles Vietnam month ends and included industry", () => {
  expect(contract.limits).toMatchObject({ storage: 5e9, chat: 500, creative: 58 });
  expect(creditPeriod(startsAt, new Date("2026-03-01")).end.toISOString()).toBe("2026-03-30T19:00:00.000Z");
  expect(threshold(0, 0)).toBe(100);
  expect(resolvePublicErpPurchaseModules("basic", "retail", ["gym"])).toEqual(expect.arrayContaining(["gym", "retail", "retail-partner", "inventory", "repair"]));
  expect(() => resolvePublicErpPurchaseModules("basic", "retail", ["retail"])).toThrow();
});
it("calculates a proportional increase and rejects outdated quotes", () => {
  const request = { kind: "expand" as const, seats: { ...seats, employees: 15, operators: 4 }, plan: "basic" as const, revision: "first" };
  const mid = new Date((+startsAt + +sub.expiresAt)/2);
  expect(quoteChange(sub, request, mid).amount).toBe(660000);
  expect(() => quoteChange(sub, { ...request, revision: "old" }, mid)).toThrow();
  expect(quoteChange(sub, { ...request, seats, kind: "renew" }, mid).amount).toBe(9000000);
});
it("allows only one concurrent branch and frees the seat after deactivation", async () => {
  const create = (code: string) => BranchModel.create({ companyCode: "ERP", code, name: code });
  const outcomes = await Promise.allSettled([create("A"), create("B")]);
  expect(outcomes.filter(o => o.status === "fulfilled")).toHaveLength(1);
  await BranchModel.updateOne({ companyCode: "ERP" }, { $set: { isActive: false } });
  await create("C");
  await expect(BranchModel.updateMany({ companyCode: "ERP" }, { isActive: true })).rejects.toMatchObject({ code: "ERP_LIMIT" });
  expect(await sourceUsage("Branch", "ERP")).toEqual({ branches: 1 });
});
it("rolls back imports and role changes, leaves legacy tenants unaffected", async () => {
  await CompanyModel.updateOne({ code: "ERP" }, { $set: { "serviceSubscription.contract.pricing.plan": "advanced" } });
  const person = (name: string, role = "sales") => ({ companyCode: "ERP", email: name+"@example.test", displayName: name, role });
  await expect(UserModel.insertMany([person("a"), person("b")])).rejects.toMatchObject({ code: "ERP_LIMIT" });
  expect(await UserModel.countDocuments({})).toBe(0);
  await UserModel.create(person("a"));
  const user = await UserModel.create(person("b", "user"));
  await expect(UserModel.findByIdAndUpdate(user._id, { role: "sales" })).rejects.toMatchObject({ code: "ERP_LIMIT" });
  await expect(UserModel.bulkWrite([{ updateOne: { filter: { _id: user._id }, update: { $set: { role: "sales" } } } }])).rejects.toMatchObject({ code: "ERP_LIMIT" });
  expect((await UserModel.findById(user._id))?.role).toBe("user");
  await UserModel.create({ ...person("c"), companyCode: "LEGACY" });
  await CompanyModel.updateOne({ code: "ERP" }, { $set: { "serviceSubscription.contract.pricing.plan": "basic" } });
});
it("enforces Basic roles across writes and suspends overrides until upgrade", async () => {
  const companyCode = "ROLES";
  await CompanyModel.create({ code: companyCode, ownerEmail: "roles@example.test", name: companyCode, serviceSubscription: sub });
  const plan = (name: string) => CompanyModel.updateOne({ code: companyCode }, { $set: { "serviceSubscription.contract.pricing.plan": name } });
  const person = (role: string) => ({ companyCode, email: role + "@roles.test", displayName: role, role });
  const [, , employee] = await UserModel.insertMany(["admin", "manager", "user"].map(person));
  const config = { companyCode, role: "user", permissions: ["access:manage"], level: 4 };
  const blocked = { code: "ERP_ROLE_PLAN" };
  await expect(UserModel.create(person("teacher"))).rejects.toMatchObject(blocked);
  await expect(UserModel.bulkWrite([{ updateOne: { filter: { _id: employee._id }, update: { $set: { role: "sales" } } } }])).rejects.toMatchObject(blocked);
  await expect(UserModel.updateMany({ companyCode }, { $push: { permissions: "hr:manage" } })).rejects.toMatchObject(blocked);
  await expect(rolePermissionService.saveRolePermission(config)).rejects.toMatchObject(blocked);
  await plan("advanced");
  await rolePermissionService.saveRolePermission(config);
  await UserModel.updateOne({ _id: employee._id }, { $set: { permissions: ["hr:manage"] } });
  const rights = () => getEffectivePermissions(String(employee._id), "user", companyCode);
  expect((await rights()).has("hr:manage")).toBe(true);
  await plan("basic");
  expect(await activeRoleConfig({ companyCode, role: "user" })).toBeNull();
  await expect(rolePermissionService.deleteRolePermission(companyCode, "user")).rejects.toMatchObject(blocked);
  const basic = await rights();
  expect(basic.has("access:manage")).toBe(false);
  expect(basic.has("hr:manage")).toBe(false);
  expect(basic.has("work:manage")).toBe(true);
  expect(await getEffectivePermissions("", "teacher", companyCode)).toEqual(basic);
  await plan("complete");
  expect((await rights()).has("access:manage")).toBe(true);
  expect((await rights()).has("hr:manage")).toBe(true);
  await rolePermissionService.deleteRolePermission(companyCode, "user");
  await UserModel.deleteMany({ companyCode });
  await CompanyModel.deleteOne({ code: companyCode });
});

it("releases failed holds and rejects oversized uploads before contacting storage", async () => {
  await expect(withUploadQuota("ERP", 5e9, async () => { throw new Error("failed"); }, () => null)).rejects.toThrow("failed");
  expect((await sourceUsage("ResourceItem", "ERP")).storage).toBe(0);
  await expect(withUploadQuota("ERP", 5e9 + 1, async () => "unexpected", () => null)).rejects.toMatchObject({ code: "ERP_LIMIT" });
});

it("counts a file once including trash and blocks one excess byte", async () => {
  const file = { companyCode: "ERP", type: "file", section: "local", fileUrl: "/test/a", size: 5e9, name: "a" } as const;
  await ResourceItemModel.create(file);
  await ResourceItemModel.create({ ...file, name: "b", isDeleted: true });
  await expect(ResourceItemModel.create({ ...file, fileUrl: "/test/b", size: 1 })).rejects.toMatchObject({ code: "ERP_LIMIT" });
});
it("separates chat and creative reservations and releases failed tasks", async () => {
  const now = new Date("2026-03-02");
  const check = (kind: string) => mongoose.connection.transaction(s => reserveErpCredit("ERP", kind, 1, now, s));
  const usage = await AiUsageModel.create({ companyCode: "ERP", billingScope: "chat", kind: "chat", requestKey: "hold", units: 1, creditCost: 500, createdAt: now, expiresAt: now });
  expect(await check("chat")).toBeUndefined();
  expect(await check("image")).toBe("creative");
  await AiUsageModel.updateOne({ _id: usage._id }, { status: "released" });
  expect(await check("chat")).toBe("chat");
});
it("limits videos from the included creative wallet to 20% per month", async ({ onTestFinished }) => {
  const companyCode = "VIDEO_CAP";
  const now = new Date("2026-03-02T12:00:00Z");
  onTestFinished(async () => {
    await Promise.all([CompanyModel.deleteOne({ code: companyCode }), AiUsageModel.deleteMany({ companyCode })]);
  });
  await CompanyModel.create({ code: companyCode, name: companyCode, ownerEmail: "video@example.test", serviceSubscription: {
    ...sub, contract: { ...contract, limits: { ...contract.limits, creative: 50 } },
  } });
  const reserve = (kind: string, cost: number) => mongoose.connection.transaction(session => reserveErpCredit(companyCode, kind, cost, now, session));
  expect(await reserve("video", 10)).toBe("creative");
  await AiUsageModel.create({ companyCode, billingScope: "creative", kind: "video", requestKey: "included-video-used",
    units: 1, creditCost: 10, status: "succeeded", createdAt: now, completedAt: now, expiresAt: now });
  expect((await reserve("video", 0.01))).toBeUndefined();
  expect(await reserve("image", 1)).toBe("creative");
});
it("checks amount, extends only the existing tenant once, and holds conflicting paid orders", async () => {
  const fake = { paymentRequests: { create: async () => ({ checkoutUrl: "https://example.test/pay", accountNumber: "1", accountName: "ERP", qrCode: "qr" }) } };
  const input = { planCode: "basic" as const, payment: "year" as const, scale: seats, industryPackage: "none" as const,
    customer: { companyName: "ERP", contactName: "Admin", phone: "123456789", email: "a@example.test" } };
  const next = quoteChange(sub, { seats, revision: "first", kind: "renew", plan: "basic" }, new Date());
  const place = () => publicErpPurchaseService.create(input, "https://example.test", fake,
    { ...next, change: { companyCode: "ERP", kind: "renew", revision: "first", expiresAt: next.expiresAt } });
  const order = await place();
  const conflict = await place();
  const verify = publicErpPurchaseService.recordVerifiedPayment;
  expect((await verify(order.orderCode, 1, "00")).accepted).toBe(false);
  for (const n of [order.orderCode, order.orderCode, conflict.orderCode]) await verify(n, next.amount, "00");
  expect(await CompanyModel.countDocuments()).toBe(1);
  expect((await CompanyModel.findOne({ code: "ERP" }))?.serviceSubscription?.expiresAt).toEqual(next.expiresAt);
  expect((await PublicErpPurchaseOrderModel.findOne({ orderCode: conflict.orderCode }))?.status).toBe("paid_pending_activation");
  const active = (await CompanyModel.findOne({ code: "ERP" }))!.serviceSubscription!;
  const scheduled = quoteChange(active, { kind: "next", plan: "basic", revision: next.contract.revision,
    seats: { ...seats, employees: 6 }, included: ["gym"] }, new Date());
  const future = await publicErpPurchaseService.create({ ...input, scale: scheduled.contract.pricing!.seats }, "https://example.test", fake,
    { ...scheduled, change: { companyCode: "ERP", kind: "next", revision: next.contract.revision, expiresAt: scheduled.expiresAt } });
  await verify(future.orderCode, scheduled.amount, "00");
  expect((await CompanyModel.findOne({ code: "ERP" }))?.serviceSubscription?.contract?.limits.employees).toBe(10);
  await activateDueTerms(next.expiresAt);
  await activateDueTerms(next.expiresAt);
  expect((await CompanyModel.findOne({ code: "ERP" }))?.serviceSubscription?.contract?.limits.employees).toBe(6);
});

it("grants standard contracts directly and rejects stale or inconsistent grants", async () => {
  await CompanyModel.create({ code: "DIRECT", name: "Direct", ownerEmail: "direct@example.test" });
  const orderCount = await PublicErpPurchaseOrderModel.countDocuments();
  const input = { planCode: "advanced" as const, payment: "two-years" as const, scale: seats,
    industryPackage: "retail" as const, secondIndustryPackage: "none" as const, completeIndustryPackage: false,
    extraModules: [], expectedAmount: 28262400 };
  const assign = (selection = input, starts: string | null = null, revision: string | null = null) =>
    mongoose.connection.transaction(session => servicePlanService.assignStandard("DIRECT", selection, "admin", starts, revision, session));
  await expect(assign({ ...input, expectedAmount: 1 })).rejects.toThrow("Bảng giá");
  await expect(assign({ ...input, extraModules: ["retail-pos"] })).rejects.toThrow("Quy mô");
  const active = await assign();
  expect(active.expiresAt).toEqual(monthAt(active.startsAt, 24));
  expect(active.contract.limits).toEqual({ ...seats, storage: 25e9, chat: 1000, creative: 220 });
  const saved = await CompanyModel.findOne({ code: "DIRECT" }).lean();
  expect(saved?.serviceSubscription?.contract?.pricing?.due).toBe(28262400);
  expect(saved?.enabledModules).toEqual(expect.arrayContaining(["retail", "repair", "omni-inbox"]));
  await expect(assign()).rejects.toThrow("thay đổi");
  await expect(assign(input, active.startsAt.toISOString(), "old")).rejects.toThrow("thay đổi");
  const replaced = await assign(input, active.startsAt.toISOString(), active.contract.revision);
  expect(replaced.contract.revision).not.toBe(active.contract.revision);
  expect(await PublicErpPurchaseOrderModel.countDocuments()).toBe(orderCount);
});

it("replaces a cancelled Basic student module with the Complete education package", async () => {
  const code = "UPGRADE";
  await CompanyModel.create({ code, ownerEmail: "upgrade@example.test", name: "Upgrade",
    serviceSubscription: { ...sub, status: "cancelled", modules: ["student"],
      contract: { ...contract, pricing: { ...contract.pricing, included: ["student"] } } } });
  const receipt = await mongoose.connection.transaction(session => servicePlanService.assignStandard(code, {
    planCode: "complete", payment: "year", scale: seats, industryPackage: "education", secondIndustryPackage: "none",
    completeIndustryPackage: true, extraModules: [], expectedAmount: 22560000,
  }, "admin", startsAt.toISOString(), contract.revision, session));
  const saved = await servicePlanService.current(code);
  expect(saved).toMatchObject({
    planName: "Toàn diện", status: "active", priceVnd: 22560000,
    contract: { revision: receipt.contract.revision, pricing: { version: 11, plan: "complete", industry: "education" } },
  });
  expect(saved?.modules).toEqual(expect.arrayContaining(["student", "student-partner", "social-marketing"]));
});

it("activates a new tenant and charges exactly one operator for its first admin", async () => {
  const order = await publicErpPurchaseService.create({
    planCode: "basic", payment: "year", scale: seats, industryPackage: "retail",
    customer: { companyName: "New", contactName: "Admin", email: "fresh@example.test", phone: "0123456789" },
  }, "https://example.test", { paymentRequests: { create: async () => ({
    checkoutUrl: "https://example.test/checkout", accountName: "ERP", accountNumber: "1", qrCode: "qr",
  }) } });
  await publicErpPurchaseService.recordVerifiedPayment(order.orderCode, order.amountVnd, "00");
  const company = await CompanyModel.findOne({ ownerEmail: "fresh@example.test" });
  expect(company?.serviceSubscription?.contract?.limits).toEqual(contract.limits);
  expect(company?.enabledModules).toEqual(expect.arrayContaining(["retail", "retail-partner", "inventory", "repair"]));
  expect(await sourceUsage("User", company!.code)).toEqual({ employees: 1, operators: 1, sales: 0 });
});

it("charges the standard annual Basic price through PayOS", async () => {
  const create = vi.fn().mockResolvedValue({
    checkoutUrl: "https://example.test/checkout", accountName: "ERP", accountNumber: "1", qrCode: "qr",
  });
  const order = await publicErpPurchaseService.create({
    planCode: "basic", payment: "year", scale: seats, industryPackage: "none",
    customer: { companyName: "Demo", contactName: "Admin", email: "basic-test@example.test", phone: "0123456789" },
  }, "https://example.test", { paymentRequests: { create } });
  expect(create).toHaveBeenCalledWith(expect.objectContaining({ amount: 9_000_000 }));
  expect(order.amountVnd).toBe(9_000_000);
  const saved = await PublicErpPurchaseOrderModel.findOne({ orderCode: order.orderCode });
  expect(saved?.amountVnd).toBe(9_000_000);
  expect(saved?.contract?.pricing?.due).toBe(quote.due);
});

it("matches public registration by the exact SePay QR reference and activates only once", async () => {
  const { default: express } = await import("express");
  const { webhookRouter } = await import("../router/webhook.router");
  const { publicErpPurchaseRouter } = await import("../router/public-erp-purchase.router");
  const app = express();
  app.use(express.json());
  app.use("/webhook", webhookRouter);
  app.use("/purchase", publicErpPurchaseRouter);
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  const base = "http://127.0.0.1:" + (server.address() as { port: number }).port;
  const accountNumber = "0123456789";
  vi.stubEnv("VITE_APP_URL", "https://example.test");
  vi.stubEnv("AI_CREDIT_SEPAY_BANK_ID", "MB");
  vi.stubEnv("AI_CREDIT_SEPAY_ACCOUNT_NUMBER", accountNumber);
  vi.stubEnv("AI_CREDIT_SEPAY_ACCOUNT_NAME", "DEMO");
  vi.stubEnv("AI_CREDIT_SEPAY_API_KEY", "test-only");
  try {
    const response = await fetch(base + "/purchase", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        planCode: "basic", payment: "year", scale: seats, industryPackage: "none", acceptsNoRefund: true,
        customer: { companyName: "Demo", contactName: "Admin", email: "register@example.com", phone: "0123456789" },
      }),
    });
    const result = await response.json();
    expect(response.status, result.message).toBe(201);
    const order = result.data;
    expect(order.transferContent).toMatch(/^IGERP[A-F0-9]{12}$/);
    const qr = new URL(order.qrImage);
    expect(qr.searchParams.get("addInfo")).toBe(order.transferContent);
    expect(order.amountVnd).toBe(9_000_000);
    expect(qr.searchParams.get("amount")).toBe(String(order.amountVnd));
    expect(order.checkoutUrl).toBe("");
    expect(order.setupToken).toMatch(/^[a-f0-9]{64}$/);
    expect(order.setupToken).not.toBe(order.token);
    const initPassword = (setupToken: string, password = "demo-password-123") => fetch(base + "/purchase/" + order.orderCode + "/initial-password", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ setupToken, password }),
    });
    expect((await initPassword(order.setupToken)).status).toBe(409);
    const send = (patch = {}, auth = "Apikey test-only") => fetch(base + "/webhook/sepay/ai-credit", {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: auth },
      body: JSON.stringify({ id: 912345, transferType: "in", transferAmount: order.amountVnd, accountNumber,
        content: "MB " + order.transferContent + " FT", ...patch }),
    });
    expect((await send({}, "Apikey wrong")).status).toBe(401);
    await send({ accountNumber: "999" });
    await send({ transferAmount: order.amountVnd + 1 });
    await send({ code: "IGERP000000000000" });
    expect((await publicErpPurchaseService.recordVerifiedPayment(order.orderCode, order.amountVnd, "00")).accepted).toBe(false);
    const find = () => PublicErpPurchaseOrderModel.findOne({ orderCode: order.orderCode });
    expect((await find())?.status).toBe("pending_payment");
    expect((await send()).status).toBe(200);
    expect((await send()).status).toBe(200);
    expect(await find()).toMatchObject({ status: "activated", activatedBy: "system:sepay", sepayTransactionId: "912345" });
    expect(await CompanyModel.countDocuments({ ownerEmail: "register@example.com" })).toBe(1);
    expect((await initPassword(order.token)).status).toBe(409);
    expect((await initPassword(order.setupToken, "short")).status).toBe(400);
    const status = await publicErpPurchaseService.publicStatus(order.orderCode, order.token);
    expect(status).not.toHaveProperty("setupToken");
    expect(status).not.toHaveProperty("checkoutSetupHash");
    expect(status.accountPasswordSet).toBe(false);
    const attempts = await Promise.all([initPassword(order.setupToken), initPassword(order.setupToken)]);
    expect(attempts.map(r => r.status).sort()).toEqual([200, 409]);
    expect((await initPassword(order.setupToken, "another-password")).status).toBe(409);
    const admin = await UserModel.findOne({ email: "register@example.com" }).select("+accountSetupTokenHash password");
    expect(admin?.accountSetupTokenHash).toBeUndefined();
    expect(await (await import("bcryptjs")).compare("demo-password-123", admin!.password!)).toBe(true);
    expect((await publicErpPurchaseService.publicStatus(order.orderCode, order.token)).accountPasswordSet).toBe(true);
  } finally {
    vi.unstubAllEnvs();
    server.close();
  }
}, 45000);
