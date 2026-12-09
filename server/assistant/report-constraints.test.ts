import { describe, expect, it } from "vitest";
import { operationById } from "./catalog";
import { missingReportConstraint } from "./report-constraints";

describe("report date constraints", () => {
  it("accepts a comparison when each requested month is applied to its own period", () => {
    const operation = operationById("retail.report.compare")!;

    expect(missingReportConstraint(
      "So sánh doanh thu bán lẻ tháng 11/2026 với tháng 10/2026.",
      operation,
      {
        currentFrom: "2026-11-01",
        currentTo: "2026-11-30",
        previousFrom: "2026-10-01",
        previousTo: "2026-10-31",
      },
    )).toBeUndefined();
  });

  it("rejects a comparison whose second period does not match either requested month", () => {
    const operation = operationById("retail.report.compare")!;

    expect(missingReportConstraint(
      "So sánh doanh thu bán lẻ tháng 11/2026 với tháng 10/2026.",
      operation,
      {
        currentFrom: "2026-11-01",
        currentTo: "2026-11-30",
        previousFrom: "2026-09-01",
        previousTo: "2026-09-30",
      },
    )).toContain("tháng 11/2026");
  });
});
