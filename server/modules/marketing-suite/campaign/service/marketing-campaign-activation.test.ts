import { expect, it } from "vitest";
import { collectCampaignDraftActivationIssues } from "./marketing-campaign-activation.service";

const now = new Date("2026-12-24T00:00:00.000Z");

it.each(["pending_approval", "ready_to_publish", "awaiting_assets", "needs_attention", "failed"])(
  "allows a completed %s slot to reach the campaign review action",
  status => {
    const issues = collectCampaignDraftActivationIssues({
      slots: [{ status, scheduledAt: new Date("2026-12-25T09:00:00.000Z"), platform: "Facebook", mediaType: "text" }],
      enabledPlatforms: ["Facebook"],
      timezone: "Asia/Ho_Chi_Minh",
      now,
    });
    expect(issues.some(issue => issue.code === "SLOT_NOT_READY")).toBe(false);
  },
);

it("keeps the campaign launch action blocked while a post is still generating", () => {
  const issues = collectCampaignDraftActivationIssues({
    slots: [{ status: "writing", scheduledAt: new Date("2026-12-25T09:00:00.000Z"), platform: "Facebook", mediaType: "text" }],
    enabledPlatforms: ["Facebook"],
    timezone: "Asia/Ho_Chi_Minh",
    now,
  });
  expect(issues.some(issue => issue.code === "SLOT_NOT_READY")).toBe(true);
});

it("does not require a 15-minute preparation window for content that is already ready to review", () => {
  const issues = collectCampaignDraftActivationIssues({
    slots: [{ status: "pending_approval", scheduledAt: new Date(now.getTime() + 5 * 60_000), platform: "Facebook", mediaType: "text" }],
    enabledPlatforms: ["Facebook"],
    timezone: "Asia/Ho_Chi_Minh",
    now,
  });
  expect(issues.some(issue => issue.code === "SCHEDULE_TOO_SOON")).toBe(false);
});
