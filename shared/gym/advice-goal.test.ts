import { describe, expect, it } from "vitest";
import { resolveGymAdviceGoal } from "./advice-goal";

describe("gym advice goal priority", () => {
  const latest = { title: "Tăng cơ", type: "MUSCLE_GAIN", targetValue: 3, targetUnit: "kg" };

  it("prefers an explicitly entered goal over the latest published goal", () => {
    expect(resolveGymAdviceGoal("Chuẩn bị chạy 5 km", latest, "Giảm cân")).toBe("Chuẩn bị chạy 5 km");
  });

  it("uses the latest goal before the initial goal", () => {
    expect(resolveGymAdviceGoal("", latest, "Giảm cân")).toContain("Tăng cơ");
    expect(resolveGymAdviceGoal("", latest, "Giảm cân")).toContain("mục tiêu 3 kg");
  });

  it("uses the initial goal only when no published goal exists", () => {
    expect(resolveGymAdviceGoal("", null, "Giảm cân")).toBe("Giảm cân");
  });
});
