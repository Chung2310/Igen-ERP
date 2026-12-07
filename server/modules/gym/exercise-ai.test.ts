import { afterAll, beforeAll, expect, it, vi } from "vitest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

vi.mock("../../service/ai-usage.service", () => ({
  withAiUsage: async (_scope: unknown, call: () => Promise<unknown>) => call(),
}));
vi.mock("../../service/openrouter.service", () => ({
  openrouterChat: async () => ({ text: JSON.stringify({ exercises: [
    { name: "Goblet Squat", muscleGroup: "Chân", level: "BEGINNER", defaultTrackingType: "STRENGTH", equipment: ["Dumbbell"] },
    { name: "Plank", muscleGroup: "Bụng", level: "BEGINNER", defaultTrackingType: "BODYWEIGHT", equipment: [] },
  ] }) }),
}));

import { generateExercise } from "./ai";
import { records } from "./store";

let mongo: MongoMemoryServer;
const actor = { userId: "user", companyCode: "GYM_EXERCISE_TEST", branchId: "branch", role: "admin" };
beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
});
afterAll(async () => {
  await mongoose.disconnect();
  await mongo?.stop();
});

it("returns reviewable exercise drafts without persisting them", async () => {
  const result = await generateExercise(actor, { prompt: "Tạo hai bài tập", quantity: 2 });
  expect(result.drafts.map((draft) => draft.name)).toEqual(["Goblet Squat", "Plank"]);
  expect(await records("exercises").countDocuments({ companyCode: actor.companyCode })).toBe(0);
});

it("rejects explicit quantity above the ten-exercise limit", async () => {
  await expect(generateExercise(actor, { prompt: "Bài tập chân", quantity: 11 })).rejects.toThrow("tối đa 10 bài tập");
});
