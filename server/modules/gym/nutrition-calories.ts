export interface NutritionCalorieContext {
  bmr?: unknown;
  weight?: unknown;
  height?: unknown;
  age?: unknown;
  gender?: unknown;
  sessionsPerWeek?: unknown;
  goalType?: unknown;
  goalText?: unknown;
}

function positive(value: unknown): number | null {
  const number = Number(value);
  return value != null && value !== "" && Number.isFinite(number) && number > 0 ? number : null;
}

export function deriveNutritionCalorieTarget(context: NutritionCalorieContext): number | null {
  let bmr = positive(context.bmr);
  if (!bmr) {
    const weight = positive(context.weight);
    const height = positive(context.height);
    const age = positive(context.age);
    const gender = String(context.gender || "");
    if (!weight || !height || !age || (gender !== "MALE" && gender !== "FEMALE")) return null;
    bmr = 10 * weight + 6.25 * height - 5 * age + (gender === "MALE" ? 5 : -161);
  }
  if (bmr < 600 || bmr > 4000) return null;

  const sessions = positive(context.sessionsPerWeek) ?? 0;
  const activity = sessions >= 6 ? 1.6 : sessions >= 4 ? 1.5 : sessions >= 2 ? 1.35 : 1.2;
  const goalType = String(context.goalType || "");
  const goalText = String(context.goalText || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d");
  const adjustment = goalType === "WEIGHT_LOSS" || goalType === "FAT_LOSS" || /giam (can|mo)/.test(goalText)
    ? 0.9
    : goalType === "WEIGHT_GAIN" || goalType === "MUSCLE_GAIN" || /tang (can|co)/.test(goalText)
      ? 1.1
      : 1;
  return Math.round(Math.max(1200, Math.min(4000, bmr * activity * adjustment)) / 10) * 10;
}
