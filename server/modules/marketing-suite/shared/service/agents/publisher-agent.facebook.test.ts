import { expect, it, vi } from "vitest";
import { PublisherAgentService } from "./publisher-agent.service";

const mocks = vi.hoisted(() => ({
  send: vi.fn(), verify: vi.fn(), update: vi.fn(),
  content: { _id: "card", channel: "Facebook", bodyText: "Caption", imageUrl: "photo.jpg" },
}));
vi.mock("../facebook-post.service", () => ({ facebookPostService: { publishToPage: mocks.send } }));
vi.mock("../facebook-page-health", () => ({ requireFacebookPage: mocks.verify }));
vi.mock("../tiktok.service", () => ({ tiktokService: {} }));
vi.mock("../../../campaign/service/marketing-campaign.service", () => ({ marketingCampaignService: {} }));
vi.mock("../../../campaign/service/facebook-publication.service", () => ({ recordFacebookPublication: async () => ({ status: "processing" }) }));
vi.mock("../../../campaign/service/agents/campaign-media-readiness", () => ({ assertCampaignMediaReady: vi.fn() }));
vi.mock("../../../campaign/service/agents/campaign-utils", () => ({
  resolveFacebookCredentials: async ({ integrationId }: { integrationId: string }) => ({ pageId: integrationId, accessToken: "test" }),
}));
vi.mock("../../../campaign/model/marketing-content.model", () => ({
  MarketingContentModel: { findOne: async () => mocks.content, updateOne: mocks.update },
}));

it("checks all Pages before sending and reuses the same caption and media after reconnect", async () => {
  const slot = { _id: "slot", companyCode: "A", platform: "Facebook", scheduledAt: new Date(), marketingContentId: "card", save: vi.fn() };
  const campaign = { latePublishWindowMinutes: 10, integrationIdLists: { Facebook: ["1", "2"] } };
  const publish = () => PublisherAgentService.publish(slot as never, campaign as never);
  mocks.verify.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("reconnect"));
  await expect(publish()).rejects.toThrow("reconnect");
  expect(mocks.send).not.toHaveBeenCalled();
  expect(slot.save).not.toHaveBeenCalled();
  expect(mocks.update).not.toHaveBeenCalled();
  mocks.send.mockResolvedValue({ data: { status: "processing" } });
  await publish();
  expect(mocks.send.mock.calls.map(args => args.slice(0, 4))).toEqual([
    ["Caption", "photo.jpg", "", "1"], ["Caption", "photo.jpg", "", "2"],
  ]);
});
