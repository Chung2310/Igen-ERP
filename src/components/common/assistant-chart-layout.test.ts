import { describe, expect, it } from "vitest";
import {
  DEFAULT_DOM_CHART_COLORS,
  computeCategoryYAxisWidth,
  computeXAxisLayout,
  computeYAxisWidth,
  formatCategoryAxisLabels,
  formatCompactAxisNumber,
  resolveChartColors,
  shouldCompactAxisValues,
  truncateChartLabel,
} from "./assistant-chart-layout";

describe("assistant-chart-layout", () => {
  it("keeps short labels horizontal with interval 0 when there is ample width", () => {
    const layout = computeXAxisLayout(["Q1", "Q2", "Q3", "Q4"], 800);
    expect(layout.angle).toBe(0);
    expect(layout.interval).toBe(0);
    expect(layout.textAnchor).toBe("middle");
  });

  it("rotates and shows every month label for 22 monthly columns on desktop width", () => {
    const labels = Array.from({ length: 22 }, (_, index) => {
      const year = index < 12 ? 2025 : 2026;
      const month = String((index % 12) + 1).padStart(2, "0");
      return `${year}-${month}`;
    });
    const layout = computeXAxisLayout(labels, 860);
    expect(layout.angle).toBe(-40);
    expect(layout.textAnchor).toBe("end");
    expect(layout.interval).toBe(0);
    expect(layout.xAxisHeight).toBeGreaterThanOrEqual(52);
  });

  it("never skips ticks and expands minPlotWidth for horizontal scrolling when columns are dense", () => {
    const labels = Array.from({ length: 60 }, (_, index) => `2026-01-${String((index % 28) + 1).padStart(2, "0")}`);
    const layout = computeXAxisLayout(labels, 400);
    expect(layout.angle).toBe(-40);
    expect(layout.interval).toBe(0);
    expect(layout.step).toBe(1);
    expect(layout.minPlotWidth).toBeGreaterThan(400);
  });

  it("compacts millions and billions cleanly and widens Y axis enough to avoid clipping", () => {
    const values = [0, 510_000_000, 875_210_000, 1_000_000_000];
    expect(shouldCompactAxisValues(values, "VND")).toBe(true);
    expect(shouldCompactAxisValues(values, "%")).toBe(false);
    expect(formatCompactAxisNumber(0, true)).toBe("0");
    expect(formatCompactAxisNumber(750_000_000, true)).toBe("750 tr");
    expect(formatCompactAxisNumber(1_000_000_000, true)).toBe("1 tỷ");
    expect(computeYAxisWidth(values, true)).toBeGreaterThanOrEqual(54);
    expect(computeYAxisWidth(values, false)).toBeGreaterThanOrEqual(110);
  });

  it("computes bounded horizontal category Y-axis width and truncates long labels", () => {
    expect(truncateChartLabel("Doanh thu thuần Quận 1", 10)).toBe("Doanh thu…");
    const width = computeCategoryYAxisWidth(["Chi nhánh Quận 1 - TP.HCM", "Chi nhánh Quận 3"], 800);
    expect(width).toBeGreaterThanOrEqual(88);
    expect(width).toBeLessThanOrEqual(Math.floor(800 * 0.36));
  });

  it("uses custom palette and chooses a contrasting highlight color", () => {
    const defaultColors = resolveChartColors({ palette: [], highlightColor: null, highlightLabels: ["2025-12"] });
    expect(defaultColors.palette[0]).toBe(DEFAULT_DOM_CHART_COLORS[0]);
    expect(defaultColors.highlightColor).not.toBe(defaultColors.palette[0]);

    const greenPalette = resolveChartColors({ palette: ["#16a34a"], highlightColor: null, highlightLabels: ["2025-12"] });
    expect(greenPalette.palette[0]).toBe("#16a34a");
    expect(greenPalette.highlightColor).toBe("#f59e0b");

    const amberPalette = resolveChartColors({ palette: ["#f59e0b"], highlightColor: null, highlightLabels: ["2025-12"] });
    expect(amberPalette.highlightColor).toBe("#e11d48");

    const customHighlight = resolveChartColors({ palette: ["#16a34a"], highlightColor: "#7c3aed", highlightLabels: ["2025-12"] });
    expect(customHighlight.highlightColor).toBe("#7c3aed");
  });

  it("compacts monthly and daily labels so year-bound series fit cleanly without skipping", () => {
    expect(formatCategoryAxisLabels(["2026-01", "2026-02", "2026-06"])).toEqual(["T1", "T2", "T6"]);
    expect(
      formatCategoryAxisLabels(["2024-10", "2024-11", "2024-12", "2025-01", "2025-02", "2026-01", "2026-05"]),
    ).toEqual(["T10/24", "T11", "T12", "T1/25", "T2", "T1/26", "T5"]);
    expect(formatCategoryAxisLabels(["2026-05-01", "2026-05-02"])).toEqual(["01/05", "02/05"]);

    const singleYearMonths = Array.from({ length: 12 }, (_, index) => `2026-${String(index + 1).padStart(2, "0")}`);
    const singleYearLayout = computeXAxisLayout(singleYearMonths, 780);
    expect(singleYearLayout.angle).toBe(0);
    expect(singleYearLayout.interval).toBe(0);
  });
});
