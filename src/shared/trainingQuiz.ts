import type { QuizQuestion } from "../types";

export function trainingPassingScorePercent(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 1 && value <= 100
    ? value
    : 100;
}

export function evaluateTrainingQuiz(questions: QuizQuestion[], answers: number[], passingScorePercent?: number) {
  const threshold = trainingPassingScorePercent(passingScorePercent);
  const correctCount = questions.reduce((count, question, index) => count + Number(answers[index] === question.correctOptionIndex), 0);
  const requiredCorrect = Math.ceil(questions.length * threshold / 100);
  return {
    correctCount,
    requiredCorrect,
    scorePercent: questions.length ? Math.round(correctCount * 100 / questions.length) : 0,
    passed: questions.length > 0 && correctCount >= requiredCorrect,
    errors: questions.map((question, index) => answers[index] !== question.correctOptionIndex),
    threshold,
  };
}
