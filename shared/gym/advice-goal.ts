export interface GymAdviceGoal extends Record<string, unknown> {
  title?: unknown;
  type?: unknown;
  targetValue?: unknown;
  targetUnit?: unknown;
  targetWeight?: unknown;
  targetBodyFat?: unknown;
  deadline?: unknown;
  targetDate?: unknown;
  sessionsPerWeek?: unknown;
  cardioNotes?: unknown;
  evaluationNotes?: unknown;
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
