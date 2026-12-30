import { getAccessToken } from "./authService";

export type AiCreditBillingPeriod = "month" | "year";
export interface AiCreditBalance {
  credits: number;
  nextExpiryAt: string | null;
  companyPlan?: { planName: string; remaining: number; aiLimit: number; expiresAt: string } | null;
}
export interface AiCreditPackage {
  monthlyCredits: number;
  monthCredits: number;
  yearCredits: number;
  monthPriceVnd: number;
  yearPriceVnd: number;
}
export interface AiCreditPurchaseOrder {
  id: string;
  monthlyCredits: number;
  credits: number;
  billingPeriod: AiCreditBillingPeriod;
  amountVnd: number;
  paymentCode: string;
  status: "pending" | "paid" | "expired" | "cancelled";
  paidAt: string | null;
  expiresAt: string | null;
  createdAt: string;
  qrUrl?: string;
  accountNumber?: string;
  accountName?: string;
  bankId?: string;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api/v1/marketing-subscription/credits${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${getAccessToken()}`,
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(payload?.message || "Không thể xử lý Credit AI.");
  return payload?.data as T;
}

export const aiCreditService = {
  async getPackages() {
    const data = await request<{ packages: AiCreditPackage[] }>("/packages");
    return data.packages;
  },
  async getBalance() {
    return request<AiCreditBalance>("", { cache: "no-store" });
  },
  async createOrder(monthlyCredits: number, billingPeriod: AiCreditBillingPeriod) {
    const data = await request<{ order: AiCreditPurchaseOrder }>("/orders", {
      method: "POST",
      body: JSON.stringify({ monthlyCredits, billingPeriod }),
    });
    return data.order;
  },
  async getOrder(orderId: string) {
    const data = await request<{ order: AiCreditPurchaseOrder }>(`/orders/${encodeURIComponent(orderId)}`);
    return data.order;
  },
};
