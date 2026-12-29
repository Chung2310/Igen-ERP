import { AsyncLocalStorage } from "node:async_hooks";

// Optional, request-scoped accounting. Never forward messages or identifiers.
export type ModelUsage = { calls: number; priced: number; cost: number };
export const modelUsage = new AsyncLocalStorage<ModelUsage>();

export function observeModelUsage(cost: unknown) {
  const usage = modelUsage.getStore();
  if (!usage) return;
  usage.calls++;
  if (typeof cost === "number" && Number.isFinite(cost) && cost >= 0) {
    usage.priced++;
    usage.cost += cost;
  }
}
