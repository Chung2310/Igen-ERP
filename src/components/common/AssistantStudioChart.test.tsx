// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import PizZip from "pizzip";
import { defaultAssistantChartPrompt } from "../../shared/assistant-chart";
import { AssistantStudioChart } from "./AssistantStudioChart";
import { computeXAxisLayout, computeYAxisWidth } from "./assistant-chart-layout";
import { createAssistantChartWorkbook } from "./assistant-studio-chart-excel";
import { createAssistantChartSvg } from "./assistant-studio-chart-png";

const { createStudioChart, editStudioChart, studioCharts, studioChart, saveStudioGeneratedFile } = vi.hoisted(() => ({
  createStudioChart: vi.fn(),
  editStudioChart: vi.fn(),
  studioCharts: vi.fn().mockResolvedValue([]),
  studioChart: vi.fn(),
  saveStudioGeneratedFile: vi.fn().mockResolvedValue({ id: "drive-file" }),
}));

vi.mock("../../services/assistantService", () => ({
  assistantService: {
    createStudioChart,
    editStudioChart,
    studioCharts,
    studioChart,
    saveStudioGeneratedFile,
  },
}));

const chart = {
  id: "chart-1",
  fileName: "doanh-thu.xlsx",
  title: "Doanh thu theo tháng",
  summary: "Tổng doanh thu được nhóm theo tháng.",
  chartType: "Biểu đồ cột" as const,
  layout: "category" as const,
  xAxisLabel: "Tháng",
  yAxisLabel: "Doanh thu",
  unit: "VND",
  series: ["Doanh thu"],
  rows: [{ label: "Tháng 1", values: [12000000] }],
  insights: ["Tháng 1 có doanh thu 12.000.000 VND."],
  highlightLabels: [],
  warnings: [],
  sourceSheet: "Doanh thu",
  sourceRowCount: 1,
  prompt: defaultAssistantChartPrompt,
  createdAt: "2026-11-10T00:00:00.000Z",
};

afterEach(cleanup);
beforeEach(() => {
  createStudioChart.mockReset();
  editStudioChart.mockReset();
  studioCharts.mockReset().mockResolvedValue([]);
  studioChart.mockReset();
  if (!HTMLDialogElement.prototype.show) {
    HTMLDialogElement.prototype.show = function show() { this.setAttribute("open", ""); };
    HTMLDialogElement.prototype.close = function close() { this.removeAttribute("open"); };
  }
});

describe("AssistantStudioChart", () => {
  it("creates a real chart when the prompt is blank by sending the preset analysis prompt", async () => {
    createStudioChart.mockResolvedValue(chart);
    render(<AssistantStudioChart onBack={() => {}} />);

    const file = new File(["Tháng,Doanh thu\nTháng 1,12000000"], "doanh-thu.xlsx", { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    fireEvent.change(screen.getByLabelText("Chọn tệp dữ liệu"), { target: { files: [file] } });
    expect(screen.getByText("doanh-thu.xlsx")).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "Yêu cầu tạo biểu đồ (không bắt buộc)" })).toHaveProperty("value", "");

    fireEvent.click(screen.getByRole("button", { name: /^Tạo biểu đồ/ }));

    expect(await screen.findByRole("heading", { level: 1, name: "Doanh thu theo tháng" })).toBeTruthy();
    expect(createStudioChart).toHaveBeenCalledWith(file, defaultAssistantChartPrompt, "Tự động");
    expect(screen.getByRole("table")).toBeTruthy();

    const editButton = screen.getByRole("button", { name: /AI$/ });
    const downloadTrigger = screen.getByLabelText("Tải dữ liệu biểu đồ xuống");
    expect(editButton.parentElement?.contains(downloadTrigger)).toBe(true);
    fireEvent.click(downloadTrigger);
    expect(screen.getByRole("button", { name: "Tải dữ liệu CSV" })).toBeTruthy();
  });

  it("lets the user refine a generated chart from the existing edit dialog", async () => {
    createStudioChart.mockResolvedValue(chart);
    editStudioChart.mockResolvedValue({ ...chart, title: "Doanh thu tháng 1", prompt: `${chart.prompt}\n\nChỉnh sửa: Đổi tiêu đề` });
    render(<AssistantStudioChart onBack={() => {}} />);

    const file = new File(["data"], "doanh-thu.xlsx");
    fireEvent.change(screen.getByLabelText("Chọn tệp dữ liệu"), { target: { files: [file] } });
    fireEvent.click(screen.getByRole("button", { name: /^Tạo biểu đồ/ }));
    await screen.findByRole("heading", { level: 1, name: "Doanh thu theo tháng" });

    fireEvent.click(screen.getByRole("button", { name: "Chỉnh sửa bằng AI" }));
    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Tiêu đề biểu đồ" }), { target: { value: "Doanh thu tháng 1" } });
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Yêu cầu chỉnh sửa" }), { target: { value: "Đổi tiêu đề" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Áp dụng chỉnh sửa" }));

    await waitFor(() => expect(editStudioChart).toHaveBeenCalledWith("chart-1", expect.objectContaining({ request: "Đổi tiêu đề", title: "Doanh thu tháng 1" })));
    expect(await screen.findByRole("heading", { level: 1, name: "Doanh thu tháng 1" })).toBeTruthy();
  });

  it("closes history after opening a saved chart", async () => {
    studioCharts.mockResolvedValue([chart]);
    studioChart.mockResolvedValue(chart);
    render(<AssistantStudioChart onBack={() => {}} />);

    fireEvent.click(screen.getByRole("button", { name: "Lịch sử" }));
    const history = await screen.findByRole("dialog", { name: "Lịch sử biểu đồ" });
    const savedChart = await within(history).findByRole("button", { name: /Doanh thu theo tháng/ });
    await waitFor(() => expect(savedChart).not.toHaveProperty("disabled", true));
    fireEvent.click(savedChart);

    expect(await screen.findByRole("heading", { level: 1, name: "Doanh thu theo tháng" })).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Lịch sử biểu đồ" })).toBeNull());
  });

  it("renders SVG export with custom palette, contrasting highlight, compact Y ticks, and all 22 monthly labels", () => {
    const monthlyRows = Array.from({ length: 22 }, (_, index) => {
      const year = index < 12 ? 2025 : 2026;
      const month = String((index % 12) + 1).padStart(2, "0");
      return { label: `${year}-${month}`, values: [500_000_000 + index * 15_000_000] };
    });
    const svg = createAssistantChartSvg({
      ...chart,
      rows: monthlyRows,
      palette: ["#16a34a"],
      highlightLabels: ["2025-12"],
      highlightColor: "#f59e0b",
    });

    expect(svg).toContain('fill="#16a34a"');
    expect(svg).toContain('fill="#f59e0b"');
    expect(svg).toContain("T1/25");
    expect(svg).toContain("T12");
    expect(svg).toContain("T1/26");
    expect(svg).toContain("T8");
    expect(svg).toContain("T9");
    expect(svg).toMatch(/\d+(?:,\d+)?\s*(?:tr|tỷ)/);
  });

  it("reserves Y-axis width for rounded ceiling ticks and never skips X-axis labels", () => {
    expect(computeYAxisWidth([875_210_000], false)).toBeGreaterThanOrEqual(118);
    expect(computeYAxisWidth([875_210_000], true)).toBeGreaterThanOrEqual(58);

    const monthlyLabels = Array.from({ length: 22 }, (_, index) => {
      const year = index < 12 ? 2025 : 2026;
      const month = String((index % 12) + 1).padStart(2, "0");
      return `${year}-${month}`;
    });
    const desktopLayout = computeXAxisLayout(monthlyLabels, 780);
    expect(desktopLayout.interval).toBe(0);
    expect(desktopLayout.angle).toBe(-40);
    expect(desktopLayout.minPlotWidth).toBe(780);

    const mobileLayout = computeXAxisLayout(monthlyLabels, 320);
    expect(mobileLayout.interval).toBe(0);
    expect(mobileLayout.minPlotWidth).toBeGreaterThan(320);
  });

  it("renders per-category colors in SVG and updates chart rows/insights on AI edit", async () => {
    const multiColorSvg = createAssistantChartSvg({
      ...chart,
      rows: [
        { label: "Tháng 1", values: [12000000] },
        { label: "Tháng 2", values: [18000000] },
      ],
      palette: ["#16a34a", "#f97316"],
      colorByCategory: true,
    });
    expect(multiColorSvg).toContain('fill="#16a34a"');
    expect(multiColorSvg).toContain('fill="#f97316"');

    createStudioChart.mockResolvedValue({
      ...chart,
      rows: [
        { label: "Tháng 1", values: [12000000] },
        { label: "Tháng 2", values: [18000000] },
      ],
    });
    editStudioChart.mockResolvedValue({
      ...chart,
      rows: [{ label: "Tháng 2", values: [18000000] }],
      insights: [],
      palette: ["#16a34a"],
    });
    render(<AssistantStudioChart onBack={() => {}} />);

    const file = new File(["col1,col2\n1,2"], "doanh-thu.xlsx", { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    fireEvent.change(screen.getByLabelText("Chọn tệp dữ liệu"), { target: { files: [file] } });
    fireEvent.click(screen.getByRole("button", { name: /^Tạo biểu đồ/ }));
    await screen.findByRole("heading", { level: 1, name: "Doanh thu theo tháng" });
    expect(screen.queryByText("doanh-thu.xlsx")).toBeNull();
    expect(screen.getByText("Tháng 1")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Chỉnh sửa bằng AI" }));
    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Yêu cầu chỉnh sửa" }), { target: { value: "bỏ Tháng 1, đổi màu xanh lá và bỏ nhận xét" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Áp dụng chỉnh sửa" }));

    await waitFor(() => expect(screen.queryByRole("rowheader", { name: "Tháng 1" })).toBeNull());
    expect(screen.getByRole("rowheader", { name: "Tháng 2" })).toBeTruthy();
    expect(screen.queryByText("Nhận xét từ dữ liệu")).toBeNull();
  });

  it("exports the latest edited per-category and highlight colors in the Excel chart", async () => {
    const initialChart = {
      ...chart,
      rows: [
        { label: "Tháng 1", values: [12000000] },
        { label: "Tháng 2", values: [18000000] },
        { label: "Tháng 3", values: [25000000] },
      ],
    };
    const editedChart = {
      ...initialChart,
      title: "Doanh thu nhiều màu",
      palette: ["#16a34a", "#f97316"],
      colorByCategory: true,
      highlightLabels: ["Tháng 3"],
      highlightColor: "#e11d48",
    };

    createStudioChart.mockResolvedValue(initialChart);
    editStudioChart.mockResolvedValue(editedChart);

    let capturedBlob: Blob | null = null;
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL").mockImplementation((blob) => {
      capturedBlob = blob as Blob;
      return "blob:excel-test";
    });
    const revokeObjectUrlSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const anchorClickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    try {
      render(<AssistantStudioChart onBack={() => {}} />);

      const file = new File(["data"], "doanh-thu.xlsx");
      fireEvent.change(screen.getByLabelText("Chọn tệp dữ liệu"), { target: { files: [file] } });
      fireEvent.click(screen.getByRole("button", { name: /^Tạo biểu đồ/ }));
      await screen.findByRole("heading", { level: 1, name: "Doanh thu theo tháng" });

      fireEvent.click(screen.getByRole("button", { name: "Chỉnh sửa bằng AI" }));
      const dialog = screen.getByRole("dialog");
      fireEvent.change(within(dialog).getByRole("textbox", { name: "Yêu cầu chỉnh sửa" }), {
        target: { value: "mỗi cột sử dụng 1 màu khác nhau" },
      });
      fireEvent.click(within(dialog).getByRole("button", { name: "Áp dụng chỉnh sửa" }));
      await screen.findByRole("heading", { level: 1, name: "Doanh thu nhiều màu" });

      fireEvent.click(screen.getByLabelText("Tải dữ liệu biểu đồ xuống"));
      fireEvent.click(screen.getByRole("button", { name: "Tải biểu đồ Excel" }));

      await waitFor(() => expect(capturedBlob).toBeTruthy());
      const buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as ArrayBuffer);
        reader.onerror = () => reject(reader.error);
        reader.readAsArrayBuffer(capturedBlob!);
      });
      const zip = new PizZip(new Uint8Array(buffer));
      const chartXml = zip.file("xl/charts/chart1.xml")?.asText() ?? "";
      expect(chartXml).toContain("Doanh thu nhiều màu");
      expect(chartXml).toContain('<c:varyColors val="1"/>');
      expect(chartXml).toContain('<c:dPt><c:idx val="0"/>');
      expect(chartXml).toContain('<a:srgbClr val="16A34A"/>');
      expect(chartXml).toContain('<a:srgbClr val="F97316"/>');
      expect(chartXml).toContain('<a:srgbClr val="E11D48"/>');

      const directWorkbook = createAssistantChartWorkbook(editedChart);
      expect(directWorkbook.size).toBeGreaterThan(0);
    } finally {
      createObjectUrlSpy.mockRestore();
      revokeObjectUrlSpy.mockRestore();
      anchorClickSpy.mockRestore();
    }
  });
});
