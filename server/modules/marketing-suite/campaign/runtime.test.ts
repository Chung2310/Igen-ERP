import { expect, it, vi } from "vitest";
import { startCampaignRuntime } from "./runtime";

const calls = vi.hoisted(() => ({
  jobs: vi.fn(), sheets: vi.fn(), orders: vi.fn(), schedule: vi.fn(),
  stopSchedule: vi.fn(), close: vi.fn(),
}));
vi.mock("./queue/campaign-workers", () => ({ initCampaignWorkers: calls.jobs }));
vi.mock("./queue/campaign-content-sheet-queue", () => ({ initCampaignContentSheetAIWorker: calls.sheets }));
vi.mock("./queue/campaign-asset-order-ai-queue", () => ({ initCampaignAssetOrderAIWorker: calls.orders }));
vi.mock("./service/campaign-scheduler.service", () => ({
  initCampaignScheduler: calls.schedule, stopCampaignScheduler: calls.stopSchedule,
}));
vi.mock("../shared/queue-runtime", () => ({ stopMarketingQueueWorkers: calls.close }));

it("starts campaign queues and scheduling without changing the API event relay mode", async () => {
  const mode = process.env.MARKETING_WORKER_PROCESS;
  const stop = await startCampaignRuntime();
  expect(process.env.MARKETING_WORKER_PROCESS).toBe(mode);
  for (const start of [calls.jobs, calls.sheets, calls.orders, calls.schedule]) {
    expect(start).toHaveBeenCalledTimes(1);
  }
  await stop();
  expect(calls.stopSchedule).toHaveBeenCalledBefore(calls.close);
  expect(calls.close).toHaveBeenCalledTimes(1);
});
