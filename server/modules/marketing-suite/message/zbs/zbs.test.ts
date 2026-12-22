import mongoose from "mongoose";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MongoMemoryServer } from "mongodb-memory-server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { CompanyModel } from "../../../../model/company.model";
import { UserModel } from "../../../../model/user.model";
import { SocialIntegrationModel } from "../../shared/model/social-integration.model";
import { ZaloConversationModel } from "../model/zalo-messenger.model";
import { CRMTicketModel } from "../model/crm-ticket.model";
import { ZbsBatchModel, ZbsOaLockModel, ZbsReceiptModel, ZbsTemplateModel } from "./model";
import { buildZbsRows, normalizeZbsPhone, validateMapping } from "./core";
import { normalizeZbsTemplate, sendZbsRow } from "./provider";
import { confirmZbsBatch, createZbsDraft, deleteZbsBatch, getZbsBatch, publicBatch, syncZbsTemplates } from "./service";
import { processNextZbsMessage, startZbsWorker } from "./worker";
import { reconcileNextZbsBatch, reconcileZbsBatch } from "./receipts";
import { countZbsRows, readableZbsReason, zbsResultLabel } from "../../../../../shared/marketing-suite/zbs";
import express from "express";
import type { AddressInfo } from "node:net";
import { zbsRouter } from "./router";
const nativeFetch = globalThis.fetch;
import { receiveZbsReceipt } from "./webhook";
import { processZbsTemplateStatusWebhook } from "./template-status-sync";
import { getEffectivePermissions } from "../../../../middleware/auth";

vi.mock("../service/zalo-messenger.service", () => ({ zaloMessengerService: { getAccessTokenByOAId: vi.fn(async () => "test-token") } }));
vi.mock("../../../../middleware/auth", () => ({ getEffectivePermissions: vi.fn(async () => new Set(["omni-inbox:manage"])) }));
vi.mock("../../shared/access", () => ({ companyModuleEnabled: vi.fn(async () => true) }));
vi.mock("../../../../security/account-access", () => ({ assertAccountUsable: vi.fn() }));
const raw = { templateId: "123", templateName: "Báo giá", status: "ENABLE", price_uid: "200", price_sdt: "300",
  listParams: [{ name: "ten", require: true, type: "STRING", maxLength: 100 }, { name: "ma", require: true, type: "STRING", maxLength: 50 }],
  listButtons: [], previewUrl: "https://account.zalo.cloud/znspreview/example" };
const template = normalizeZbsTemplate(raw);
const mapping = { ten: { source: "lead" as const, key: "customerName" }, ma: { source: "answer" as const, key: "ma_yeu_cau" } };
const oaId = "123456789";
let mongo: MongoMemoryServer;
let userId: string;
let leadId: string;
const provider = vi.fn<typeof fetch>();
it("explains common ZBS phone permission and recipient rejections", () => {
  expect(readableZbsReason("Zalo từ chối yêu cầu (mã -1351). Kiểm tra quyền OA, mẫu, dữ liệu, số dư và hạn mức."))
    .toBe("Zalo đang chặn quyền gửi SĐT của OA. Kiểm tra cảnh báo vi phạm hoặc liên hệ Zalo. (mã -1351)");
  expect(readableZbsReason("Zalo từ chối yêu cầu (mã -141). Kiểm tra quyền OA, mẫu, dữ liệu, số dư và hạn mức."))
    .toBe("Người nhận đã từ chối nhận tin qua SĐT từ OA này. (mã -141)");
});
beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await Promise.all([ZbsBatchModel.init(), ZbsTemplateModel.init(), ZbsReceiptModel.init(), ZbsOaLockModel.init()]);
}, 60000);
afterAll(async () => { await mongoose.disconnect(); await mongo?.stop(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
beforeEach(async () => {
  await Promise.all(Object.values(mongoose.connection.collections).map(collection => collection.deleteMany({})));
  vi.stubEnv("ZALO_APP_ID", "456");
  vi.stubEnv("ZALO_APP_SECRET", "global-test-secret");
  provider.mockReset(); vi.stubGlobal("fetch", provider);
  vi.mocked(getEffectivePermissions).mockResolvedValue(new Set(["omni-inbox:manage"]));
  provider.mockImplementation(async (url) => {
    const path = String(url);
    return Response.json(path.includes("/template/info") ? { error: 0, data: raw } : path.includes("/template/all") ? { error: 0, data: [{ templateId: "123" }], metadata: { total: 1 } } : { error: 0, data: { message_id: "msg-1" } });
  });
  userId = String(new mongoose.Types.ObjectId());
  await CompanyModel.collection.insertOne({ code: "ACME", serviceSubscription: {
    status: "active", expiresAt: new Date(Date.now() + 3600000), contract: { pricing: { plan: "advanced" } },
  } });
  await UserModel.collection.insertOne({ _id: new mongoose.Types.ObjectId(userId), companyCode: "ACME", role: "admin", email: "test@example.test" });
  await SocialIntegrationModel.collection.insertOne({ companyCode: "ACME", platform: "Zalo", username: oaId, isConnected: true, isMock: false });
  const conversation = await ZaloConversationModel.collection.insertOne({ oaId, recipientId: "0012345678901234567" });
  const lead = await CRMTicketModel.create({ companyCode: "ACME", customerName: "Khách A", phone: "0912345678", sourcePlatform: "zalo", sourceAccountId: oaId, sourceConversationId: String(conversation.insertedId), answers: { ma_yeu_cau: "BG001" } });
  leadId = String(lead._id);
});
const draft = (extra = {}) => createZbsDraft("ACME", userId, { name: "Đợt gửi", oaId, templateId: "123", method: "uid", leadIds: [leadId], mapping, ...extra });

it("pauses a confirmed batch before contacting Zalo after downgrade", async () => {
  const preview = await draft();
  await confirmZbsBatch("ACME", userId, preview.id);
  await CompanyModel.collection.updateOne({ code: "ACME" }, { $set: { "serviceSubscription.contract.pricing.plan": "basic" } });
  provider.mockClear();
  await processNextZbsMessage();
  expect(provider).not.toHaveBeenCalled();
  expect(await ZbsBatchModel.findById(preview.id).lean()).toMatchObject({ status: "paused", rows: [{ status: "pending" }] });
});

it("marks an idle sender healthy only after it can poll the Mongo outbox, without calling Zalo", async () => {
  const directory = await mkdtemp(join(tmpdir(), "zbs-poll-health-"));
  const heartbeat = join(directory, "heartbeat");
  vi.stubEnv("ZBS_WORKER_HEARTBEAT_FILE", heartbeat);
  const stop = startZbsWorker();
  try {
    await vi.waitFor(async () => expect(Number(await readFile(heartbeat, "utf8"))).toBeGreaterThan(Date.now() - 10000));
    expect(provider).not.toHaveBeenCalled();
  } finally {
    await stop();
    vi.stubEnv("ZBS_WORKER_HEARTBEAT_FILE", "");
    await rm(heartbeat, { force: true });
    await rm(directory, { recursive: true });
  }
});

describe("ZBS recipients and mapping", () => {
  it("normalizes Vietnamese numbers and preserves UID strings scoped to OA", () => {
    expect(normalizeZbsPhone("+84 912 345 678")).toBe("84912345678");
    expect(normalizeZbsPhone("0912.345.678")).toBe("84912345678");
    expect(normalizeZbsPhone("abc0912345678")).toBe("");
    const leads = [{ id: "a", customerName: "A", answers: { ma_yeu_cau: "BG" }, phone: "0912345678", zaloIdentity: { oaId, uid: "00123" } }];
    expect(buildZbsRows(template, "uid", mapping, leads, oaId)[0]).toMatchObject({ recipient: "00123", status: "pending" });
    expect(buildZbsRows(template, "uid", mapping, leads, "another")[0].status).toBe("blocked");
    expect(buildZbsRows(template, "phone", mapping, leads, oaId)[0].recipient).toBe("84912345678");
  });
  it("blocks missing data and duplicate recipients without letting an invalid duplicate consume the valid one", () => {
    const rows = buildZbsRows(template, "phone", mapping, [
      { id: "a", customerName: "A", phone: "0912345678" },
      { id: "b", customerName: "B", phone: "0912345678", answers: { ma_yeu_cau: "BG" } },
      { id: "c", customerName: "C", phone: "+84912345678", answers: { ma_yeu_cau: "BG" } },
    ], oaId);
    expect(rows.map(r => r.status)).toEqual(["blocked", "pending", "blocked"]);
    expect(rows[2].reason).toContain("Trùng");
    expect(() => validateMapping({ ten: { source: "lead", key: "companyCode" } }, template.params)).toThrow();
    expect(normalizeZbsTemplate({ ...raw, price_uid: undefined }).uidSupported).toBe(false);
  });
});
it("syncs templates from the provider and preserves approved mapping", async () => {
  await syncZbsTemplates("ACME", oaId);
  await ZbsTemplateModel.updateOne({ templateId: "123" }, { $set: { mapping } });
  await syncZbsTemplates("ACME", oaId);
  expect((await ZbsTemplateModel.findOne().lean())?.mapping).toEqual(mapping);
});
it("polls a reviewed template with backoff and stops after Zalo returns REJECT or ENABLE", async () => {
  let actualStatus = "PENDING_REVIEW";
  provider.mockImplementation(async () => Response.json({ error: 0, data: { ...raw, status: actualStatus } }));
  await ZbsTemplateModel.create({ ...template, companyCode: "ACME", oaId, appId: "456", mapping, syncedAt: new Date() });
  const event = { companyCode: "ACME", oaId, appId: "456", templateId: "123", newStatus: "PENDING_REVIEW" as const, timestamp: "1000000" };
  const firstPollAt = 1_000_000;
  const pending = await processZbsTemplateStatusWebhook(event, firstPollAt);
  expect(pending).toMatchObject({ rescheduleAt: new Date(firstPollAt + 60_000), payload: { pollCount: 1 } });
  expect((await ZbsTemplateModel.findOne({ templateId: "123" }).lean())?.mapping).toEqual(mapping);

  actualStatus = "REJECT";
  expect(await processZbsTemplateStatusWebhook(pending!.payload, firstPollAt + 60_000)).toBeNull();
  expect((await ZbsTemplateModel.findOne({ templateId: "123" }).lean())?.status).toBe("REJECT");

  actualStatus = "ENABLE";
  expect(await processZbsTemplateStatusWebhook({ ...event, timestamp: "2000000" }, firstPollAt + 120_000)).toBeNull();
  expect((await ZbsTemplateModel.findOne({ templateId: "123" }).lean())?.status).toBe("ENABLE");
});
it("automatically refreshes multiple templates, caches successful sync and discovers newly approved templates", async () => {
  let added = false;
  provider.mockImplementation(async url => {
    const path = String(url);
    if (path.includes("/template/all")) return Response.json({ error: 0, data: [{ templateId: "123" }, ...(added ? [{ templateId: "456" }] : [])], metadata: { total: added ? 2 : 1 } });
    return Response.json({ error: 0, data: path.includes("template_id=456") ? { ...raw, templateId: "456", templateName: "Nhắc thanh toán" } : raw });
  });
  await Promise.all([syncZbsTemplates("ACME", oaId, false), syncZbsTemplates("ACME", oaId, false)]);
  expect(provider).toHaveBeenCalledTimes(2);
  await ZbsTemplateModel.updateOne({ templateId: "123" }, { $set: { mapping } });
  provider.mockClear();
  expect(await syncZbsTemplates("ACME", oaId, false)).toHaveLength(1);
  expect(provider).not.toHaveBeenCalled();
  added = true;
  await ZbsOaLockModel.updateMany({ _id: /^templates:/ }, { $set: { nextAt: new Date(0) } });
  const templates = await syncZbsTemplates("ACME", oaId, false);
  expect(templates.map(t => t.templateId).sort()).toEqual(["123", "456"]);
  expect(templates.find(t => t.templateId === "123")?.mapping).toEqual(mapping);
  const preview = await draft({ templateId: "456" });
  expect(preview).toMatchObject({ templateId: "456", templateName: "Nhắc thanh toán" });
  await confirmZbsBatch("ACME", userId, preview.id);
  provider.mockImplementation(async url => Response.json(String(url).includes("/template/info") ? { error: 0, data: { ...raw, templateId: "456", templateName: "Nhắc thanh toán" } } : { error: 0, data: { message_id: "selected-template-message" } }));
  await processNextZbsMessage();
  const send = provider.mock.calls.find(([url]) => String(url).includes("/message/template"));
  expect(JSON.parse(String(send?.[1]?.body))).toMatchObject({ template_id: "456" });
  const phonePreview = await draft({ templateId: "456", method: "phone" });
  await confirmZbsBatch("ACME", userId, phonePreview.id);
  await ZbsOaLockModel.updateOne({ _id: `456:${oaId}` }, { $set: { nextAt: new Date(0), until: new Date(0) } });
  provider.mockClear();
  await processNextZbsMessage();
  const phoneSend = provider.mock.calls.find(([url]) => String(url).includes("/message/template"));
  const phoneBody = JSON.parse(String(phoneSend?.[1]?.body));
  expect(phoneBody).toMatchObject({ template_id: "456", phone: "84912345678" });
  expect(phoneBody).not.toHaveProperty("user_id");
});
it("fetches all OA template pages and keeps a visible summary when one detail request fails", async () => {
  provider.mockImplementation(async url => {
    const parsed = new URL(String(url));
    if (parsed.pathname === "/template/all") {
      expect(parsed.searchParams.get("filterPreset")).toBe("0");
      const offset = Number(parsed.searchParams.get("offset"));
      return Response.json({ error: 0, data: Array.from({ length: offset === 0 ? 100 : 2 }, (_, index) => ({ templateId: String(offset + index + 1) })), metadata: { total: 102 } });
    }
    return Response.json({ error: 0, data: { ...raw, templateId: parsed.searchParams.get("template_id") } });
  });
  expect(await syncZbsTemplates("ACME", oaId)).toHaveLength(102);
  expect(provider.mock.calls.some(([url]) => String(url).includes("offset=100"))).toBe(true);
  provider.mockImplementation(async url => {
    if (String(url).includes("/template/all")) return Response.json({ error: 0, data: [{ templateId: "1", status: "DISABLE" }, { templateId: "2", templateName: "Mẫu chưa tải chi tiết", status: "ENABLE" }], metadata: { total: 2 } });
    if (String(url).includes("template_id=2")) throw new Error("provider unavailable");
    return Response.json({ error: 0, data: { ...raw, templateId: "1", status: "DISABLE" } });
  });
  const partial = await syncZbsTemplates("ACME", oaId);
  expect(partial.find(item => item.templateId === "2")).toMatchObject({ name: "Mẫu chưa tải chi tiết", status: "ENABLE", uidSupported: false, phoneSupported: false, detailsError: expect.stringContaining("Chưa tải được") });
  expect(await ZbsTemplateModel.countDocuments({ status: "UNAVAILABLE" })).toBe(100);
  const lock = await ZbsOaLockModel.findOne({ _id: /^templates:/ }).lean();
  expect(lock?.until?.getTime()).toBe(0);
}, 15000);
it("discovers existing OA templates outside the current App and isolates detail permission failures", async () => {
  provider.mockImplementation(async url => {
    const parsed = new URL(String(url));
    if (parsed.pathname === "/template/all") return Response.json({ error: 0, data: parsed.searchParams.get("filterPreset") === "0" ? [
      { templateId: "123", templateName: "Mẫu có sẵn", status: "ENABLE" },
      { templateId: "456", templateName: "Mẫu cần cấp quyền", status: "ENABLE" },
    ] : [], metadata: { total: 2 } });
    if (parsed.searchParams.get("template_id") === "456") return Response.json({ error: -117 });
    return Response.json({ error: 0, data: raw });
  });
  const result = await syncZbsTemplates("ACME", oaId);
  expect(result).toHaveLength(2);
  expect(result.find(item => item.templateId === "123")?.uidSupported).toBe(true);
  expect(result.find(item => item.templateId === "456")).toMatchObject({ name: "Mẫu cần cấp quyền", uidSupported: false, phoneSupported: false, detailsError: expect.stringContaining("mã -117") });
  await expect(draft({ templateId: "456" })).rejects.toThrow("mã -117");
  expect(await ZbsBatchModel.countDocuments()).toBe(0);
  // If the list itself fails, retain the successful cached list rather than marking it empty.
  provider.mockResolvedValue(Response.json({ error: -223 }));
  await expect(syncZbsTemplates("ACME", oaId)).rejects.toThrow("Bật quyền đọc Message Template");
  expect(await ZbsTemplateModel.countDocuments()).toBe(2);
  await ZbsTemplateModel.updateOne({ templateId: "456" }, { $set: { mapping } });
  provider.mockImplementation(async url => Response.json(String(url).includes("/template/all") ? { error: 0, data: [{ templateId: "456" }], metadata: { total: 1 } }
    : { error: 0, data: { ...raw, templateId: "456", templateName: "Mẫu đã cấp quyền" } }));
  const retried = await syncZbsTemplates("ACME", oaId);
  expect(retried.find(item => item.templateId === "456")).toMatchObject({ detailsError: "", uidSupported: true, phoneSupported: true, mapping });
});
it("bounds parallel detail reads while loading more than one template at a time", async () => {
  let active = 0; let peak = 0;
  provider.mockImplementation(async url => {
    const parsed = new URL(String(url));
    if (parsed.pathname === "/template/all") return Response.json({ error: 0, data: Array.from({ length: 9 }, (_, index) => ({ templateId: String(index + 1) })), metadata: { total: 9 } });
    active++; peak = Math.max(peak, active);
    await new Promise(resolve => setTimeout(resolve, 10));
    active--;
    return Response.json({ error: 0, data: { ...raw, templateId: parsed.searchParams.get("template_id") } });
  });
  expect(await syncZbsTemplates("ACME", oaId)).toHaveLength(9);
  expect(peak).toBeGreaterThan(1);
  expect(peak).toBeLessThanOrEqual(4);
});
it("previews immutable Lead values, confirms once, dispatches one UID message and receives read/delivery events", async () => {
  const preview = await draft();
  expect(preview.rows[0]).toMatchObject({ recipient: "0012345678901234567", data: { ten: "Khách A", ma: "BG001" } });
  expect(preview.estimatedCost).toBe(200);
  await CRMTicketModel.updateOne({ _id: leadId }, { $set: { customerName: "Tên đổi sau xem trước" } });
  await Promise.all([confirmZbsBatch("ACME", userId, preview.id), confirmZbsBatch("ACME", userId, preview.id)]);
  provider.mockClear();
  await Promise.all([processNextZbsMessage(), processNextZbsMessage()]);
  const sends = provider.mock.calls.filter(([url]) => String(url).includes("/message/template"));
  expect(sends).toHaveLength(1);
  expect(JSON.parse(String(sends[0][1]?.body))).toEqual({ template_id: "123", user_id: "0012345678901234567", template_data: { ten: "Khách A", ma: "BG001" } });
  let batch = await getZbsBatch("ACME", preview.id);
  expect(batch.rows[0].status).toBe("accepted");
  const event = { app_id: "456", sender: { id: oaId }, recipient: { id: "0012345678901234567" }, event_name: "user_seen_message", timestamp: "1795840000000", message: { msg_ids: ["msg-1"] } };
  await receiveZbsReceipt(event);
  await receiveZbsReceipt(event);
  await receiveZbsReceipt({ ...event, event_name: "user_received_message", message: { msg_id: "msg-1" } });
  batch = await getZbsBatch("ACME", preview.id);
  expect(batch.rows[0].status).toBe("read");
  expect(await ZbsReceiptModel.countDocuments()).toBe(2);
  expect(publicBatch(batch)).not.toHaveProperty("createdBy");
});
it("never falls back to phone or retries an ambiguous send, including worker recovery", async () => {
  const preview = await draft(); await confirmZbsBatch("ACME", userId, preview.id);
  provider.mockImplementation(async url => { if (String(url).includes("/template/info")) return Response.json({ error: 0, data: raw }); throw new Error("timeout"); });
  await processNextZbsMessage();
  expect((await getZbsBatch("ACME", preview.id)).rows[0].status).toBe("unknown");
  await processNextZbsMessage();
  expect(provider.mock.calls.filter(([url]) => String(url).includes("/message/template"))).toHaveLength(1);
  await ZbsBatchModel.updateOne({ _id: preview.id }, { $set: { status: "running", "rows.0.status": "sending", leaseUntil: new Date(0) } });
  await ZbsOaLockModel.updateMany({}, { $set: { until: new Date(0), nextAt: new Date(0) } });
  await processNextZbsMessage();
  expect((await getZbsBatch("ACME", preview.id)).rows[0].status).toBe("unknown");
  expect(provider.mock.calls.filter(([url]) => String(url).includes("/message/template"))).toHaveLength(1);
});
it("isolates companies and rejects mismatched templates, expired drafts and unsupported development mode", async () => {
  await expect(createZbsDraft("OTHER", userId, { name: "x", oaId, templateId: "123", method: "uid", leadIds: [leadId], mapping })).rejects.toThrow();
  const preview = await draft();
  await expect(getZbsBatch("OTHER", preview.id)).rejects.toThrow();
  provider.mockResolvedValue(Response.json({ error: 0, data: { ...raw, status: "DISABLE" } }));
  await expect(confirmZbsBatch("ACME", userId, preview.id)).rejects.toThrow("thay đổi");
  await ZbsBatchModel.updateOne({ _id: preview.id }, { $set: { expiresAt: new Date(0) } });
  await expect(confirmZbsBatch("ACME", userId, preview.id)).rejects.toThrow("hết hạn");
  await expect(draft({ test: true, development: true })).rejects.toThrow("Development");
});
it("sends phone development payload separately and uses its tracking receipt without cross-OA updates", async () => {
  const preview = await draft({ method: "phone", test: true, development: true });
  const response = await sendZbsRow("ACME", oaId, "123", preview.rows[0], true);
  expect(response.error).toBe(0);
  const call = provider.mock.calls.at(-1)!;
  expect(JSON.parse(String(call[1]?.body))).toMatchObject({ phone: "84912345678", mode: "development", tracking_id: preview.rows[0].trackingId });
  await ZbsBatchModel.updateOne({ _id: preview.id }, { $set: { status: "completed", "rows.0.status": "unknown" } });
  const event = { app_id: "456", sender: { id: "99999" }, recipient: { id: "84912345678" }, event_name: "user_received_message", message: { msg_id: "phone-1", tracking_id: preview.rows[0].trackingId, delivery_time: "1795840000000" }, timestamp: "1795840001000" };
  await receiveZbsReceipt(event, "ZNS"); expect((await getZbsBatch("ACME", preview.id)).rows[0].status).toBe("unknown");
  await receiveZbsReceipt({ ...event, sender: { id: oaId } }, "ZNS");
  expect((await getZbsBatch("ACME", preview.id)).rows[0]).toMatchObject({ status: "delivered", deliveredAt: new Date(1795840000000).toISOString() });
});
it("retains receipts that arrive before the provider response and never downgrades delivery", async () => {
  const preview = await draft({ method: "phone" }); await confirmZbsBatch("ACME", userId, preview.id);
  provider.mockImplementation(async url => {
    if (String(url).includes("/template/info")) return Response.json({ error: 0, data: raw });
    await receiveZbsReceipt({ app_id: "456", sender: { id: oaId }, recipient: { id: "84912345678" }, event_name: "user_received_message", timestamp: "1795840000000",
      message: { msg_id: "early-1", tracking_id: preview.rows[0].trackingId, delivery_time: "1795840000000" } }, "ZNS");
    return Response.json({ error: 0, data: { msg_id: "early-1" } });
  });
  await processNextZbsMessage();
  expect((await getZbsBatch("ACME", preview.id)).rows[0]).toMatchObject({ status: "delivered", messageId: "early-1" });
});
it("pauses pending sends when permissions are revoked and makes no send request", async () => {
  const preview = await draft(); await confirmZbsBatch("ACME", userId, preview.id);
  vi.mocked(getEffectivePermissions).mockResolvedValue(new Set(["omni-inbox:read"]));
  provider.mockClear(); await processNextZbsMessage();
  expect((await getZbsBatch("ACME", preview.id)).status).toBe("paused");
  expect(provider).not.toHaveBeenCalled();
});
it("pauses the remaining recipients after a provider balance rejection", async () => {
  const other = await CRMTicketModel.create({ companyCode: "ACME", customerName: "B", phone: "0987654321", answers: { ma_yeu_cau: "BG2" } });
  const preview = await draft({ method: "phone", leadIds: [leadId, String(other._id)] });
  await confirmZbsBatch("ACME", userId, preview.id);
  provider.mockImplementation(async url => Response.json(String(url).includes("/template/info") ? { error: 0, data: raw } : { error: -137 }));
  await processNextZbsMessage();
  const result = await getZbsBatch("ACME", preview.id);
  expect(result.status).toBe("paused");
  expect(result.rows.map(row => row.status)).toEqual(["failed", "pending"]);
  await processNextZbsMessage();
  expect(provider.mock.calls.filter(([url]) => String(url).includes("/message/template"))).toHaveLength(1);
});

it("automatically reconciles completed phone batches, observes cooldown and never sends the message again", async () => {
  const preview = await draft({ method: "phone" });
  await ZbsBatchModel.updateOne({ _id: preview.id }, { $set: { status: "completed", "rows.0.status": "accepted", "rows.0.messageId": "status-message" } });
  let delivered = false;
  provider.mockClear();
  provider.mockImplementation(async () => Response.json({ error: 0, data: { status: delivered ? 1 : 0, delivery_time: "1764471600000" } }));
  await reconcileNextZbsBatch();
  expect((await getZbsBatch("ACME", preview.id)).rows[0].status).toBe("accepted");
  delivered = true;
  await reconcileZbsBatch("ACME", preview.id);
  expect(provider).toHaveBeenCalledTimes(1);
  await ZbsBatchModel.updateOne({ _id: preview.id }, { $unset: { nextStatusCheckAt: 1 } });
  await reconcileNextZbsBatch();
  const current = await getZbsBatch("ACME", preview.id);
  expect(current.rows[0]).toMatchObject({ status: "delivered", deliveredAt: new Date(1764471600000).toISOString() });
  expect(zbsResultLabel(current.status, countZbsRows(current.rows))).toBe("Đã gửi tất cả");
  expect(provider.mock.calls.every(([url, options]) => String(url).includes("/message/status?") && options?.method === "GET")).toBe(true);
});
it("keeps accepted status on reconciliation failure and records why delivery cannot be refreshed", async () => {
  const preview = await draft({ method: "phone" });
  await ZbsBatchModel.updateOne({ _id: preview.id }, { $set: { status: "completed", "rows.0.status": "accepted", "rows.0.messageId": "status-message" } });
  provider.mockResolvedValue(Response.json({ error: -124 }));
  await reconcileZbsBatch("ACME", preview.id);
  const current = await getZbsBatch("ACME", preview.id);
  expect(current.rows[0].status).toBe("accepted");
  expect(current.statusSyncError).toContain("Token OA");
  expect(zbsResultLabel(current.status, countZbsRows(current.rows))).toBe("Đã gửi, chờ xác nhận giao");
  await receiveZbsReceipt({ app_id: current.appId, sender: { id: oaId }, recipient: { id: current.rows[0].recipient },
    event_name: "user_received_message", timestamp: "1764471000000", message: { msg_id: "status-message", delivery_time: "1764471600000" } }, "ZNS");
  expect(await getZbsBatch("ACME", preview.id)).toMatchObject({ statusSyncError: "", rows: [expect.objectContaining({ status: "delivered" })] });
});
it("shows a specific administrator-test error instead of a generic balance hint", async () => {
  const preview = await draft({ method: "phone", test: true, development: true });
  await confirmZbsBatch("ACME", userId, preview.id);
  provider.mockImplementation(async url => Response.json(String(url).includes("/template/info") ? { error: 0, data: raw } : { error: -127 }));
  await processNextZbsMessage();
  const current = publicBatch(await getZbsBatch("ACME", preview.id));
  expect(current.rows[0]).toMatchObject({ status: "failed", reason: expect.stringContaining("quản trị viên") });
  expect(zbsResultLabel(current.status, countZbsRows(current.rows))).toBe("Gửi thất bại");
});
it("archives only inactive sessions in the owning company, retains audit data, and cannot confirm an archived draft", async () => {
  const preview = await draft();
  await expect(deleteZbsBatch("OTHER", userId, preview.id)).rejects.toMatchObject({ statusCode: 404 });
  await deleteZbsBatch("ACME", userId, preview.id);
  expect(await ZbsBatchModel.findById(preview.id).lean()).toMatchObject({ deletedBy: userId });
  await expect(getZbsBatch("ACME", preview.id)).rejects.toMatchObject({ statusCode: 404 });
  await expect(confirmZbsBatch("ACME", userId, preview.id)).rejects.toMatchObject({ statusCode: 404 });
  const active = await draft();
  await confirmZbsBatch("ACME", userId, active.id);
  await expect(deleteZbsBatch("ACME", userId, active.id)).rejects.toMatchObject({ statusCode: 409 });
  await ZbsBatchModel.updateOne({ _id: active.id }, { $set: { status: "cancelled", "rows.0.status": "sending" } });
  await expect(deleteZbsBatch("ACME", userId, active.id)).rejects.toMatchObject({ statusCode: 409 });
});
it("returns consistent accepted/failure counts and helpful legacy errors in the history API, and hides deleted sessions", async () => {
  const preview = await draft();
  await ZbsBatchModel.updateOne({ _id: preview.id }, { $set: { status: "completed", "rows.0.status": "failed", "rows.0.reason": "Zalo từ chối yêu cầu (mã -127). Kiểm tra quyền OA, mẫu, dữ liệu, số dư và hạn mức." } });
  const app = express(); app.use(express.json());
  app.use((req, _res, next) => { (req as any).user = { id: userId, companyCode: "ACME" }; next(); });
  app.use(zbsRouter);
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  try {
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const listed = await (await nativeFetch(`${url}/batches`)).json();
    expect(listed.data[0]).toMatchObject({ id: preview.id, delivered: 0, counts: { failed: 1 }, issues: [expect.stringContaining("quản trị viên")] });
    expect((await nativeFetch(`${url}/batches/${preview.id}`, { method: "DELETE" })).status).toBe(200);
    expect((await (await nativeFetch(`${url}/batches`)).json()).data).toHaveLength(0);
    expect((await nativeFetch(`${url}/batches/${preview.id}`)).status).toBe(404);
  } finally { await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }
});

it("bounds status lookups and rotates through rows instead of starving messages beyond the first five", async () => {
  const preview = await draft({ method: "phone" });
  const rows = Array.from({ length: 6 }, (_, index) => ({ ...preview.rows[0], id: `row-${index}`, messageId: `message-${index}`, status: "accepted" }));
  await ZbsBatchModel.updateOne({ _id: preview.id }, { $set: { status: "completed", rows } });
  provider.mockClear(); provider.mockImplementation(async () => Response.json({ error: 0, data: { status: 0 } }));
  await reconcileZbsBatch("ACME", preview.id);
  expect(provider).toHaveBeenCalledTimes(5);
  await ZbsBatchModel.updateOne({ _id: preview.id }, { $unset: { nextStatusCheckAt: 1 } });
  await reconcileZbsBatch("ACME", preview.id);
  expect(String(provider.mock.calls[5][0])).toContain("message_id=message-5");
});
it("does not fabricate phone delivery time from the webhook timestamp and normalizes the phone identity", async () => {
  const preview = await draft({ method: "phone" });
  const appId = (await getZbsBatch("ACME", preview.id)).appId;
  await ZbsBatchModel.updateOne({ _id: preview.id }, { $set: { status: "completed", "rows.0.status": "accepted", "rows.0.messageId": "phone-message" } });
  const body = { app_id: appId, sender: { id: oaId }, recipient: { id: "0912345678" }, event_name: "user_received_message", timestamp: "1764471000000", message: { msg_id: "phone-message" } };
  await receiveZbsReceipt(body, "ZNS");
  expect((await getZbsBatch("ACME", preview.id)).rows[0].status).toBe("accepted");
  await receiveZbsReceipt({ ...body, message: { ...body.message, delivery_time: "1764471600000" } }, "ZNS");
  expect((await getZbsBatch("ACME", preview.id)).rows[0]).toMatchObject({ status: "delivered", deliveredAt: new Date(1764471600000).toISOString() });
});
