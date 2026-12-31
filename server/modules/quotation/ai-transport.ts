import { hasAdvancedFeatures, hasCompleteFeatures } from "../../service/erp-features";
import { aiSubscriptionService, billAiCall, getAiUsageContext, withAiUsage } from "../../service/ai-usage.service";
import { assertQuotationPermission, quotationContexts, quotationContext } from "./context";
import { connectDatabase } from "./db";
import { config } from "./config";
import { fetchOpenRouter } from "../../service/openrouter-transport";

const quotationOperationCredits = (kind: string) => {
  if (kind === "price_list_import") return 10;
  if (/^(estimate_|budget_plan_)/.test(kind)) return 5;
  if (/^(contract_|acceptance_|settlement_)/.test(kind)) return 3;
  if (/^(customer_quote_|quote_)/.test(kind)) return 2;
  return 1;
};

/** Sandbox cleanup is platform overhead, separate from the user's AI allowance. */
export async function runQuotationMaintenance<T>(work: () => Promise<T>): Promise<T> {
  const context = quotationContexts.getStore();
  if (!context) return work();
  let succeeded = false;
  try {
    const result = await quotationContexts.run({ ...context, aiMaintenance: true }, work);
    succeeded = true;
    return result;
  } finally {
    try { await (await connectDatabase()).collection("auditLogs").insertOne({ companyId: context.scopeId, actorId: context.actorId, action: "ai_sandbox_cleanup", succeeded, createdAt: new Date() }); } catch { /* Cleanup must not change the business operation's result. */ }
  }
}

export async function runQuotationAi<T>(kind: string, work: () => Promise<T>): Promise<T> {
  const context = quotationContext();
  assertQuotationPermission("quotation-ai:manage");
  // Also check edits and deferred exports that do not enter through the creation route.
  if (/^(estimate_|budget_plan_|quote_request_|acceptance_|settlement_)/.test(kind) && !await hasCompleteFeatures(context.companyCode)) {
    throw Object.assign(new Error("Tính năng này cần gói Toàn diện."), { statusCode: 403 });
  }
  if (kind.startsWith("contract_") && !await hasAdvancedFeatures(context.companyCode)) {
    throw Object.assign(new Error("Hợp đồng cần gói Nâng cao hoặc Toàn diện."), { statusCode: 403 });
  }
  await aiSubscriptionService.available(context.companyCode, 1, context.actorId);
  const billingDepth = getAiUsageContext()?.billingDepth;
  return quotationContexts.run({ ...context, aiKind: kind }, () =>
    withAiUsage({ companyCode: context.companyCode, userId: context.actorId, billingDepth }, () =>
      billAiCall(
        `quotation.${kind}`,
        config.openRouterDocumentModel,
        work,
        { creditCost: quotationOperationCredits(kind) },
      ),
    ),
  );
}

/** Meter provider operations, not downloads or retries of ledger writes. Unit fixtures may inject fetch without a request scope. */
export async function quotationFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
  const isOpenRouterGeneration = url.hostname === "openrouter.ai" && /\/v1\/(?:chat\/completions|responses)$/.test(url.pathname);
  const send = () => isOpenRouterGeneration && !(input instanceof Request)
    ? fetchOpenRouter(url.href, init)
    : globalThis.fetch(input, init);
  const context = quotationContexts.getStore();
  if (!context || !isOpenRouterGeneration) return send();
  assertQuotationPermission("quotation-ai:manage");
  if (context.aiMaintenance) return send();
  let model = "";
  try { model = JSON.parse(typeof init?.body === "string" ? init.body : "{}").model || ""; } catch { /* Provider validation handles malformed JSON. */ }
  const billingDepth = getAiUsageContext()?.billingDepth;
  return withAiUsage({ companyCode: context.companyCode, userId: context.actorId, billingDepth }, async () => {
    let rejectedResponse: Response | undefined;
    try {
      return await billAiCall(`quotation.${context.aiKind || "document"}`, model, async () => {
        const response = await send();
        if (!response.ok) {
          rejectedResponse = response;
          const busy = [429, 502, 503, 504].includes(response.status);
          throw Object.assign(
            new Error(busy
              ? "Hệ thống AI hiện đang bận hoặc quá tải. Vui lòng thử lại sau ít phút."
              : "Hệ thống AI đang tạm gián đoạn. Vui lòng thử lại sau ít phút."),
            { statusCode: response.status === 429 ? 429 : 502 },
          );
        }
        // Read inside the billable operation, including a possible stream failure.
        const body = await response.arrayBuffer();
        return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
      });
    } catch (error) {
      // Release the hold on a rejected call while preserving provider status/body for the engine's retry policy.
      if (rejectedResponse) return rejectedResponse;
      throw error;
    }
  });
}
