import { describe, expect, it } from "vitest";
import { evaluateTrainingQuiz } from "./trainingQuiz";

const questions = Array.from({ length: 10 }, (_, index) => ({ question: `Câu ${index + 1}`, options: ["Đúng", "Sai"], correctOptionIndex: 0 }));

describe("evaluateTrainingQuiz", () => {
  it("passes eight of ten answers at an 80 percent threshold", () => {
    expect(evaluateTrainingQuiz(questions, [0, 0, 0, 0, 0, 0, 0, 0, 1, 1], 80)).toMatchObject({ correctCount: 8, requiredCorrect: 8, scorePercent: 80, passed: true });
    expect(evaluateTrainingQuiz(questions, [0, 0, 0, 0, 0, 0, 0, 1, 1, 1], 80).passed).toBe(false);
  });

  it("keeps the previous all-correct rule for older courses", () => {
    expect(evaluateTrainingQuiz(questions, [0, 0, 0, 0, 0, 0, 0, 0, 0, 1]).passed).toBe(false);
  });

  it("rounds the required number of correct answers upward", () => {
    expect(evaluateTrainingQuiz(questions.slice(0, 3), [0, 0, 1], 80)).toMatchObject({ requiredCorrect: 3, passed: false });
  });
});
