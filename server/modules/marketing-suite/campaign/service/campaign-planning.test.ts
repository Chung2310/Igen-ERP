import { expect, it, vi } from "vitest";
import { planInBatches, STRATEGY_BATCH_SIZE } from "./campaign-planning";

it("splits a seven-post strategy into smaller model requests", async () => {
  const schedule = Array.from({ length: 7 }, (_, index) => ({
    topicBrief: `topic ${index + 1}`,
  }));
  const generate = vi.fn(async (batch: typeof schedule) => ({
    campaignTitle: "Campaign",
    contentPillars: ["Pillar"],
    slots: batch.map(slot => ({ ...slot })),
  }));

  const result = await planInBatches(schedule, generate);

  expect(STRATEGY_BATCH_SIZE).toBe(3);
  expect(generate.mock.calls.map(([batch]) => batch.length)).toEqual([3, 3, 1]);
  expect(result.slots).toEqual(schedule);
});
