// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import { CompanyModel } from "../model/company.model";
import { requireCompanyCommunications } from "./company-communications";
import { companyEmailService } from "../service/company-email.service";
import { companyTelegramOrderService } from "../modules/marketing-suite/message/service/company-telegram-order.service";

afterEach(() => { vi.restoreAllMocks(); });

function tenant(plan: string, expired = false) {
  const company = {
    code: "ERP", smtpConfig: { host: "smtp.test", passwordEncrypted: "unusable" },
    serviceSubscription: { contract: { pricing: { plan } }, status: "active", expiresAt: new Date(expired ? 0 : Date.now() + 60000) },
  };
  const find = vi.spyOn(CompanyModel, "findOne").mockReturnValue({
    select: () => ({ ...company, lean: async () => company }),
  } as any);
  return find;
}

it.each([["basic", false, false], ["advanced", false, true], ["complete", false, true], ["advanced", true, false]] as const)(
  "checks communications for %s expired=%s", async (plan, expired, allowed) => {
    const find = tenant(plan, expired);
    const next = vi.fn();
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
    await requireCompanyCommunications({ user: { companyCode: "ERP" }, body: { companyCode: "OTHER" } } as any, res as any, next);
    expect(find).toHaveBeenCalledWith({ code: "ERP" });
    if (allowed) {
      expect(next).toHaveBeenCalledWith();
      expect(await companyEmailService.getSmtp("ERP")).toMatchObject({ host: "smtp.test" });
    } else {
      expect(next).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(403);
      expect(await companyEmailService.getSmtp("ERP")).toBeNull();
      expect(await companyEmailService.resolveLegacySettings("ERP")).toBeUndefined();
      const blocked = { statusCode: 403 };
      await expect(companyEmailService.saveSmtp("ERP", {} as any)).rejects.toMatchObject(blocked);
      await expect(companyEmailService.verify("ERP")).rejects.toMatchObject(blocked);
      await expect(companyEmailService.send("ERP", { to: "x@example.test", subject: "x" })).rejects.toMatchObject(blocked);
      await expect(companyTelegramOrderService.getConfig("ERP")).rejects.toMatchObject(blocked);
    }
  },
);
