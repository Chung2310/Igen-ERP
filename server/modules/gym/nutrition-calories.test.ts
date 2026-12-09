import { describe, expect, it } from "vitest";
import { deriveNutritionCalorieTarget } from "./nutrition-calories";

describe("one-click nutrition calories", () => {
  it("uses the latest InBody BMR and published goal activity", () => {
    expect(deriveNutritionCalorieTarget({ bmr: 1600, sessionsPerWeek: 4, goalType: "FAT_LOSS" })).toBe(2160);
  });

  it("can estimate BMR from current measurements when InBody omits it", () => {
    expect(deriveNutritionCalorieTarget({ weight: 70, height: 170, age: 30, gender: "MALE", goalText: "Tăng cơ" })).toBe(2140);
  });

  it("does not invent a personal calorie target without measurements", () => {
    expect(deriveNutritionCalorieTarget({ goalText: "Giảm mỡ" })).toBeNull();
  });
});
