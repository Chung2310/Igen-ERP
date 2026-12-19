import { stopMarketingQueueWorkers } from "../shared/queue-runtime";

// The API already owns its MongoDB connection, signal handlers and socket relay.
export async function startCampaignRuntime() {
  const campaign = await import("./queue/campaign-workers");
  const scheduler = await import("./service/campaign-scheduler.service");
  const sheet = await import("./queue/campaign-content-sheet-queue");
  const orders = await import("./queue/campaign-asset-order-ai-queue");
  campaign.initCampaignWorkers();
  sheet.initCampaignContentSheetAIWorker();
  orders.initCampaignAssetOrderAIWorker();
  scheduler.initCampaignScheduler();
  console.log("[Campaign] Queue workers and scheduler initialized");

  return async () => {
    scheduler.stopCampaignScheduler();
    await stopMarketingQueueWorkers();
  };
}
