export interface GymAdviceGoal extends Record<string, unknown> {
  title?: unknown;
  type?: unknown;
  targetValue?: unknown;
  targetUnit?: unknown;
  targetWeight?: unknown;
  targetBodyFat?: unknown;
  deadline?: unknown;
  targetDate?: unknown;
  durationWeeks?: unknown;
  sessionsPerWeek?: unknown;
  cardioNotes?: unknown;
  evaluationNotes?: unknown;
}

export function deriveGoalDurationWeeks(
  goal: GymAdviceGoal | null | undefined,
  startDate?: string | null,
): number | null {
  if (!goal) return null;
  const explicitWeeks = Number(goal.durationWeeks);
  if (Number.isFinite(explicitWeeks) && explicitWeeks >= 1) {
    return Math.min(52, Math.max(1, Math.round(explicitWeeks)));
  }
  const rawDeadline = goal.deadline || goal.targetDate;
  if (typeof rawDeadline === "string" && /^\d{4}-\d{2}-\d{2}/.test(rawDeadline.trim())) {
    const deadlineIso = rawDeadline.trim().slice(0, 10);
    const startIso =
      typeof startDate === "string" && /^\d{4}-\d{2}-\d{2}/.test(startDate.trim())
        ? startDate.trim().slice(0, 10)
        : new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Ho_Chi_Minh" });
    const startMs = Date.parse(`${startIso}T00:00:00Z`);
    const deadlineMs = Date.parse(`${deadlineIso}T00:00:00Z`);
    if (Number.isFinite(startMs) && Number.isFinite(deadlineMs)) {
      const diffDays = Math.round((deadlineMs - startMs) / 86_400_000);
      if (diffDays > 0) {
        return Math.min(52, Math.max(1, Math.ceil(diffDays / 7)));
      }
    }
  }
  const title = String(goal.title || "").trim();
  if (title) {
    const weekMatch = title.match(/\b(\d{1,2})\s*(?:tuần|tuan|weeks?)\b/i);
    if (weekMatch) {
      const weeks = Number(weekMatch[1]);
      if (Number.isFinite(weeks) && weeks >= 1) {
        return Math.min(52, Math.max(1, Math.round(weeks)));
      }
    }
    const monthMatch = title.match(/\b(\d{1,2})\s*(?:tháng|thang|months?)\b/i);
    if (monthMatch) {
      const months = Number(monthMatch[1]);
      if (Number.isFinite(months) && months >= 1) {
        return Math.min(52, Math.max(1, Math.round(months * 4)));
      }
    }
  }
  return null;
}

const goalTypeLabels: Record<string, string> = {
  WEIGHT_LOSS: "Giảm cân",
  FAT_LOSS: "Giảm mỡ",
  WEIGHT_GAIN: "Tăng cân",
  MUSCLE_GAIN: "Tăng cơ",
  RECOMPOSITION: "Tái cấu trúc cơ thể",
  FITNESS: "Thể lực",
};

export function formatGymAdviceGoal(goal: GymAdviceGoal | null | undefined): string {
  if (!goal) return "";
  const type = String(goal.type || "").trim();
  const deadline = goal.deadline || goal.targetDate;
  return [
    String(goal.title || "").trim(),
    type && `loại: ${goalTypeLabels[type] || type}`,
    goal.targetValue != null && `mục tiêu ${goal.targetValue}${goal.targetUnit ? ` ${String(goal.targetUnit).trim()}` : ""}`,
    goal.targetWeight != null && `cân nặng mục tiêu ${goal.targetWeight}kg`,
    goal.targetBodyFat != null && `% mỡ mục tiêu ${goal.targetBodyFat}%`,
    deadline && `hạn ${String(deadline).slice(0, 10)}`,
    goal.sessionsPerWeek != null && `${goal.sessionsPerWeek} buổi/tuần`,
    goal.cardioNotes && String(goal.cardioNotes).trim() && `cardio: ${String(goal.cardioNotes).trim()}`,
    goal.evaluationNotes && String(goal.evaluationNotes).trim() && `đánh giá: ${String(goal.evaluationNotes).trim()}`,
  ].filter(Boolean).join(" — ");
}

export function resolveGymAdviceGoal(
  explicitGoal: unknown,
  latestGoal: GymAdviceGoal | null | undefined,
  initialGoal: unknown,
): string {
  return String(explicitGoal || "").trim()
    || formatGymAdviceGoal(latestGoal)
    || String(initialGoal || "").trim();
}
