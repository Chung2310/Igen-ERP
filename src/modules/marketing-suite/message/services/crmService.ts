import { apiFetch } from "../../../shared/lib/apiFetch";
import { getAccessToken } from "../../shared/services/authService";
import { socketService } from "../../../../services/socketService";
import { createInboxRefreshQueue } from "./inboxRefreshQueue";
import { LeadCard } from "../../shared/types/index";
import type { LeadCollectionStatus, LeadIntakeField, LeadNeed, LeadNeedGroup, LeadTargetModule, ZaloLeadIdentity } from "../../../../../shared/marketing-suite/lead-intake";
import type { LeadCustomerTransfer } from "../../../../../shared/marketing-suite/lead-customer-transfer";
import type { LeadChatSummary } from "../../../../../shared/marketing-suite/lead-chat-summary";
import type { ConfirmedTelecomInvoice, LeadContractPhoto, LeadContractReport, LeadReconciliationRange, LeadReconciliationScope, TelecomInvoicePlatform, TelecomInvoiceSettings, TelecomInvoiceSettingsInput } from "../../../../../shared/marketing-suite/telecom-invoice";

export interface LeadProductSelection {
  productId: string;
  name: string;
  price: number;
  quantity: number;
}

export interface ExtendedLeadCard extends LeadCard {
  legalContract?: import("../../../../../shared/marketing-suite/legal-contract").LeadContractSummary;
  excelImportSource?: string;
  excelFieldScopes?: Array<{ platform: string; accountId: string; keys: string[] }>;
  lastInteractionTime?: string;
  createdAt?: string | number | Date;
  updatedAt?: string | number | Date;
  selectedProducts?: LeadProductSelection[];
  answers?: Record<string, string>;
  intakeFields?: LeadIntakeField[];
  sourcePlatform?: "facebook" | "zalo" | "tiktok";
  sourceAccountId?: string;
  sourceConversationId?: string;
  zaloIdentity?: ZaloLeadIdentity;
  intakeProfileId?: string;
  intakeProfileVersion?: number;
  collectionStatus?: LeadCollectionStatus;
  lastInteractionAt?: string;
  customerId?: string;
  customerTransfer?: LeadCustomerTransfer;
  telecomSubscriberCode?: string;
  hasContractPhotos?: boolean;
  telecomConversationId?: string;
  telecomPageId?: string;
  telecomPlatform?: TelecomInvoicePlatform;
  needs?: LeadNeed[];
  chatSummary?: LeadChatSummary;
  moduleSync?: { targetModule: LeadTargetModule; targetRecordId: string; syncedAt: string; syncedBy: string };
}

export type CreateLeadInput = Omit<ExtendedLeadCard, "id" | "value"> & { value?: number };

export type ConversationLead = Pick<ExtendedLeadCard, "collectionStatus" | "moduleSync" | "customerTransfer">;
export type LeadBulkAction =
  | { action: "update"; status?: ExtendedLeadCard["status"]; collectionStatus?: LeadCollectionStatus }
  | { action: "delete" };

export interface LeadPageResult {
  data: ExtendedLeadCard[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface LeadFieldFilter {
  key: string;
  altKeys?: string[];
  value: string;
  mode?: "exact" | "contains" | "unchecked";
}

export interface LeadPageQueryOptions {
  page: number;
  limit?: number;
  search?: string;
  channel?: "all" | "facebook" | "zalo" | "tiktok";
  accountId?: string;
  accountScopes?: Array<{ platform: "facebook" | "zalo" | "tiktok"; accountId: string }>;
  status?: string;
  collectionStatus?: string;
  fieldFilters?: LeadFieldFilter[];
  sort?: string;
  includeZaloUid?: boolean;
  contractBranchId?: string;
}

export interface ActiveLeadIntakeProfile {
  id: string;
  applyToAllAccounts?: boolean;
  platform?: "facebook" | "zalo" | "tiktok";
  accountId?: string;
  version?: number;
  status?: "draft" | "active" | "archived";
  goal?: string;
  completionMessage?: string;
  sourceDocumentIds?: string[];
  fields: LeadIntakeField[];
  needGroups?: LeadNeedGroup[];
}

export interface LeadIntakeProfileVersion {
  _id?: string;
  applyToAllAccounts?: boolean;
  platform?: "facebook" | "zalo" | "tiktok";
  accountId?: string;
  version: number;
  status: "draft" | "active" | "archived";
  needGroups?: LeadNeedGroup[];
  goal: string;
  fields: LeadIntakeField[];
  completionMessage: string;
  sourceDocumentIds?: string[];
}

type CrmLeadRecord = ExtendedLeadCard & { _id?: string };

export type PendingCrmConversationRequest = {
  platform: TelecomInvoicePlatform;
  pageId: string;
  conversationId: string;
  requestedAt: number;
};

const PENDING_CRM_CONVERSATION_KEY = "crm:pending-source-conversation";

export function requestOpenCrmConversation(input: Omit<PendingCrmConversationRequest, "requestedAt">) {
  sessionStorage.setItem(PENDING_CRM_CONVERSATION_KEY, JSON.stringify({ ...input, requestedAt: Date.now() }));
  window.history.pushState(null, "", "/omni-inbox");
  window.dispatchEvent(new PopStateEvent("popstate"));
}

export function readPendingCrmConversation(): PendingCrmConversationRequest | undefined {
  const raw = sessionStorage.getItem(PENDING_CRM_CONVERSATION_KEY);
  if (!raw) return undefined;
  try {
    const value = JSON.parse(raw) as Partial<PendingCrmConversationRequest>;
    if (!["facebook", "zalo", "tiktok"].includes(String(value.platform))
      || typeof value.pageId !== "string" || !value.pageId
      || typeof value.conversationId !== "string" || !value.conversationId
      || typeof value.requestedAt !== "number" || Date.now() - value.requestedAt > 120_000) {
      sessionStorage.removeItem(PENDING_CRM_CONVERSATION_KEY);
      return undefined;
    }
    return value as PendingCrmConversationRequest;
  } catch {
    sessionStorage.removeItem(PENDING_CRM_CONVERSATION_KEY);
    return undefined;
  }
}

export function clearPendingCrmConversation() {
  sessionStorage.removeItem(PENDING_CRM_CONVERSATION_KEY);
}

type LeadIntakeProfileInput = Pick<LeadIntakeProfileVersion, "platform" | "accountId" | "applyToAllAccounts" | "goal" | "completionMessage" | "fields" | "sourceDocumentIds" | "needGroups">;

function leadIntakeScopePayload(input: Pick<LeadIntakeProfileInput, "platform" | "accountId">) {
  return input.platform && input.accountId ? { platform: input.platform, pageId: input.accountId } : {};
}

function logCrmTiming(
  operation: "subscribe" | "create" | "update" | "delete" | "bulkUpdate",
  startedAt: number,
  details?: Record<string, unknown>
) {
  const durationMs = Date.now() - startedAt;
  console.info(`[CRM:${operation}]`, {
    durationMs,
    ...details,
  });
}

let activeGetLeadsPromise: Promise<ExtendedLeadCard[]> | null = null;
const localLeadChanged = "crm:local-leads-changed";

export function notifyLocalLeadChange() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(localLeadChanged));
}

export function subscribeCrmLeadChanges(refresh: () => Promise<void> | void, initial = false) {
  const queue = createInboxRefreshQueue(async () => { if (!document.hidden) await refresh(); }, 350);
  const request = () => { if (!document.hidden) queue.request("leads"); };
  const unsubscribeLead = socketService.on("crm_leads_changed", request);
  let connected = socketService.isConnected();
  const unsubscribeStatus = socketService.onStatusChange(next => {
    if (next && !connected) request();
    connected = next;
  });
  const fallback = setInterval(() => { if (!connected) request(); }, 60_000);
  document.addEventListener("visibilitychange", request);
  window.addEventListener(localLeadChanged, request);
  if (initial) request();
  return () => {
    unsubscribeLead();
    unsubscribeStatus();
    clearInterval(fallback);
    document.removeEventListener("visibilitychange", request);
    window.removeEventListener(localLeadChanged, request);
    queue.dispose();
  };
}

export const crmService = {
  async applyLeadBulkAction(ids: string[], action: LeadBulkAction) {
    const unique = [...new Set(ids)];
    const result = { affected: 0, skipped: 0 };
    let processed = 0;
    try {
      while (processed < unique.length) {
        const batch = unique.slice(processed, processed + 100);
        const { data } = await apiFetch<{ data: typeof result }>("/omni-inbox/leads/bulk", {
          method: "POST", body: JSON.stringify({ ...action, ids: batch }),
        });
        result.affected += data.affected;
        result.skipped += data.skipped;
        processed += batch.length;
      }
      return result;
    } catch (error) {
      if (!processed) throw error;
      throw new Error(`Đã xử lý ${processed}/${unique.length} Lead. ${error instanceof Error ? error.message : "Không thể xử lý nhóm tiếp theo."}`);
    } finally {
      if (processed) notifyLocalLeadChange();
    }
  },

  getLeads(): Promise<ExtendedLeadCard[]> {
    if (activeGetLeadsPromise) {
      return activeGetLeadsPromise;
    }

    activeGetLeadsPromise = (async () => {
      try {
        const res = await fetch("/api/v1/omni-inbox/leads?limit=1000", {
          headers: {
            "Authorization": `Bearer ${getAccessToken()}`,
          },
        });
        if (!res.ok) {
          throw new Error("Không thể tải danh sách Lead.");
        }
        const json = await res.json();
        return ((json.data as CrmLeadRecord[] | undefined) || []).map((item) => ({
          ...item,
          id: item._id || item.id, // Bản đồ MongoDB _id sang id
        }));
      } finally {
        activeGetLeadsPromise = null;
      }
    })();

    return activeGetLeadsPromise;
  },

  async getLeadPage(options: LeadPageQueryOptions): Promise<LeadPageResult> {
    const params = new URLSearchParams({ page: String(options.page), limit: String(options.limit || 50) });
    if (options.search?.trim()) params.set("search", options.search.trim());
    if (options.accountScopes && options.accountScopes.length > 1) {
      params.set("sourceAccounts", JSON.stringify(options.accountScopes));
    } else if (options.accountScopes && options.accountScopes.length === 1) {
      params.set("sourcePlatform", options.accountScopes[0].platform);
      params.set("sourceAccountId", options.accountScopes[0].accountId);
    } else {
      if (options.channel && options.channel !== "all") params.set("sourcePlatform", options.channel);
      if (options.accountId) params.set("sourceAccountId", options.accountId);
    }
    if (options.status && options.status !== "all") params.set("status", options.status);
    if (options.collectionStatus && options.collectionStatus !== "all") params.set("collectionStatus", options.collectionStatus);
    if (options.fieldFilters && options.fieldFilters.length > 0) {
      params.set("fieldFilters", JSON.stringify(options.fieldFilters));
    }
    if (options.sort) params.set("sort", options.sort);
    if (options.includeZaloUid) params.set("includeZaloUid", "true");
    if (options.contractBranchId) params.set("contractBranchId", options.contractBranchId);
    const response = await fetch(`/api/v1/omni-inbox/leads?${params.toString()}`, { headers: { Authorization: `Bearer ${getAccessToken()}` } });
    if (!response.ok) throw new Error("Không thể tải danh sách Lead.");
    const json = await response.json();
    return {
      data: ((json.data as CrmLeadRecord[] | undefined) || []).map(item => ({ ...item, id: item._id || item.id })),
      total: Number(json.total) || 0,
      page: Number(json.page) || options.page,
      limit: Number(json.limit) || options.limit || 50,
      totalPages: Number(json.totalPages) || 0,
    };
  },

  async getTelecomInvoiceSettings(platform: TelecomInvoicePlatform, accountId: string, signal?: AbortSignal) {
    const result = await apiFetch<{ data: TelecomInvoiceSettings }>(`/marketing-settings/telecom-invoices/${platform}/${encodeURIComponent(accountId)}`, { signal });
    return result.data;
  },

  async saveTelecomInvoiceSettings(platform: TelecomInvoicePlatform, accountId: string, settings: TelecomInvoiceSettingsInput) {
    const result = await apiFetch<{ data: TelecomInvoiceSettings }>(`/marketing-settings/telecom-invoices/${platform}/${encodeURIComponent(accountId)}`, {
      method: "PUT", body: JSON.stringify(settings),
    });
    return result.data;
  },

  async getLeadTelecomInvoices(leadId: string, before?: string, signal?: AbortSignal) {
    const result = await apiFetch<{ data: { items: ConfirmedTelecomInvoice[]; before?: string } }>(
      `/omni-inbox/leads/${encodeURIComponent(leadId)}/telecom-invoices`, { params: { before }, signal },
    );
    return result.data;
  },

  async getLead(id: string) {
    const { data } = await apiFetch<{ data: CrmLeadRecord }>(`/omni-inbox/leads/${encodeURIComponent(id)}`);
    return { ...data, id: data._id || data.id };
  },

  async getLeadContractLead(id: string) {
    const { data } = await apiFetch<{ data: CrmLeadRecord }>(`/omni-inbox/lead-contracts/leads/${encodeURIComponent(id)}`);
    return { ...data, id: data._id || data.id };
  },

  async getLeadContractProviders(signal?: AbortSignal) {
    const { data } = await apiFetch<{ data: string[] }>("/omni-inbox/lead-contracts/providers", { signal });
    return data;
  },

  async getLeadReconciliationScope(provider: string, from: string, to: string, signal?: AbortSignal) {
    const { data } = await apiFetch<{ data: LeadReconciliationScope }>(
      "/omni-inbox/lead-contracts/scope", { params: { provider, from, to }, signal },
    );
    return data;
  },

  async reconcileLeadContracts(file: File, provider: string, year: number, quarter: number, range: LeadReconciliationRange, signal?: AbortSignal) {
    const body = new FormData();
    body.append("file", file);
    body.append("provider", provider);
    body.append("year", String(year));
    body.append("quarter", String(quarter));
    body.append("from", range.from);
    body.append("to", range.to);
    const { data } = await apiFetch<{ data: LeadContractReport }>("/omni-inbox/lead-contracts/reconcile", { method: "POST", body, signal });
    return data;
  },

  async getLeadContractPhotos(leadId?: string, before?: string, signal?: AbortSignal) {
    const endpoint = leadId ? `/omni-inbox/leads/${encodeURIComponent(leadId)}/contract-photos` : "/omni-inbox/lead-contracts/review";
    const { data } = await apiFetch<{ data: { items: LeadContractPhoto[]; before?: string } }>(endpoint, { params: { before }, signal });
    return data;
  },

  async confirmLeadContractPhoto(id: string, values: Record<string, string>) {
    const { data } = await apiFetch<{ data: { leadId: string } }>(`/omni-inbox/lead-contracts/review/${encodeURIComponent(id)}`, {
      method: "POST", body: JSON.stringify({ values }),
    });
    return data;
  },

  async getLeadForConversation(channel: "facebook" | "zalo" | "tiktok", accountId: string, conversationId: string, signal?: AbortSignal) {
    const { data } = await apiFetch<{ data: ConversationLead | null }>("/omni-inbox/leads/by-conversation", {
      params: { channel, accountId, conversationId }, signal,
    });
    return data;
  },

  async getActiveLeadIntakeProfiles(): Promise<ActiveLeadIntakeProfile[]> {
    const response = await fetch("/api/v1/marketing-settings/lead-intake-profiles", {
      headers: { Authorization: `Bearer ${getAccessToken()}` },
    });
    if (!response.ok) return [];
    const json = await response.json();
    const rawActive = Array.isArray(json.data?.activeProfiles) ? json.data.activeProfiles as Array<LeadIntakeProfileVersion & { _id?: string }> : [];
    const rawFallback = Array.isArray(json.data?.fallbackProfiles) ? json.data.fallbackProfiles as Array<LeadIntakeProfileVersion & { _id?: string }> : [];
    const combined = [...rawFallback, ...rawActive];
    const seenIds = new Set<string>();
    const normalized: ActiveLeadIntakeProfile[] = [];
    for (const profile of combined) {
      if (!profile._id || seenIds.has(profile._id)) continue;
      seenIds.add(profile._id);
      normalized.push({
        id: profile._id,
        ...(profile.platform ? { platform: profile.platform } : {}),
        ...(profile.accountId ? { accountId: profile.accountId } : {}),
        version: profile.version,
        status: profile.status,
        goal: profile.goal,
        completionMessage: profile.completionMessage,
        sourceDocumentIds: profile.sourceDocumentIds,
        fields: profile.fields || [],
        needGroups: profile.needGroups,
        applyToAllAccounts: profile.applyToAllAccounts === true,
      });
    }
    return normalized;
  },

  async getLeadIntakeProfilesForAccount(platform?: "facebook" | "zalo" | "tiktok", accountId?: string): Promise<{
    profiles: LeadIntakeProfileVersion[];
    fallbackProfiles: LeadIntakeProfileVersion[];
  }> {
    const params = new URLSearchParams();
    if (platform && accountId) {
      params.set("platform", platform);
      params.set("pageId", accountId);
    } else {
      params.set("scope", "company");
    }
    const response = await fetch(`/api/v1/marketing-settings/lead-intake-profiles?${params.toString()}`, {
      headers: { Authorization: `Bearer ${getAccessToken()}` },
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.message || "Không thể tải cấu hình thu thập Lead.");
    return {
      profiles: Array.isArray(result.data?.profiles) ? result.data.profiles : [],
      fallbackProfiles: Array.isArray(result.data?.fallbackProfiles) ? result.data.fallbackProfiles : [],
    };
  },

  async suggestLeadIntakeProfile(input: { platform?: "facebook" | "zalo" | "tiktok"; accountId?: string; goal: string }): Promise<LeadIntakeProfileVersion> {
    const response = await fetch("/api/v1/marketing-settings/lead-intake-profiles/suggest", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${getAccessToken()}` },
      body: JSON.stringify({
        ...(input.platform && input.accountId ? { platform: input.platform, pageId: input.accountId } : {}),
        goal: input.goal,
      }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.message || result.error?.message || "Không thể tạo đề xuất cột bằng AI.");
    return result.data as LeadIntakeProfileVersion;
  },

  async saveLeadIntakeDraft(input: LeadIntakeProfileInput): Promise<LeadIntakeProfileVersion> {
    const draftRes = await fetch("/api/v1/marketing-settings/lead-intake-profiles/draft", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${getAccessToken()}` },
      body: JSON.stringify({
        ...leadIntakeScopePayload(input),
        goal: input.goal,
        completionMessage: input.completionMessage,
        fields: input.fields,
        ...(input.applyToAllAccounts ? { applyToAllAccounts: true } : {}),
        ...(input.needGroups ? { needGroups: input.needGroups } : {}),
        sourceDocumentIds: input.sourceDocumentIds,
      }),
    });
    const draftJson = await draftRes.json().catch(() => ({}));
    if (!draftRes.ok) throw new Error(draftJson.message || "Không thể lưu cấu hình cột Lead.");
    const version = Number(draftJson.data?.version);
    if (!Number.isInteger(version) || version < 1) throw new Error("Phiên bản cấu hình không hợp lệ.");
    return { ...draftJson.data, version } as LeadIntakeProfileVersion;
  },

  async saveAndActivateLeadIntakeProfile(input: LeadIntakeProfileInput): Promise<LeadIntakeProfileVersion> {
    const { version } = await this.saveLeadIntakeDraft(input);
    const activateRes = await fetch(`/api/v1/marketing-settings/lead-intake-profiles/${version}/activate`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${getAccessToken()}` },
      body: JSON.stringify(leadIntakeScopePayload(input)),
    });
    const activateJson = await activateRes.json().catch(() => ({}));
    if (!activateRes.ok) throw new Error(activateJson.message || "Đã lưu bản nháp nhưng chưa kích hoạt được cấu hình cột.");
    return activateJson.data as LeadIntakeProfileVersion;
  },

  async archiveLeadIntakeProfile(input?: { platform?: "facebook" | "zalo" | "tiktok"; accountId?: string }): Promise<void> {
    const scopePayload = input?.platform && input?.accountId
      ? { platform: input.platform, pageId: input.accountId }
      : {};
    const response = await fetch("/api/v1/marketing-settings/lead-intake-profiles/archive-active", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${getAccessToken()}` },
      body: JSON.stringify(scopePayload),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.message || "Không thể gỡ bộ cột tùy chỉnh.");
  },

  async updateLeadIntakeColumn(
    key: string,
    input: { label: string; type: LeadIntakeField["type"]; required: boolean; options: string[] },
  ): Promise<void> {
    const response = await fetch(`/api/v1/marketing-settings/lead-intake-columns/${encodeURIComponent(key)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${getAccessToken()}` },
      body: JSON.stringify(input),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.message || "Không thể cập nhật cột.");
  },

  async deleteLeadIntakeColumn(key: string): Promise<void> {
    const response = await fetch(`/api/v1/marketing-settings/lead-intake-columns/${encodeURIComponent(key)}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${getAccessToken()}` },
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.message || "Không thể xóa cột.");
  },

  async getAllLeadRows(options: Omit<LeadPageQueryOptions, "page" | "limit">): Promise<ExtendedLeadCard[]> {
    const result = new Map<string, ExtendedLeadCard>();
    let page = 1;
    let totalPages = 1;
    do {
      const response = await crmService.getLeadPage({ ...options, page, limit: 1000 });
      for (const lead of response.data) result.set(lead.id, lead);
      totalPages = response.totalPages;
      page++;
    } while (page <= totalPages);
    return [...result.values()];
  },

  async exportLeadsToGoogleSheets(ids: string[]): Promise<{ queued: number; skipped: number }> {
    const response = await fetch("/api/v1/omni-inbox/leads/export-google-sheets", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${getAccessToken()}` },
      body: JSON.stringify({ ids }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.message || "Không thể xuất Lead sang Google Sheets.");
    return result.data as { queued: number; skipped: number };
  },

  async markLeadModuleSynced(id: string, target: { targetModule: LeadTargetModule; targetRecordId: string }) {
    const response = await fetch(`/api/v1/omni-inbox/leads/${encodeURIComponent(id)}/module-sync`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${getAccessToken()}` },
      body: JSON.stringify(target),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.message || "Không thể lưu liên kết Lead với module đích.");
    return result.data as NonNullable<ExtendedLeadCard["moduleSync"]>;
  },

  async createLead(lead: CreateLeadInput): Promise<string> {
    const startedAt = Date.now();
    const res = await fetch("/api/v1/omni-inbox/leads", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${getAccessToken()}`,
      },
      body: JSON.stringify({
        ...lead,
        createdAt: Date.now(),
      }),
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error?.message || err.message || "Tạo Lead thất bại.");
    }

    const json = await res.json();
    const realId = json.data._id;
    logCrmTiming("create", startedAt, { id: realId });
    notifyLocalLeadChange();
    return realId;
  },

  async updateLead(id: string, lead: Partial<ExtendedLeadCard>): Promise<ExtendedLeadCard> {
    const startedAt = Date.now();

    const res = await fetch(`/api/v1/omni-inbox/leads/${id}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${getAccessToken()}`,
      },
      body: JSON.stringify({
        ...lead,
        updatedAt: Date.now(),
      }),
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.message || "Cập nhật Lead thất bại.");
    }

    const json = await res.json().catch(() => ({}));
    const updatedItem = json.data as CrmLeadRecord | undefined;
    const normalizedItem: ExtendedLeadCard = updatedItem
      ? { ...updatedItem, id: updatedItem._id || updatedItem.id || id }
      : { ...lead, id } as ExtendedLeadCard;

    logCrmTiming("update", startedAt, { id, fields: Object.keys(lead) });
    notifyLocalLeadChange();
    return normalizedItem;
  },

  async summarizeLeadChat(id: string, force = false): Promise<{ summary: LeadChatSummary; cached: boolean }> {
    const res = await fetch(`/api/v1/omni-inbox/leads/${encodeURIComponent(id)}/summarize-chat`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${getAccessToken()}`,
      },
      body: JSON.stringify({ force }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(json.message || "Không thể tóm tắt cuộc hội thoại.");
    }
    return {
      summary: json.data as LeadChatSummary,
      cached: Boolean(json.cached),
    };
  },

  async deleteLead(id: string): Promise<void> {
    const startedAt = Date.now();

    const res = await fetch(`/api/v1/omni-inbox/leads/${id}`, {
      method: "DELETE",
      headers: {
        "Authorization": `Bearer ${getAccessToken()}`,
      },
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.message || "Xóa Lead thất bại.");
    }

    logCrmTiming("delete", startedAt, { id });
    notifyLocalLeadChange();
  },

  async bulkUpdateLeads(updates: Array<{ id: string; lead: Partial<ExtendedLeadCard> }>): Promise<void> {
    const startedAt = Date.now();
    if (updates.length === 0) return;

    await Promise.all(
      updates.map(({ id, lead }) =>
        fetch(`/api/v1/omni-inbox/leads/${id}`, {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${getAccessToken()}`,
          },
          body: JSON.stringify({
            ...lead,
            updatedAt: Date.now(),
          }),
        }).then(async (res) => {
          if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            throw new Error(err.message || "Cập nhật thất bại.");
          }
        })
      )
    );
    logCrmTiming("bulkUpdate", startedAt, {
      count: updates.length,
      ids: updates.map(({ id }) => id),
    });
    notifyLocalLeadChange();
  },
};
