import { superAdminRequest } from "./superAdminRequest";
export type ServicePlan = { limits?: import("../shared/erpLimits").Limits; _id: string; code: string; name: string; description: string; priceVnd: number; durationDays: number; modules: string[]; active: boolean; updatedAt: string };
export type ServiceSubscription = { contract?: import("../shared/erpLimits").Contract; next?: { startsAt: string }; planId: string; planName: string; priceVnd: number; modules: string[]; startsAt: string; expiresAt: string; status: "active" | "cancelled" | "expired" };
export type ServicePlanInput = Pick<ServicePlan, "limits" | "code" | "name" | "description" | "priceVnd" | "durationDays" | "modules" | "active"> & { reason: string; updatedAt?: string };
export type PublicErpPurchaseOrder = {
  change?: { kind: "renew" | "expand" | "next"; companyCode: string };
  orderCode: number;
  planName: string;
  payment: "month" | "year" | "two-years" | "three-years";
  months: number;
  scale: { employees: number; operators: number; sales: number; branches: number };
  industryPackage: { name: string; monthlyPrice: number; totalPrice: number };
  entitledModules: string[];
  discountRate: number;
  discountVnd: number;
  amountVnd: number;
  customer: { companyName: string; contactName: string; email: string; phone: string; taxCode: string };
  status: "pending_payment" | "paid_pending_activation" | "activated" | "payment_failed";
  accountSetupEmailStatus: "not_required" | "pending" | "sent" | "failed";
  provisioningIssue: string;
  paidAt: string | null;
  activatedAt: string | null;
  activatedBy: string;
  activatedCompanyCode: string;
  activationReason: string;
  createdAt: string;
};
const root = "/api/v1/super-admin";
const pendingMutations = new Map<string, string>();
async function mutate(path: string, method: string, body: unknown) {
  const payload = JSON.stringify(body);
  const fingerprint = `${method}:${path}:${payload}`;
  const key = pendingMutations.get(fingerprint) || crypto.randomUUID();
  pendingMutations.set(fingerprint, key);
  try {
    const result = await superAdminRequest(root + path, {
      method, headers: { "idempotency-key": key }, body: payload, suppressSuccessToast: true,
    });
    if (!result?.actionId) throw new TypeError("Chưa xác nhận được kết quả cấp gói. Hãy tải lại trước khi thao tác tiếp.");
    pendingMutations.delete(fingerprint);
    return result;
  } catch (error) {
    const status = (error as { status?: number })?.status;
    if (status && status >= 400 && status < 500 && status !== 408) pendingMutations.delete(fingerprint);
    throw error;
  }
}
export const servicePlanAdminService = {
  usage: (code: string) => superAdminRequest(root + "/tenants/" + encodeURIComponent(code) + "/limits"),
  setLimits: (code: string, body: unknown) => mutate("/tenants/" + encodeURIComponent(code) + "/limits", "PUT", body),
  plans: async () => (await superAdminRequest(root + "/service-plans")).plans as ServicePlan[],
  purchaseOrders: async () => (await superAdminRequest(root + "/purchase-orders")).orders as PublicErpPurchaseOrder[],
  markPurchaseActivated: (orderCode: number, companyCode: string, reason: string) =>
    mutate(`/purchase-orders/${orderCode}/activation`, "POST", { companyCode, reason }),
  current: async (code: string) => (await superAdminRequest(root + `/tenants/${encodeURIComponent(code)}/service-plan`)).subscription as ServiceSubscription | null,
  save: (input: ServicePlanInput, id?: string) => mutate(`/service-plans${id ? "/" + encodeURIComponent(id) : ""}`, id ? "PUT" : "POST", input),
  assignStandard: (code: string, selection: import("../shared/erpGrant").StandardGrant, reason: string, current: ServiceSubscription | null) =>
    mutate("/tenants/" + encodeURIComponent(code) + "/service-plan/standard", "POST", {
      selection, reason, expectedStartsAt: current?.startsAt ?? null, expectedRevision: current?.contract?.revision ?? null,
    }),
  assign: (code: string, planId: string, reason: string, expectedStartsAt: string | null, planUpdatedAt: string) =>
    mutate(`/tenants/${encodeURIComponent(code)}/service-plan`, "POST", { planId, reason, expectedStartsAt, planUpdatedAt }),
  cancel: (code: string, reason: string, expectedStartsAt: string) =>
    mutate(`/tenants/${encodeURIComponent(code)}/service-plan`, "DELETE", { reason, expectedStartsAt }),
};
