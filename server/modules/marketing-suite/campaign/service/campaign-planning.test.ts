import { expect, it, vi } from "vitest";
import { planInBatches, STRATEGY_BATCH_SIZE } from "./campaign-planning";

it("requests all seven scheduled topics in a single AI call", async () => {
  const schedule = Array.from({ length: 7 }, (_, index) => ({
    topicBrief: `topic ${index + 1}`,
  }));
  const generate = vi.fn(async (batch: typeof schedule) => ({
    campaignTitle: "Campaign",
    contentPillars: ["Pillar"],
    slots: batch.map(slot => ({ ...slot })),
  }));

  const result = await planInBatches(schedule, generate);

  expect(STRATEGY_BATCH_SIZE).toBe(7);
  expect(generate.mock.calls.map(([batch]) => batch.length)).toEqual([7]);
  expect(result.slots).toEqual(schedule);
});
