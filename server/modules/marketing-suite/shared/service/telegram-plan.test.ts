// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import { CompanyModel } from "../../../../model/company.model";
import { TelegramSessionModel } from "../../../../model/telegram-session.model";
import { TelegramLinkTokenModel } from "../../../../model/telegram-link-token.model";
import { UserModel } from "../../../../model/user.model";
import { telegramService } from "./telegram.service";

afterEach(() => { vi.restoreAllMocks(); });

it("rechecks the plan before consuming a Telegram link created before downgrade", async () => {
  const company = { serviceSubscription: { status: "active", expiresAt: new Date(Date.now() + 60000),
    contract: { pricing: { plan: "basic" } } } };
  vi.spyOn(CompanyModel, "findOne").mockReturnValue({ select: () => ({ lean: async () => company }) } as any);
  vi.spyOn(TelegramSessionModel, "findOne").mockReturnValue({ lean: async () => null } as any);
  const token = vi.spyOn(TelegramLinkTokenModel, "findOne").mockReturnValue({ lean: async () => ({
    _id: "token", userId: "account", expiresAt: new Date(Date.now() + 60000),
  }) } as any);
  vi.spyOn(UserModel, "findById").mockResolvedValue({ _id: "account", companyCode: "ERP", email: "test@example.test" } as any);
  const clear = vi.spyOn(TelegramSessionModel, "deleteMany").mockResolvedValue({} as any);
  const create = vi.spyOn(TelegramSessionModel, "create").mockResolvedValue({} as any);
  const consume = vi.spyOn(TelegramLinkTokenModel, "deleteOne").mockResolvedValue({} as any);
  const send = vi.spyOn(telegramService, "sendMessage").mockResolvedValue(undefined);
  const start = () => telegramService.handleCommand(10, "private", 20, "/start abcdef123456");
  await start();
  expect(token).toHaveBeenCalledWith({ code: "ABCDEF123456" });
  expect(send).toHaveBeenCalledWith(10, expect.stringContaining("Nâng cao"));
  expect(clear).not.toHaveBeenCalled();
  expect(create).not.toHaveBeenCalled();
  expect(consume).not.toHaveBeenCalled();
  company.serviceSubscription.contract.pricing.plan = "advanced";
  await start();
  expect(create).toHaveBeenCalledWith(expect.objectContaining({ companyCode: "ERP", userId: "account" }));
  expect(consume).toHaveBeenCalledWith({ _id: "token" });
});
