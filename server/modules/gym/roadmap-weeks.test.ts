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

it("derives durationWeeks and sessionsPerWeek from the customer's published goal instead of defaulting to 12 weeks", async () => {
  const goalId = new mongoose.Types.ObjectId().toString();
  await records("goals").insertOne({
    _id: goalId,
    companyCode: actor.companyCode,
    branchId,
    customerId,
    customerIds: [customerId],
    title: "Giảm 4kg đón hè",
    type: "FAT_LOSS",
    targetValue: 4,
    targetUnit: "kg",
    deadline: "2027-01-22",
    sessionsPerWeek: 4,
    status: "PUBLISHED",
    revision: 1,
    createdAt: "2026-12-10T00:00:00.000Z",
    updatedAt: "2026-12-10T00:00:00.000Z",
  });

  const result = await generateRoadmap(actor, {
    customerId,
    startDate: "2026-12-11",
  });

  expect(result.strategy.estimatedWeeks).toBe(6);
  expect(result.strategy.sessionsPerWeek).toBe(4);
  expect(result.phases.flatMap((phase) => phase.weeks.map((week) => week.week))).toEqual([
    1, 2, 3, 4, 5, 6,
  ]);
});

it("supports selecting a specific goalId when the customer has multiple published goals", async () => {
  const goal8WeeksId = new mongoose.Types.ObjectId().toString();
  await records("goals").insertOne({
    _id: goal8WeeksId,
    companyCode: actor.companyCode,
    branchId,
    customerId,
    customerIds: [customerId],
    title: "Tăng cơ 8 tuần",
    type: "MUSCLE_GAIN",
    targetValue: 2,
    targetUnit: "kg",
    deadline: "2027-02-05",
    sessionsPerWeek: 5,
    status: "PUBLISHED",
    revision: 1,
    createdAt: "2026-12-09T00:00:00.000Z",
    updatedAt: "2026-12-09T00:00:00.000Z",
  });

  const result = await generateRoadmap(actor, {
    customerId,
    goalId: goal8WeeksId,
    startDate: "2026-12-11",
  });

  expect(result.strategy.estimatedWeeks).toBe(8);
  expect(result.strategy.sessionsPerWeek).toBe(5);
  expect(result.phases.flatMap((phase) => phase.weeks.map((week) => week.week))).toEqual([
    1, 2, 3, 4, 5, 6, 7, 8,
  ]);
});
