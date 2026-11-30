import { describe, expect, it } from "vitest";
import { defaultAssistantChartPrompt } from "../../src/shared/assistant-chart";
import {
  applyChartDataEdits,
  normalizeHexColor,
  resolveEditedColors,
  resolveStudioChartPrompt,
  sanitizeChartPalette,
  studioChartEditSchema,
  studioChartRequestSchema,
} from "./studio-charts";

describe("studio chart prompts", () => {
  it("allows the prompt to be omitted or left blank", () => {
    expect(studioChartRequestSchema.validate({}).error).toBeUndefined();
    expect(studioChartRequestSchema.validate({ prompt: "   " }).error).toBeUndefined();
  });

  it("uses the built-in data analysis prompt when the user leaves it blank", () => {
    expect(resolveStudioChartPrompt(undefined)).toBe(defaultAssistantChartPrompt);
    expect(resolveStudioChartPrompt("   ")).toBe(defaultAssistantChartPrompt);
    expect(resolveStudioChartPrompt("Vẽ doanh thu theo tháng")).toBe("Vẽ doanh thu theo tháng");
  });

  it("normalizes hex colors and rejects unsafe values", () => {
    expect(normalizeHexColor("#0fA")).toBe("#00ffaa");
    expect(normalizeHexColor(" #16A34A ")).toBe("#16a34a");
    expect(normalizeHexColor("red")).toBeNull();
    expect(normalizeHexColor("javascript:alert(1)")).toBeNull();
    expect(sanitizeChartPalette(["#16a34a", "#16A34A", "invalid", "#f97316"])).toEqual(["#16a34a", "#f97316"]);
  });

  it("resolves color edits from both AI output and Vietnamese color fallback", () => {
    expect(
      resolveEditedColors("đổi màu biểu đồ sang màu xanh lá", [], null, ["#16a34a"], null),
    ).toEqual({ palette: ["#16a34a"], highlightColor: null });

    expect(
      resolveEditedColors("đổi màu biểu đồ", [], null, [], null),
    ).toEqual({ palette: ["#16a34a"], highlightColor: null });

    expect(
      resolveEditedColors("đổi sang màu cam", ["#16a34a"], null, ["#16a34a"], null),
    ).toEqual({ palette: ["#f97316"], highlightColor: null });

    expect(
      resolveEditedColors("chuyển thành màu đỏ", [], null, [], null),
    ).toEqual({ palette: ["#dc2626"], highlightColor: null });

    expect(
      resolveEditedColors("tô màu tím", [], null, [], null),
    ).toEqual({ palette: ["#7c3aed"], highlightColor: null });

    expect(
      resolveEditedColors("đổi sang xanh lá", [], null, [], null),
    ).toEqual({ palette: ["#16a34a"], highlightColor: null });

    expect(
      resolveEditedColors("đổi màu biểu đồ", [], null, ["#00adfc", "#10b981"], null),
    ).toEqual({ palette: ["#16a34a"], highlightColor: null });

    const multi = resolveEditedColors("mỗi cột một màu", [], null, [], null);
    expect(multi.colorByCategory).toBe(true);
    expect(multi.palette.length).toBeGreaterThanOrEqual(4);

    expect(
      resolveEditedColors("bỏ màu tùy chỉnh", ["#16a34a"], "#f59e0b", ["#16a34a"], "#f59e0b", undefined, undefined, { currentColorByCategory: true }),
    ).toEqual({ palette: [], highlightColor: null, colorByCategory: false });

    expect(
      resolveEditedColors("đổi màu cột cao nhất sang đỏ", ["#16a34a"], null, ["#16a34a"], null, undefined, undefined, { hasHighlightLabels: true }),
    ).toEqual({ palette: ["#16a34a"], highlightColor: "#dc2626" });
  });

  it("filters, sorts, and limits chart rows and series on edit requests", () => {
    const sample = {
      layout: "category" as const,
      series: ["Doanh thu", "Chi phí"],
      rows: [
        { label: "2025-01", values: [100, 40] },
        { label: "2025-02", values: [0, 0] },
        { label: "2025-03", values: [300, 80] },
        { label: "2025-04", values: [200, 60] },
      ],
    };

    expect(applyChartDataEdits(sample, { request: "bỏ tháng 2025-01" }).rows.map((r) => r.label)).toEqual(["2025-02", "2025-03", "2025-04"]);
    expect(applyChartDataEdits(sample, { request: "bỏ các cột bằng 0" }).rows.map((r) => r.label)).toEqual(["2025-01", "2025-03", "2025-04"]);
    expect(applyChartDataEdits(sample, { request: "chỉ xem 2 tháng gần nhất" }).rows.map((r) => r.label)).toEqual(["2025-03", "2025-04"]);
    expect(applyChartDataEdits(sample, { request: "sắp xếp giảm dần" }).rows.map((r) => r.label)).toEqual(["2025-03", "2025-04", "2025-01", "2025-02"]);
    expect(applyChartDataEdits(sample, { excludeSeries: ["Chi phí"] })).toEqual({
      series: ["Doanh thu"],
      rows: [
        { label: "2025-01", values: [100] },
        { label: "2025-02", values: [0] },
        { label: "2025-03", values: [300] },
        { label: "2025-04", values: [200] },
      ],
    });
    expect(() => applyChartDataEdits(sample, { excludeLabels: ["2025-01", "2025-02", "2025-03", "2025-04"] })).toThrow();
  });

  it("accepts optional palette and highlightColor on edit schema", () => {
    const valid = studioChartEditSchema.validate({
      request: "Đổi màu xanh lá",
      palette: ["#16a34a"],
      highlightColor: "#f59e0b",
    });
    expect(valid.error).toBeUndefined();
  });
});
