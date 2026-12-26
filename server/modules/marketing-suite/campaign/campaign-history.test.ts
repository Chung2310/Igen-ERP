import { afterEach, expect, it, vi } from "vitest";
import { marketingCampaignService as service } from "./service/marketing-campaign.service";
import { MarketingCampaignModel as Campaign } from "./model/marketing-campaign.model";
import { MarketingCampaignSlotModel as Slot } from "./model/marketing-campaign-slot.model";

afterEach(() => { vi.restoreAllMocks(); });
const id = "123456789012345678901234";

it("cancels pending slots before hiding a campaign in its own company", async () => {
  vi.spyOn(Campaign, "findOne").mockResolvedValue(new Campaign({ status: "active" }));
  const change = vi.spyOn(Campaign, "findOneAndUpdate").mockResolvedValue({ status: "cancelled" });
  const slots = vi.spyOn(Slot, "updateMany").mockResolvedValue({} as never);
  await service.remove("ERP", id);
  expect(change.mock.calls[0][1]).toEqual({ $set: { status: "cancelled" } });
  expect(slots.mock.calls[0][0]).toMatchObject({ companyCode: "ERP", campaignId: id });
  expect(change.mock.calls[1][0]).toMatchObject({ companyCode: "ERP", _id: id });
  expect(change.mock.calls[1][1]).toEqual({ $set: { deletedAt: expect.any(Date) } });
});

it("does not mutate a campaign missing from the current company", async () => {
  const lookup = vi.spyOn(Campaign, "findOne").mockResolvedValue(null);
  const change = vi.spyOn(Campaign, "findOneAndUpdate");
  await expect(service.remove("OTHER", id)).rejects.toThrow("Không tìm thấy");
  expect(lookup).toHaveBeenCalledWith({ companyCode: "OTHER", _id: id });
  expect(change).not.toHaveBeenCalled();
});

it("uses the same literal title and status filter for pagination and results", async () => {
  const limit = vi.fn().mockResolvedValue([]);
  const skip = vi.fn(() => ({ limit }));
  const find = vi.spyOn(Campaign, "find").mockReturnValue({ sort: () => ({ skip }) } as never);
  const count = vi.spyOn(Campaign, "countDocuments").mockResolvedValue(0);
  await service.list("ERP", { search: "  A+B  ", status: "draft", createdFrom: "2026-12-31", createdTo: "2026-12-31", page: 2, limit: 20 });
  const filter = { companyCode: "ERP", status: "draft",
    createdAt: { $gte: new Date("2026-12-30T17:00:00Z"), $lt: new Date("2026-12-31T17:00:00Z") },
    title: { $regex: "A\\+B", $options: "i" } };
  expect(find).toHaveBeenCalledWith(filter);
  expect(count).toHaveBeenCalledWith(filter);
  expect(skip).toHaveBeenCalledWith(20);
});

it("rejects reversed creation dates before querying campaigns", async () => {
  await expect(service.list("ERP", { createdFrom: "2026-12-31", createdTo: "2026-12-30" })).rejects.toThrow("Ngày bắt đầu");
});
