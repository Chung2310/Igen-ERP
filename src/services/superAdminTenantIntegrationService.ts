import type { LeadDestinationChannel, LeadDestinationSettings } from "../../shared/marketing-suite/lead-module-destination";
import type { CompanyHeyGenConfig, CompanySepayConfig, CompanyTelegramOrderConfig } from "../modules/marketing-suite/shared/types";
import { superAdminRequest } from "./superAdminRequest";

export type TenantIntegrationSettings = {
  leadDestinations: LeadDestinationSettings;
  heygen: CompanyHeyGenConfig;
  telegram: CompanyTelegramOrderConfig;
  sepay: CompanySepayConfig;
};

type ActionResponse<T> = { actionId: string; result: T };
export type TenantPageChatTurn = { role: "customer" | "bot"; text: string };
export type TenantPageChatReply = { text: string; stage: string; nextStep: string; sources: string[]; mode?: "ai" | "rule_demo"; persisted?: { customer?: { id: string; name: string; phone: string }; order?: { id: string; orderCode: string; status: string; paymentStatus: string; total: number } } };

function tenantPath(code: string) {
  return `/api/v1/super-admin/tenants/${encodeURIComponent(code)}/integrations`;
}

async function mutate<T>(path: string, method: string, body: Record<string, unknown>): Promise<T> {
  const result = await superAdminRequest(path, {
    method,
    headers: { "idempotency-key": crypto.randomUUID() },
    body: JSON.stringify(body),
    suppressErrorToast: true,
  }) as ActionResponse<T>;
  return result.result;
}

export const superAdminTenantIntegrationService = {
  async getSettings(code: string) {
    return await superAdminRequest(tenantPath(code), { suppressErrorToast: true }) as TenantIntegrationSettings;
  },
  saveLeadDestination(code: string, input: Pick<LeadDestinationChannel, "platform" | "accountId" | "targetModule"> & { reason: string }) {
    return mutate<Pick<LeadDestinationChannel, "targetModule">>(`${tenantPath(code)}/lead-destinations`, "PUT", input);
  },
  saveHeyGenKey(code: string, apiKey: string, reason: string) {
    return mutate<CompanyHeyGenConfig>(`${tenantPath(code)}/heygen`, "PUT", { apiKey, reason });
  },
  clearHeyGenKey(code: string, reason: string) {
    return mutate<CompanyHeyGenConfig>(`${tenantPath(code)}/heygen`, "DELETE", { reason });
  },
  saveTelegram(code: string, input: {
    enabled: boolean;
    notifyNewOrder: boolean;
    botToken?: string;
    groupChatId: string;
    messageThreadId: number | null;
    reason: string;
  }) {
    return mutate<CompanyTelegramOrderConfig>(`${tenantPath(code)}/telegram`, "PUT", input);
  },
  testTelegram(code: string, input: { botToken?: string; groupChatId: string; messageThreadId: number | null; reason: string }) {
    return mutate<{ ok: boolean; botUsername: string; chatTitle: string }>(`${tenantPath(code)}/telegram/test`, "POST", input);
  },
  saveSepay(code: string, input: {
    enabled: boolean;
    webhookSecret?: string;
    accountNumbers: string[];
    paymentCodePrefix: string;
    depositEnabled: boolean;
    depositPercent: number;
    qrBankId: string;
    qrAccountNumber: string;
    qrAccountName: string;
    reason: string;
  }) {
    return mutate<CompanySepayConfig>(`${tenantPath(code)}/sepay`, "PUT", input);
  },
  async simulatePageChat(code: string, input: {
    message: string;
    history: TenantPageChatTurn[];
    documentText: string;
    rule: string;
    pageId?: string;
  }) {
    const response = await superAdminRequest(`${tenantPath(code)}/page-chat/simulate`, {
      method: "POST",
      body: JSON.stringify(input),
      suppressErrorToast: true,
      suppressSuccessToast: true,
    }) as { data: TenantPageChatReply };
    return response.data;
  },
  simulatePageChatReal(code: string, input: { message: string; pageId: string; conversationKey: string; turnId: string }) {
    return mutate<TenantPageChatReply>(`${tenantPath(code)}/page-chat/simulate-real`, "POST", input);
  },
};
