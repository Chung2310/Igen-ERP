export const STRATEGY_BATCH_SIZE = 7;
// The shared client gives the primary half of timeoutMs and the fallback a fresh timeoutMs.
const modelTimeoutMs = 4 * 60_000;
const attemptBudgetMs = modelTimeoutMs + modelTimeoutMs / 2;
export const creationIdleTimeoutMs = attemptBudgetMs + 2 * 60_000;

export function campaignModelTimeouts() {
  const timeoutMs = 5 * 60_000;
  return { timeoutMs, timeoutPerModel: true, deadlineAt: Date.now() + 2 * timeoutMs };
}

export function planningTimeouts() {
  return { timeoutMs: modelTimeoutMs, deadlineAt: Date.now() + attemptBudgetMs };
}

export type ReportProgress = (message: string) => Promise<void>;

export function temporaryPlanningError(error: unknown) {
  const e = error as { status?: number; name?: string; providerCode?: string; code?: string };
  return [408, 429, 502, 503, 504].includes(e?.status ?? 0)
    || (error instanceof Error && /deadline exceeded|fetch failed|timed out/i.test(error.message))
    || ["TimeoutError", "AbortError"].includes(e?.name ?? "")
    || ["ETIMEDOUT", "ECONNRESET"].includes(e?.code ?? "")
    || e?.providerCode === "INVALID_JSON_COMPLETION" || e?.providerCode === "INCOMPLETE_PLAN";
}

type Plan<T> = { campaignTitle: string; contentPillars: string[]; slots: T[] };

export async function planInBatches<S, T extends { topicBrief: string; writingStyle?: string }>(
  schedule: S[],
  generate: (batch: S[], context: string, retry: boolean) => Promise<Plan<T>>,
  report?: ReportProgress,
): Promise<Plan<T>> {
  const plan: Plan<T> = { campaignTitle: "", contentPillars: [], slots: [] };
  for (let i = 0; i < schedule.length; i += STRATEGY_BATCH_SIZE) {
    const batch = schedule.slice(i, i + STRATEGY_BATCH_SIZE);
    const range = `bài ${i + 1}–${i + batch.length} trong ${schedule.length} bài`;
    const saved = new Map<number, T>();
    for (let attempt = 0; attempt < 2; attempt++) {
      const pending = batch.map((_, index) => index).filter(index => !saved.has(index));
      const context = !plan.slots.length && !saved.size ? "" : `Giữ chủ đề và các trụ cột trước đó, tránh lặp ý: ${JSON.stringify({
        campaignTitle: plan.campaignTitle, contentPillars: plan.contentPillars,
        recentStyles: [...plan.slots.slice(-10), ...saved.values()].slice(-10).map(slot => slot.writingStyle).filter(Boolean),
        recentTopics: [...plan.slots.slice(-10), ...saved.values()].slice(-10).map(slot => slot.topicBrief.slice(0, 180)),
      })}`;
      await report?.(attempt ? `Đang thử lại ${pending.length} bài còn thiếu trong nhóm ${range}…` : `Đang lập kế hoạch cho ${range}…`);
      try {
        const result = await generate(pending.map(index => batch[index]),
          `Chiến dịch gồm ${schedule.length} bài. Chỉ lập ${pending.length} bài trong lịch bên dưới. ${context}`, attempt > 0);
        result.slots.forEach((slot, index) => {
          if (index < pending.length && slot.topicBrief.trim()) saved.set(pending[index], slot);
        });
        if (!plan.campaignTitle && saved.size) {
          plan.campaignTitle = result.campaignTitle;
          plan.contentPillars = result.contentPillars;
        }
        if (saved.size !== batch.length) {
          throw Object.assign(new Error(`AI trả về ${saved.size}/${batch.length} bài có chủ đề.`), { providerCode: "INCOMPLETE_PLAN" });
        }
        plan.slots.push(...batch.map((_, index) => saved.get(index)!));
        break;
      } catch (error) {
        if (schedule.length === 1 || !temporaryPlanningError(error) || attempt) throw error;
        await new Promise(resolve => setTimeout(resolve, 1000));
      }
    }
  }
  return plan;
}

export function isCampaignTimeout(error: unknown) {
  const e = error as { name?: string; code?: string; message?: string; status?: number };
  return e?.name === "TimeoutError" || e?.code === "ETIMEDOUT" || e?.status === 408 || e?.status === 504
    || /deadline exceeded|timed out/i.test(e?.message ?? "");
}
