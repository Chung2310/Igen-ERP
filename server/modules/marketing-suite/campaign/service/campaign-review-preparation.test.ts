import { expect, it } from "vitest";
import { isCampaignReviewPreparationComplete } from "./campaign-review-preparation.service";

it("waits until every campaign slot has finished preparation before review", () => {
  expect(isCampaignReviewPreparationComplete(["pending_approval", "ready_to_publish"], 2)).toBe(true);
  expect(isCampaignReviewPreparationComplete(["awaiting_assets", "needs_attention"], 2)).toBe(true);
  expect(isCampaignReviewPreparationComplete(["pending_approval", "writing"], 2)).toBe(false);
  expect(isCampaignReviewPreparationComplete(["pending_approval"], 2)).toBe(false);
});
