import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { randomUUID } from "node:crypto";
import { MarketingBroadcastModel } from "../models/marketing-broadcast.model";
import { CustomerModel } from "../../customer-management/models/customer.model";
import { WorkerModel } from "../../worker-management/models/worker.model";
import { Student } from "../../student-management/models/student.model";
import { processBroadcastQueue, prepareBroadcastRecipients } from "./marketing-broadcast.service";
import { broadcastRouter } from "../broadcast.router";

const mocks = vi.hoisted(() => ({ send: vi.fn(), getSmtp: vi.fn() }));
vi.mock("../../../service/company-email.service", () => ({ companyEmailService: mocks }));
vi.mock("../../../middleware/require-module", () => ({ requireModule: (source: string) => (req: any, res: any, next: any) => req.modules.includes(source) ? next() : res.status(403).json({ message: "Module disabled" }) }));
vi.mock("../../../middleware/auth", () => ({ requirePermission: (codes: string[]) => (req: any, res: any, next: any) => codes.some(code => req.permissions.includes(code)) ? next() : res.status(403).json({ message: "Permission denied" }) }));
vi.mock("../../student-management/utils/auth.util", () => ({ getAllowedOwnerIds: async () => ["owner1"], resolveOwnerFilter: async (owners: string[]) => owners }));

let db: MongoMemoryServer;
let server: ReturnType<ReturnType<typeof express>["listen"]>;
let base: string;
const body = () => ({ requestKey: randomUUID(), title: "Chào {ten}", content: "Email: {email}; ĐT: {sdt}", search: "" });
const call = async (path: string, data?: unknown, headers: Record<string, string> = {}, source = "retail") => {
  const response = await fetch(`${base}/${source}${path}`, { method: data ? "POST" : "GET", headers: { "Content-Type": "application/json", ...headers }, ...(data ? { body: JSON.stringify(data) } : {}) });
  return { status: response.status, ...(await response.json()) };
};
beforeAll(async () => {
  db = await MongoMemoryServer.create();
  await mongoose.connect(db.getUri());
  await MarketingBroadcastModel.init();
  const app = express(); app.use(express.json());
  app.use((req: any, _res, next) => { req.user = { id: "actor", companyCode: req.headers["x-company"] || "ACME", branchId: req.headers["x-branch"] || "b1" }; req.modules = req.headers["x-disabled"] ? [] : ["retail", "worker", "student"]; req.permissions = req.headers["x-readonly"] ? ["customer:read", "people:read"] : ["customer:manage", "people:manage"]; next(); });
  app.use(broadcastRouter);
  app.use((error: any, _req: any, res: any, _next: any) => res.status(500).json({ message: error.message }));
  server = app.listen(0); await new Promise<void>(resolve => server.once("listening", resolve));
  base = `http://127.0.0.1:${(server.address() as any).port}`;
}, 120000);
afterAll(async () => { if (server) await new Promise<void>(resolve => server.close(() => resolve())); await mongoose.disconnect(); await db?.stop(); });
beforeEach(async () => {
  await Promise.all([MarketingBroadcastModel.deleteMany({}), CustomerModel.deleteMany({}), WorkerModel.deleteMany({}), Student.deleteMany({})]);
  mocks.send.mockReset().mockResolvedValue({ messageId: "smtp-1" });
  mocks.getSmtp.mockReset().mockResolvedValue({ hasPassword: true });
  await CustomerModel.collection.insertMany([
    { companyCode: "ACME", branchId: "b1", name: "An", email: "an@example.com", phone: "0901", status: "active" },
    { companyCode: "ACME", branchId: "b1", name: "Bình", email: "AN@example.com", status: "active" },
    { companyCode: "ACME", branchId: "b1", name: "Thiếu email", status: "active" },
    { companyCode: "OTHER", branchId: "b1", name: "Khác công ty", email: "other@example.com", status: "active" },
    { companyCode: "ACME", branchId: "b2", name: "Khác chi nhánh", email: "branch@example.com", status: "active" },
  ].map((person, index) => ({ ...person, customerCode: `KH${index}` })));
});
describe("marketing notifications", () => {
  it("persists a schedule, skips it before the due time and sends it once across concurrent workers when due", async () => {
    const sendAt = new Date(Date.now() + 120_000).toISOString();
    const input = { ...body(), sendAt };
    const preview = await call("/preview", input);
    expect(preview.status).toBe(200);
    expect(preview.data.sendAt).toBe(sendAt);
    expect((await call("/preview", input)).data._id).toBe(preview.data._id);
    expect((await call("/preview", { ...input, sendAt: new Date(Date.now() + 240_000).toISOString() })).status).toBe(409);
    await Promise.all([call(`/${preview.data._id}/send`, {}), call(`/${preview.data._id}/send`, {})]);
    await processBroadcastQueue();
    expect(mocks.send).not.toHaveBeenCalled();
    expect((await call("")).data[0].status).toBe("queued");
    // An immediate job must not be blocked behind the future scheduled job.
    const immediate = await call("/preview", body()); await call(`/${immediate.data._id}/send`, {});
    await processBroadcastQueue();
    expect(mocks.send).toHaveBeenCalledTimes(1);
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date(new Date(sendAt).valueOf() + 1));
      await Promise.all([processBroadcastQueue(), processBroadcastQueue()]);
      expect(mocks.send).toHaveBeenCalledTimes(2);
      await processBroadcastQueue();
      expect(mocks.send).toHaveBeenCalledTimes(2);
    } finally { vi.useRealTimers(); }
    expect((await call("")).data.find((job: any) => job._id === preview.data._id).status).toBe("completed");
  });
  it("rejects invalid and past schedules and refuses confirmation after the scheduled time has passed", async () => {
    for (const sendAt of ["invalid", "2020-01-01T00:00:00Z", "2090-01-01T08:00:00", "2090-02-30T08:00:00Z"]) {
      expect((await call("/preview", { ...body(), sendAt })).status).toBe(400);
    }
    const preview = await call("/preview", { ...body(), sendAt: new Date(Date.now() + 120_000).toISOString() });
    await MarketingBroadcastModel.updateOne({ _id: preview.data._id }, { $set: { sendAt: new Date(0) } });
    expect((await call(`/${preview.data._id}/send`, {})).status).toBe(409);
    await processBroadcastQueue();
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("previews, confirms twice, sends once and records each recipient accurately", async () => {
    const input = body();
    const preview = await call("/preview", input);
    expect(preview.status).toBe(200);
    expect(preview.data.recipients).toHaveLength(3);
    expect(preview.data.recipients.filter((person: any) => person.status === "queued")).toHaveLength(1);
    expect(mocks.send).not.toHaveBeenCalled();
    const same = await call("/preview", input); expect(same.data._id).toBe(preview.data._id);
    await Promise.all([call(`/${preview.data._id}/send`, {}), call(`/${preview.data._id}/send`, {})]);
    await Promise.all([processBroadcastQueue(), processBroadcastQueue()]);
    expect(mocks.send).toHaveBeenCalledTimes(1);
    expect(mocks.send).toHaveBeenCalledWith("ACME", expect.objectContaining({ to: "an@example.com", subject: "Chào An", text: "Email: an@example.com; ĐT: 0901" }));
    const history = await call(""); expect(history.data[0].status).toBe("completed");
    expect(history.data[0].recipients.map((person: any) => person.status).sort()).toEqual(["sent", "skipped", "skipped"]);
    expect((await call("", undefined, { "x-branch": "b2" })).data).toEqual([]);
  });
  it("records SMTP failure without claiming success or resending", async () => {
    const preview = await call("/preview", body()); await call(`/${preview.data._id}/send`, {});
    mocks.send.mockRejectedValue(new Error("SMTP down"));
    await processBroadcastQueue(); await processBroadcastQueue();
    expect(mocks.send).toHaveBeenCalledTimes(1);
    const history = await call(""); expect(history.data[0].recipients[0].status).toBe("failed");
  });
  it("rejects disabled sources, missing permissions, unknown variables, missing SMTP and expired previews", async () => {
    expect((await call("/preview", body(), { "x-readonly": "1" })).status).toBe(403);
    expect((await call("/preview", body(), { "x-disabled": "1" })).status).toBe(403);
    expect((await call("/preview", { ...body(), title: "{unknown}" })).status).toBe(400);
    mocks.getSmtp.mockResolvedValueOnce(null); expect((await call("/preview", body())).status).toBe(400);
    const preview = await call("/preview", body());
    await MarketingBroadcastModel.updateOne({ _id: preview.data._id }, { $set: { expiresAt: new Date(0) } });
    expect((await call(`/${preview.data._id}/send`, {})).status).toBe(409);
    expect((await call(`/${preview.data._id}/send`, {}, { "x-branch": "b2" })).status).toBe(404);
  });
  it("marks an interrupted send as uncertain and never sends it automatically", async () => {
    const preview = await call("/preview", body());
    await MarketingBroadcastModel.collection.updateOne({ _id: new mongoose.Types.ObjectId(preview.data._id) }, { $set: { status: "sending", updatedAt: new Date(0) } });
    await processBroadcastQueue();
    expect(mocks.send).not.toHaveBeenCalled();
    const history = await call(""); expect(history.data[0].status).toBe("interrupted"); expect(history.data[0].recipients[0].status).toBe("failed");
  });
  it("rejects empty email audiences and treats HTML-looking input as plain text", async () => {
    expect((await call("/preview", { ...body(), search: "Thiếu email" })).status).toBe(400);
    const people = prepareBroadcastRecipients([{ _id: "1", name: "<script>x</script>", email: "a@example.com" }], "{ten}", "<b>{ten}</b>");
    expect(people[0].text).toBe("<b><script>x</script></b>");
  });
  it("sends worker and student emails through the same queue, keeping owner and branch boundaries", async () => {
    await WorkerModel.collection.insertMany([
      { companyCode: "ACME", branchId: "b1", fullName: "Lao động A", email: "worker@example.com", status: "active", deletedAt: null },
      { companyCode: "OTHER", branchId: "b1", fullName: "Khác công ty", email: "other@example.com", status: "active", deletedAt: null },
    ]);
    await Student.collection.insertMany([
      { ownerId: "owner1", branchId: "b1", fullName: "Học viên A", email: "student@example.com" },
      { ownerId: "owner2", branchId: "b1", fullName: "Khác chủ", email: "other@example.com" },
      { ownerId: "owner1", branchId: "b2", fullName: "Khác chi nhánh", email: "branch@example.com" },
    ]);
    for (const source of ["worker", "student"]) {
      const preview = await call("/preview", body(), {}, source);
      expect(preview.status).toBe(200); expect(preview.data.recipients).toHaveLength(1);
      await call(`/${preview.data._id}/send`, {}, {}, source);
      await processBroadcastQueue();
    }
    expect(mocks.send.mock.calls.map(call => call[1].to)).toEqual(["worker@example.com", "student@example.com"]);
  });
  it("escapes literal search syntax and rejects oversized audiences without truncating", async () => {
    expect((await call("/preview", { ...body(), search: ".*" })).status).toBe(400);
    await CustomerModel.collection.insertMany(Array.from({ length: 501 }, (_, index) => ({ companyCode: "ACME", branchId: "b1", name: `Khách ${index}`, email: `${index}@example.com`, status: "active", customerCode: `LOAD${index}` })));
    expect((await call("/preview", body())).status).toBe(400);
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("filters student debt and renders the original business variables in Vietnamese", async () => {
    await Student.collection.insertMany([
      { ownerId: "owner1", branchId: "b1", fullName: "Học viên nợ", email: "debt@example.com", fee: "2.000.000", paidAmount: 500000, rank: "B", examDate: "2026-12-24", status: ["Đang học"] },
      { ownerId: "owner1", branchId: "b1", fullName: "Đã đóng", email: "paid@example.com", fee: "2.000.000", paidAmount: 2000000, status: ["Đang học"] },
    ]);
    const payload = { ...body(), group: "debt", content: "{hang} - {ngaythi} - {sotien}" };
    const preview = await call("/preview", payload, {}, "student");
    expect(preview.status).toBe(200); expect(preview.data.recipients).toHaveLength(1);
    expect(preview.data.recipients[0].text).toContain("B - 24/12/2026 - 1.500.000");
    const count = await call("/audience?group=debt", undefined, {}, "student");
    expect(count.data).toEqual({ total: 1, sendable: 1, skipped: 0 });
    expect((await call("/preview", { ...payload, group: "all" }, {}, "student")).status).toBe(409);
    expect((await call("/preview", { ...body(), group: "seasonal" }, {}, "student")).status).toBe(400);
  });
  it("counts and previews only the selected worker type", async () => {
    await WorkerModel.collection.insertMany([
      { companyCode: "ACME", branchId: "b1", fullName: "Thời vụ", email: "seasonal@example.com", laborType: "seasonal", status: "active", deletedAt: null },
      { companyCode: "ACME", branchId: "b1", fullName: "Chính thức", email: "official@example.com", laborType: "official", status: "active", deletedAt: null },
    ]);
    const count = await call("/audience?group=seasonal", undefined, {}, "worker");
    expect(count.data).toEqual({ total: 1, sendable: 1, skipped: 0 });
    const preview = await call("/preview", { ...body(), group: "seasonal", content: "{ten}: {loai}" }, {}, "worker");
    expect(preview.data.recipients[0].text).toBe("Thời vụ: Thời vụ");
  });
});
