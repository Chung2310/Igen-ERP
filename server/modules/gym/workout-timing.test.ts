import { afterAll, beforeAll, expect, it, vi } from "vitest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

vi.mock("../../service/ai-usage.service", () => ({
  withAiUsage: async (_scope: unknown, call: () => Promise<unknown>) => call(),
}));
vi.mock("../../service/openrouter.service", () => ({
  openrouterChat: async () => ({
    text: JSON.stringify({
      title: "Giáo án 90 phút",
      schedule: [{ day: 1, title: "Buổi một", exercises: Array.from({ length: 5 }, (_, index) => ({
        name: `Exercise ${index + 1}`, sets: 3, reps: "10", restSeconds: 60,
      })) }],
    }),
  }),
}));

import { generateWorkoutTemplate } from "./ai";

let mongo: MongoMemoryServer;
beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
});
afterAll(async () => {
  await mongoose.disconnect();
  await mongo?.stop();
});

it("fits all AI exercises into the requested 90-minute session", async () => {
  const result = await generateWorkoutTemplate({ userId: "user", companyCode: "GYM_TIMING_TEST", branchId: "branch", role: "admin" }, {
    proposal: { minutesPerSession: 90, sessionsPerWeek: 1 },
  });
  const exercises = result.schedule[0].exercises;
  expect(exercises).toHaveLength(5);
  expect(exercises.map((exercise) => [exercise.startMinute, exercise.durationMinutes])).toEqual([
    [0, 18], [18, 18], [36, 18], [54, 18], [72, 18],
  ]);
});
