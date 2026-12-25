import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { creationFailure, readCreation, startCreation } from "./campaign-creation-job";

let mongo: MongoMemoryServer;
const owner = { companyCode: "A", userId: "u" };
beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
}, 60000);
afterAll(async () => { await mongoose.disconnect(); await mongo?.stop(); });

it("claims concurrent requests once, scopes progress to the owner and returns the original result", async () => {
  const id = randomUUID();
  let finish!: () => void;
  const gate = new Promise<void>(resolve => { finish = resolve; });
  const create = vi.fn(async (report: (message: string) => Promise<void>) => {
    await report("Bài 1–10");
    await gate;
    return { campaignId: "c1", onlineDevices: 1 };
  });
  const start = () => startCreation(owner, id, { sourceBrief: "private" }, create);
  expect(await Promise.all([start(), start()])).toEqual([true, true]);
  await vi.waitFor(async () => expect(await readCreation(owner, id)).toMatchObject({ state: "running", message: "Bài 1–10" }));
  expect(await readCreation({ ...owner, companyCode: "B" }, id)).toBeNull();
  expect(await readCreation({ ...owner, userId: "two" }, id)).toBeNull();
  expect(await startCreation(owner, id, {}, create)).toBe(false);
  finish();
  await vi.waitFor(async () => expect(await readCreation(owner, id)).toMatchObject({ state: "completed", campaignId: "c1" }));
  expect(await start()).toBe(true);
  expect(create).toHaveBeenCalledTimes(1);
});

it("reports the failing range without exposing upstream payloads", async () => {
  const id = randomUUID();
  await startCreation(owner, id, {}, async report => {
    await report("Đang lập kế hoạch cho bài 11–20…");
    throw Object.assign(new Error("private"), { status: 429 });
  });
  await vi.waitFor(async () => {
    const job = await readCreation(owner, id);
    expect(job?.state).toBe("failed");
    expect(job?.message).toMatch(/bài 11–20.*giới hạn/);
    expect(job?.message).not.toContain("private");
  });
  expect(creationFailure(new DOMException("Timed out", "TimeoutError"), "step")).toContain("quá lâu");
  expect(creationFailure(Object.assign(new Error("OpenRouter API lỗi 403"), { status: 403 }), "step"))
    .toContain("kiểm tra quyền API key");
});

it("allows slow fallback calls but expires a job after eight idle minutes", async () => {
  const id = randomUUID();
  const jobs = mongoose.model<{ _id: string; companyCode: string; userId: string; state: string; updatedAt: Date }>("CampaignCreationJob");
  await jobs.updateOne({ _id: id }, { $set: { ...owner, state: "running", updatedAt: new Date(Date.now() - 6 * 60_000) } }, { upsert: true, timestamps: false });
  expect((await readCreation(owner, id))?.state).toBe("running");
  await jobs.updateOne({ _id: id }, { $set: { updatedAt: new Date(Date.now() - 8 * 60_000 - 1000) } }, { timestamps: false });
  expect((await readCreation(owner, id))?.state).toBe("failed");
});
