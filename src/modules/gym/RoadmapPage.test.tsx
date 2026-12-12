// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import RoadmapPage from "./RoadmapPage";
import { generateSmartRoadmap } from "./roadmapGenerator";
import { deriveGoalDurationWeeks } from "../../../shared/gym/advice-goal";
import type { GymApi } from "./api";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Goal-driven roadmap duration", () => {
  it("derives weeks from goal deadline, explicit durationWeeks, or Vietnamese title", () => {
    expect(
      deriveGoalDurationWeeks({ deadline: "2027-01-22" }, "2026-12-11"),
    ).toBe(6);
    expect(
      deriveGoalDurationWeeks({ deadline: "2027-02-05" }, "2026-12-11"),
    ).toBe(8);
    expect(
      deriveGoalDurationWeeks({ durationWeeks: 10, deadline: "2027-05-01" }, "2026-12-11"),
    ).toBe(10);
    expect(
      deriveGoalDurationWeeks({ title: "Giảm mỡ trong 6 tuần", deadline: "2020-01-01" }, "2026-12-11"),
    ).toBe(6);
    expect(deriveGoalDurationWeeks({ title: "Giữ dáng", deadline: "2020-01-01" }, "2026-12-11")).toBeNull();
  });

  it("generates quick sports-science roadmaps for any 1..52 week goal without clamping to 4..24", () => {
    const shortPlan = generateSmartRoadmap(
      { _id: "c1", fullName: "Minh" },
      null,
      { type: "FAT_LOSS", targetValue: 1, targetUnit: "kg", durationWeeks: 2, sessionsPerWeek: 3 },
    );
    expect(shortPlan.strategy.estimatedWeeks).toBe(2);
    expect(shortPlan.phases.flatMap((p) => p.weeks.map((w) => w.week))).toEqual([1, 2]);

    const longPlan = generateSmartRoadmap(
      { _id: "c1", fullName: "Minh" },
      null,
      { type: "MUSCLE_GAIN", targetValue: 5, targetUnit: "kg", durationWeeks: 30, sessionsPerWeek: 4 },
    );
    expect(longPlan.strategy.estimatedWeeks).toBe(30);
    expect(longPlan.phases.reduce((sum, p) => sum + p.durationWeeks, 0)).toBe(30);
  });

  it("prefills durationWeeks from the customer's published goal instead of 12 weeks", async () => {
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Ho_Chi_Minh" });
    const addDays = (days: number) => {
      const d = new Date(`${today}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() + days);
      return d.toISOString().slice(0, 10);
    };

    const customerId = "65f000000000000000000001";
    const goal6WeeksId = "65f000000000000000000011";
    const goal10WeeksId = "65f000000000000000000012";

    const request = vi.fn(async (path: string, method = "GET", body?: unknown) => {
      if (path.startsWith("/customers?")) {
        return {
          data: [{ _id: customerId, fullName: "Nguyễn Văn A", phone: "0901234567" }],
          meta: { page: 1, limit: 200, total: 1, totalPages: 1 },
        };
      }
      if (path === `/customers/${customerId}`) {
        return { _id: customerId, fullName: "Nguyễn Văn A", gender: "MALE" };
      }
      if (path.startsWith("/measurements?")) {
        return {
          data: [{ _id: "m1", weight: 72, bodyFatPercentage: 22, muscleMass: 32, bmr: 1650 }],
          meta: { page: 1, limit: 1, total: 1, totalPages: 1 },
        };
      }
      if (path.startsWith("/goals?")) {
        return {
          data: [
            {
              _id: goal6WeeksId,
              title: "Giảm 3kg trong 6 tuần",
              type: "FAT_LOSS",
              targetValue: 3,
              targetUnit: "kg",
              deadline: addDays(42),
              sessionsPerWeek: 4,
              status: "PUBLISHED",
            },
            {
              _id: goal10WeeksId,
              title: "Tăng cơ 10 tuần",
              type: "MUSCLE_GAIN",
              targetValue: 2,
              targetUnit: "kg",
              deadline: addDays(70),
              sessionsPerWeek: 5,
              status: "PUBLISHED",
            },
          ],
          meta: { page: 1, limit: 20, total: 2, totalPages: 1 },
        };
      }
      if (path.startsWith("/roadmaps?")) {
        return { data: [], meta: { page: 1, limit: 6, total: 0, totalPages: 1 } };
      }
      if (path === "/roadmaps/generate" && method === "POST") {
        return {
          title: "Lộ trình AI 6 tuần",
          strategy: { estimatedWeeks: 6, sessionsPerWeek: 4 },
          phases: [
            {
              order: 1,
              name: "Phase 1",
              durationWeeks: 6,
              goals: ["Giảm mỡ"],
              weeks: Array.from({ length: 6 }, (_, i) => ({
                week: i + 1,
                focus: `Tuần ${i + 1}`,
                sessionTargets: 4,
              })),
            },
          ],
          bodyEcho: body,
        };
      }
      return { data: [], meta: { page: 1, limit: 20, total: 0, totalPages: 1 } };
    });

    const api = {
      request,
      save: vi.fn(),
      remove: vi.fn(),
    } as unknown as GymApi;

    render(<RoadmapPage api={api} canWrite customerId={customerId} />);

    fireEvent.click(screen.getByRole("button", { name: /Tạo roadmap/i }));

    const durationInput = (await screen.findByLabelText(/Thời gian dự kiến \(Tuần\)/i)) as HTMLInputElement;
    await waitFor(() => {
      expect(durationInput.value).toBe("6");
    });

    fireEvent.click(screen.getByRole("button", { name: /^Tạo lộ trình$/i }));

    await waitFor(() => {
      const generateCall = request.mock.calls.find(
        ([path, method]) => path === "/roadmaps/generate" && method === "POST",
      );
      expect(generateCall).toBeTruthy();
      expect(generateCall?.[2]).toMatchObject({
        customerId,
        goalId: goal6WeeksId,
        durationWeeks: undefined,
        sessionsPerWeek: undefined,
      });
    });
  });
});
