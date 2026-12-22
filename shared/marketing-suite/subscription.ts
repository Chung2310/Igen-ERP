export interface AiSubscriptionPlan {
  _id: string;
  code: string;
  name: string;
  description: string;
  durationDays: number;
  aiLimit: number;
  priceVnd?: number | null;
  active: boolean;
  updatedAt: string;
}

export interface AiSubscriptionSummary {
  _id: string;
  companyCode: string;
  scope?: "company" | "user";
  userId?: string;
  planId: string;
  planName: string;
  priceVnd?: number | null;
  aiLimit: number;
  carriedOver?: number;
  used: number;
  reserved: number;
  remaining: number;
  startsAt: string;
  expiresAt: string;
  status: "active" | "expired" | "cancelled" | "replaced";
}

export interface AiSubscriptionHistoryEvent {
  id: string;
  type: 'purchase' | 'expired';
  occurredAt: string;
  planName: string;
  aiUnits: number | null;
  priceVnd: number | null;
}

export interface AiSubscriptionHistory {
  items: AiSubscriptionHistoryEvent[];
  page: number;
  totalPages: number;
}

export interface AiUsageHistoryEvent {
  id: string;
  kind: string;
  model: string | null;
  units: number;
  creditCost: number | null;
  billingScope: "company" | "user" | "credit";
  status: "reserved" | "succeeded" | "released";
  createdAt: string;
  completedAt: string | null;
}

export interface AiUsageHistoryData {
  items: AiUsageHistoryEvent[];
  page: number;
  totalPages: number;
  total: number;
}

/** Missing prices on older plans must not be displayed as free. */
export function formatAiPlanPrice(priceVnd: number | null | undefined): string {
  if (priceVnd == null) return "Chưa thiết lập giá";
  return new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND", maximumFractionDigits: 0 }).format(priceVnd);
}

export interface CampaignAiEstimate {
  mediaCredits?: number;
  videoExtensionCredits?: number;
  studioCredits?: { post: number; credits: number }[];
  estimatedCredits: number;
  usesCredits: boolean;
  totalSlots: number;
  planningCalls: number;
  researchCalls: number;
  verificationCalls: number;
  candidateCalls: number;
  imageCalls: number;
  videoCalls: number;
  captionCalls: number;
  estimatedCalls: number;
  maximumCalls: number;
  remaining: number;
}
