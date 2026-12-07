// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import type { GymApi } from "./api";
import WorkoutStudio, { fromRecord } from "./WorkoutStudio";

afterEach(cleanup);

test("AI schedule keeps per-exercise timing and a new studio draft is unsaved", () => {
  const schedule = [{
    day: 1,
    exercises: [
      { name: "Squat", startMinute: 0, durationMinutes: 45 },
      { name: "Plank", startMinute: 45, durationMinutes: 45 },
    ],
  }];
  expect(fromRecord(undefined, schedule).map(({ startMinute, durationMinutes }) => [startMinute, durationMinutes]))
    .toEqual([[0, 45], [45, 45]]);

  const request = vi.fn().mockResolvedValue({ data: [], meta: { page: 1, limit: 100, total: 0, totalPages: 1 } });
  render(<WorkoutStudio
    api={{ request } as unknown as GymApi}
    initialValues={{ title: "Giáo án AI", goal: "Giảm mỡ", minutesPerSession: 90 }}
    initialSchedule={schedule}
    onBack={() => {}}
    onSaved={() => {}}
  />);
  expect(screen.getByText("Chưa lưu")).toBeTruthy();
  expect(screen.getByText("2 bài tập · 90 phút")).toBeTruthy();
});

test("legacy schedule uses the known session duration when exercises have no timing", () => {
  const items = fromRecord(undefined, [{
    day: 1,
    exercises: [{ name: "Squat" }, { name: "Plank" }],
  }], 90);
  expect(items.map(({ startMinute, durationMinutes }) => [startMinute, durationMinutes]))
    .toEqual([[0, 45], [45, 45]]);
});
