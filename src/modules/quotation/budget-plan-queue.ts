import { ApiError, api } from "./api";
import { aiProgress } from "./ai-progress";
import { userMessage } from "./user-message";

export interface BudgetPlanLine {
  catalogItemId: string;
  sku: string;
  name: string;
  unit: string;
  unitPrice: number;
  currency: string;
  quantity: number | null;
  lineTotal: number | null;
  reason: string;
  quantityBasis?: "measured" | "estimated";
  quantityNote?: string;
}

export interface BudgetPlanResult {
  scope: string;
  budget: number;
  currency: string;
  lines: BudgetPlanLine[];
  knownTotal: number | null;
  total: number | null;
  difference: number | null;
  questions: string[];
  missingProducts: string[];
  assumptions: string[];
  scenario?: { area?: number; floors?: number };
  provisional?: boolean;
  clarifications?: Array<{ question: string; answer: string }>;
  assumptionConfirmations?: boolean[];
}

export interface SavedBudgetPlan {
  id: string;
  input: { description: string; budget: number; area?: number; floors?: number };
  result: BudgetPlanResult;
  createdAt: string;
}

export interface PendingBudgetPlanJob {
  id: string;
  description: string;
  budget: number;
  status: "running" | "completed" | "failed";
  startedAt: number;
  completedAt?: number;
  plan?: SavedBudgetPlan;
  error?: string;
}

export type BudgetPlanJobOutcome =
  | { status: "completed"; plan: SavedBudgetPlan }
  | { status: "failed"; error: string }
  | { status: "aborted" };

let nextJobId = 0;
let jobs: PendingBudgetPlanJob[] = [];
const listeners = new Set<() => void>();

function publish(next: PendingBudgetPlanJob[]) {
  jobs = next;
  listeners.forEach((listener) => listener());
}

export const budgetPlanQueue = {
  getSnapshot: () => jobs,
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  dismiss: (id: string) => {
    publish(jobs.filter((job) => job.id !== id));
  },
  clearFinished: () => {
    publish(jobs.filter((job) => job.status === "running"));
  },
  reset: () => {
    if (jobs.length > 0) publish([]);
  },
};

aiProgress.onReset(() => {
  budgetPlanQueue.reset();
});

export function startBudgetPlanJob(params: {
  description: string;
  budget: number;
  onAiUsed?: () => void;
}): { jobId: string; promise: Promise<BudgetPlanJobOutcome> } {
  const jobId = `bp-job-${++nextJobId}`;
  const entry: PendingBudgetPlanJob = {
    id: jobId,
    description: params.description,
    budget: params.budget,
    status: "running",
    startedAt: Date.now(),
  };

  publish([entry, ...jobs].slice(0, 20));

  const promise: Promise<BudgetPlanJobOutcome> = api<SavedBudgetPlan>("/api/budget-plans/suggest", {
    method: "POST",
    body: JSON.stringify({
      description: params.description,
      budget: params.budget,
    }),
  })
    .then((saved) => {
      params.onAiUsed?.();
      publish(
        jobs.map((job) =>
          job.id === jobId
            ? { ...job, status: "completed", plan: saved, completedAt: Date.now(), error: undefined }
            : job,
        ),
      );
      return { status: "completed" as const, plan: saved };
    })
    .catch((cause) => {
      if (cause instanceof Error && cause.name === "AbortError") {
        publish(jobs.filter((job) => job.id !== jobId));
        return { status: "aborted" as const };
      }
      if (cause instanceof ApiError && cause.status === 429) {
        params.onAiUsed?.();
      }
      const message = userMessage(cause, "Không thể tạo phương án sơ bộ.");
      publish(
        jobs.map((job) =>
          job.id === jobId
            ? { ...job, status: "failed", error: message, completedAt: Date.now() }
            : job,
        ),
      );
      return { status: "failed" as const, error: message };
    });

  return { jobId, promise };
}
