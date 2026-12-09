import { afterAll, beforeAll, expect, it, vi } from "vitest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

vi.mock("../../service/ai-usage.service", () => ({
  withAiUsage: async (_scope: unknown, call: () => Promise<unknown>) => call(),
}));
vi.mock("../../service/openrouter.service", () => ({
  openrouterChat: async () => ({
    text: JSON.stringify({
      title: "Lộ trình kiểm thử",
      strategy: {},
      phases: [
        { title: "Giai đoạn một", weeksCount: 2, weeks: Array.from({ length: 5 }, (_, index) => ({ week: index + 1, focus: "Nền tảng" })) },
        { title: "Giai đoạn hai", weeksCount: 2, weeks: [{ week: 3, focus: "Nâng cao" }] },
      ],
    }),
  }),
}));

import { generateRoadmap } from "./ai";
import { records } from "./store";

let mongo: MongoMemoryServer;
const branchId = new mongoose.Types.ObjectId().toString();
const customerId = new mongoose.Types.ObjectId().toString();
const actor = { userId: new mongoose.Types.ObjectId().toString(), role: "admin", companyCode: "GYM_AI_TEST", branchId };

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await records("customers").insertOne({ _id: customerId, companyCode: actor.companyCode, branchId, fullName: "Khách kiểm thử", revision: 1, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongo?.stop();
});

it("keeps roadmap week numbers consecutive when AI returns excess weeks in a phase", async () => {
  const result = await generateRoadmap(actor, { customerId, durationWeeks: 4, sessionsPerWeek: 3 });
  expect(result.phases.flatMap((phase) => phase.weeks.map((week) => week.week))).toEqual([1, 2, 3, 4]);
});
