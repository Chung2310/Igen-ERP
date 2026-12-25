import type { IndustryModuleCode, IndustryPackage, Payment, PlanCode, Scale } from "../shared/erpPricing";

export type PublicErpPurchaseInput = {
  planCode: PlanCode;
  payment: Payment;
  scale: Scale;
  industryPackage: IndustryPackage;
  secondIndustryPackage?: IndustryPackage;
  completeIndustryPackage?: boolean;
  extraModules?: IndustryModuleCode[];
  customer: { companyName: string; contactName: string; email: string; phone: string; taxCode?: string };
  acceptsNoRefund: true;
};

export type PublicErpPurchaseStatus = {
  orderCode: number;
  planName: string;
  months: number;
  amountVnd: number;
  status: "pending_payment" | "paid_pending_activation" | "activated" | "payment_failed";
  paidAt: string | null;
  activatedCompanyCode: string;
  accountSetupEmailStatus: "not_required" | "pending" | "sent" | "failed";
  accountSetupEmailAttemptedAt: string | null;
  provisioningIssue: string;
  accountPasswordSet: boolean;
};

export type PublicErpPurchasePayment = {
  orderCode: number;
  token: string;
  setupToken?: string;
  checkoutUrl: string;
  amountVnd: number;
  qrImage: string;
  accountNumber: string;
  accountName: string;
  bankBin: string;
  transferContent: string;
  customer: { companyName: string; contactName: string; email: string; phone: string; taxCode: string };
};

async function parseResponse<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.message || "Không thể xử lý yêu cầu mua gói.");
  return body.data as T;
}

export const publicErpPurchaseService = {
  create: async (input: PublicErpPurchaseInput): Promise<PublicErpPurchasePayment> => {
    const response = await fetch("/api/v1/public/erp-purchase", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    return parseResponse<PublicErpPurchasePayment>(response);
  },
  setInitialPassword: async (orderCode: number, setupToken: string, password: string) => {
    const response = await fetch(`/api/v1/public/erp-purchase/${orderCode}/initial-password`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ setupToken, password }),
    });
    return parseResponse<{ accountPasswordSet: boolean }>(response);
  },
  status: async (orderCode: string, token: string) => {
    const params = new URLSearchParams({ token });
    const response = await fetch(`/api/v1/public/erp-purchase/${encodeURIComponent(orderCode)}?${params}`);
    return parseResponse<PublicErpPurchaseStatus>(response);
  },
  resendAccountSetupEmail: async (orderCode: string, token: string) => {
    const response = await fetch(`/api/v1/public/erp-purchase/${encodeURIComponent(orderCode)}/account-setup-email`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    });
    return parseResponse<{ sent: boolean; accountPasswordSet: boolean }>(response);
  },
};
