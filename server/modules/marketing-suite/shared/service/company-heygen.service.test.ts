import { afterEach, expect, it, vi } from "vitest";
import { CompanyModel } from "../../../../model/company.model";
import { companyHeyGenService } from "./company-heygen.service";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

it("encrypts each company HeyGen API key before saving and never returns the key", async () => {
  vi.stubEnv("SUPERADMIN_ENCRYPTION_KEY", "11".repeat(32));
  const company = new CompanyModel({ code: "ACME", name: "Công ty ACME" });
  const save = vi.spyOn(company, "save").mockResolvedValue(company as any);
  vi.spyOn(CompanyModel, "findOne").mockReturnValue({
    select: vi.fn().mockResolvedValue(company),
  } as any);

  const config = await companyHeyGenService.updateConfig("acme", "  company-secret-key  ");
  const storedCompany = company.toObject({ getters: false }) as any;

  expect(storedCompany.heygenConfig.apiKey).toMatch(/^v1\./);
  expect(storedCompany.heygenConfig.apiKey).not.toBe("company-secret-key");
  expect(company.get("heygenConfig.apiKey")).toBe("company-secret-key");
  expect(save).toHaveBeenCalledOnce();
  expect(config).toEqual({
    companyCode: "ACME",
    companyName: "Công ty ACME",
    hasCompanyApiKey: true,
  });
});