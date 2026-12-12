import { describe, expect, it } from "vitest";
import { resolveCompanyVietqrConfig } from "./company-payment.router";

describe("resolveCompanyVietqrConfig", () => {
  it("prefers Superadmin sepayConfig over legacy vietqrConfig", () => {
    expect(
      resolveCompanyVietqrConfig({
        sepayConfig: {
          qrBankId: "MB",
          qrAccountNumber: "0123456789",
          qrAccountName: "CONG TY A",
        },
        vietqrConfig: {
          bankId: "VCB",
          accountNo: "9999999999",
          accountName: "LEGACY",
        },
      }),
    ).toEqual({
      bankId: "MB",
      accountNo: "0123456789",
      accountName: "CONG TY A",
    });
  });

  it("falls back to legacy vietqrConfig when sepayConfig QR fields are empty", () => {
    expect(
      resolveCompanyVietqrConfig({
        sepayConfig: {
          qrBankId: "",
          qrAccountNumber: "",
          qrAccountName: "",
        },
        vietqrConfig: {
          bankId: "VCB",
          accountNo: "9999999999",
          accountName: "LEGACY",
        },
      }),
    ).toEqual({
      bankId: "VCB",
      accountNo: "9999999999",
      accountName: "LEGACY",
    });
  });
});
