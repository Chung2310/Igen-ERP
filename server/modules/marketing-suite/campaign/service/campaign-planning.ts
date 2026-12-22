export const STRATEGY_BATCH_SIZE = 10;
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

export async function planInBatches<S, T extends { topicBrief: string }>(
  schedule: S[],
  generate: (batch: S[], context: string) => Promise<Plan<T>>,
  report?: ReportProgress,
): Promise<Plan<T>> {
  const plan: Plan<T> = { campaignTitle: "", contentPillars: [], slots: [] };
  for (let i = 0; i < schedule.length; i += STRATEGY_BATCH_SIZE) {
    const batch = schedule.slice(i, i + STRATEGY_BATCH_SIZE);
    const range = `bài ${i + 1}–${i + batch.length} trong ${schedule.length} bài`;
    const context = i === 0 ? "" : `Giữ chủ đề và các trụ cột trước đó, tránh lặp ý: ${JSON.stringify({
      campaignTitle: plan.campaignTitle, contentPillars: plan.contentPillars,
      recentTopics: plan.slots.slice(-10).map(slot => slot.topicBrief.slice(0, 180)),
    })}`;
    for (let attempt = 0; attempt < 2; attempt++) {
      await report?.(`${attempt ? "Đang thử lại" : "Đang lập kế hoạch cho"} ${range}…`);
      try {
        const result = await generate(batch, `Đây là nhóm ${range}. ${context}`);
        const complete = result.slots.filter(slot => slot.topicBrief.trim()).length;
        if (result.slots.length !== batch.length || complete !== batch.length) {
          throw Object.assign(new Error(`AI trả về ${complete}/${batch.length} bài có chủ đề.`), { providerCode: "INCOMPLETE_PLAN" });
        }
        if (!i) {
          plan.campaignTitle = result.campaignTitle;
          plan.contentPillars = result.contentPillars;
        }
        plan.slots.push(...result.slots);
        break;
      } catch (error) {
        if (schedule.length === 1 || !temporaryPlanningError(error) || attempt) throw error;
        await new Promise(resolve => setTimeout(resolve, 1000));
      }
    }
  }
  return plan;
}
