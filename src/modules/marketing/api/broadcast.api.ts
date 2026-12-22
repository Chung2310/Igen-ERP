import { getAccessToken } from "../../../services/authService";
import { parseApiErrorResponse } from "../../../services/apiClientError";
import { withRequestTimeout } from "../../../utils/requestTimeout";
export type BroadcastSource = "retail" | "student" | "worker";
export type BroadcastAudience = { total: number; sendable: number; skipped: number };
export type LegacyBroadcast = { _id: string; title: string; content: string; recipientCount: number; createdAt: string };
export type BroadcastRecipient = { name: string; email: string; subject: string; text: string; status: "queued" | "sending" | "sent" | "failed" | "skipped"; error?: string };
export type Broadcast = { _id: string; title: string; content: string; source: BroadcastSource; status: "draft" | "queued" | "sending" | "completed" | "interrupted"; recipients: BroadcastRecipient[]; createdAt: string; sendAt?: string | null };
async function request<T>(source: BroadcastSource, branchId: string, path = "", body?: unknown): Promise<T> {
  return withRequestTimeout(async signal => {
  const response = await fetch(`/api/v1/marketing/notifications/${source}${path}`, {
    signal, method: body ? "POST" : "GET", headers: { "Content-Type": "application/json", Authorization: `Bearer ${getAccessToken() || ""}`, ...(branchId ? { "x-branch-id": branchId } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!response.ok) throw await parseApiErrorResponse(response);
  return (await response.json()).data;
  }, 20_000, "Kết nối quá lâu. Vui lòng thử lại cùng yêu cầu; hệ thống sẽ kiểm tra để tránh tạo đợt gửi trùng.");
}
export const broadcastApi = {
  audience: (source: BroadcastSource, branchId: string, group: string, search: string) => request<BroadcastAudience>(source, branchId, `/audience?${new URLSearchParams({ group, search })}`),
  list: (source: BroadcastSource, branchId: string) => request<Broadcast[]>(source, branchId),
  legacy: (source: BroadcastSource, branchId: string) => request<LegacyBroadcast[]>(source, branchId, "/legacy"),
  preview: (source: BroadcastSource, branchId: string, body: { title: string; content: string; search: string; requestKey: string; group?: string; sendAt?: string | null }) => request<Broadcast>(source, branchId, "/preview", body),
  send: (source: BroadcastSource, branchId: string, id: string) => request<Broadcast>(source, branchId, `/${encodeURIComponent(id)}/send`, {}),
};
