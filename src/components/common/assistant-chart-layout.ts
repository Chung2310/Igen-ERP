import type { AssistantChartResult } from "../../shared/assistant-chart";

export const DEFAULT_DOM_CHART_COLORS = [
  "var(--color-primary)",
  "var(--color-tertiary)",
  "var(--color-change-up)",
  "var(--color-error)",
  "var(--color-secondary)",
  "var(--color-inverse-primary)",
  "var(--color-on-primary-fixed-variant)",
  "var(--color-on-tertiary-fixed-variant)",
];

export const DEFAULT_HEX_CHART_COLORS = [
  "#00adfc",
  "#f59e0b",
  "#10b981",
  "#ef4444",
  "#8b5cf6",
  "#06b6d4",
  "#64748b",
  "#ec4899",
];

const AMBER_HEX_COLORS = new Set(["#b36a00", "#f59e0b", "#f97316", "#d97706", "#eab308"]);

export function formatChartNumber(value: unknown): string {
  return typeof value === "number"
    ? value.toLocaleString("vi-VN", { maximumFractionDigits: 2 })
    : String(value ?? "");
}

export function truncateChartLabel(label: string, maxChars = 18): string {
  const text = String(label ?? "");
  if (maxChars < 4 || text.length <= maxChars) return text;
  return `${text.slice(0, maxChars - 1)}…`;
}

const YEAR_MONTH_PATTERN = /^(\d{4})[-/](\d{1,2})$/;
const YEAR_MONTH_DAY_PATTERN = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/;

export function formatCategoryAxisLabels(labels: string[]): string[] {
  if (!labels.length) return [];

  const ymParsed = labels.map((label) => {
    const match = YEAR_MONTH_PATTERN.exec(String(label ?? "").trim());
    if (!match) return null;
    const month = Number(match[2]);
    if (month < 1 || month > 12) return null;
    return { year: match[1], month };
  });
  const ymCount = ymParsed.filter(Boolean).length;
  if (ymCount >= Math.max(2, Math.ceil(labels.length * 0.8))) {
    const years = new Set(ymParsed.filter((item): item is NonNullable<typeof item> => Boolean(item)).map((item) => item.year));
    const singleYear = years.size <= 1;
    let previousYear: string | null = null;
    return labels.map((raw, index) => {
      const parsed = ymParsed[index];
      if (!parsed) return String(raw ?? "");
      const showYear = !singleYear && parsed.year !== previousYear;
      previousYear = parsed.year;
      return showYear ? `T${parsed.month}/${parsed.year.slice(-2)}` : `T${parsed.month}`;
    });
  }

  const ymdParsed = labels.map((label) => {
    const match = YEAR_MONTH_DAY_PATTERN.exec(String(label ?? "").trim());
    if (!match) return null;
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    return { year: match[1], month: String(month).padStart(2, "0"), day: String(day).padStart(2, "0") };
  });
  const ymdCount = ymdParsed.filter(Boolean).length;
  if (ymdCount >= Math.max(2, Math.ceil(labels.length * 0.8))) {
    const years = new Set(ymdParsed.filter((item): item is NonNullable<typeof item> => Boolean(item)).map((item) => item.year));
    const singleYear = years.size <= 1;
    let previousYear: string | null = null;
    return labels.map((raw, index) => {
      const parsed = ymdParsed[index];
      if (!parsed) return String(raw ?? "");
      const showYear = !singleYear && parsed.year !== previousYear;
      previousYear = parsed.year;
      return showYear ? `${parsed.day}/${parsed.month}/${parsed.year.slice(-2)}` : `${parsed.day}/${parsed.month}`;
    });
  }

  return labels.map((label) => String(label ?? ""));
}

export function shouldCompactAxisValues(values: number[], unit?: string): boolean {
  if (unit && /%/.test(unit)) return false;
  const maxAbs = values.reduce((best, value) => {
    const abs = Number.isFinite(value) ? Math.abs(value) : 0;
    return abs > best ? abs : best;
  }, 0);
  return maxAbs >= 1_000_000;
}

export function formatCompactAxisNumber(value: number, compact: boolean): string {
  if (!Number.isFinite(value)) return "";
  if (value === 0) return "0";
  if (!compact) return formatChartNumber(value);
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) {
    return `${(value / 1_000_000_000).toLocaleString("vi-VN", { maximumFractionDigits: 2 })} tỷ`;
  }
  if (abs >= 1_000_000) {
    return `${(value / 1_000_000).toLocaleString("vi-VN", { maximumFractionDigits: 2 })} tr`;
  }
  if (abs >= 1_000) {
    return `${(value / 1_000).toLocaleString("vi-VN", { maximumFractionDigits: 1 })} k`;
  }
  return formatChartNumber(value);
}

export function chartNumericValues(chart: AssistantChartResult): number[] {
  if (chart.layout === "scatter") {
    return chart.rows.map((row) => row.y ?? row.values[1] ?? 0);
  }
  if (chart.layout === "waterfall") {
    return chart.rows.flatMap((row) => [
      row.start ?? 0,
      row.end ?? row.values[0] ?? 0,
      row.values[0] ?? 0,
    ]);
  }
  if (chart.chartType === "Biểu đồ xếp chồng") {
    return chart.rows.map((row) =>
      chart.series.reduce((sum, _, index) => sum + (row.values[index] ?? 0), 0),
    );
  }
  return chart.rows.flatMap((row) =>
    chart.series.map((_, index) => row.values[index] ?? 0),
  );
}

export function computeYAxisWidth(values: number[], compact: boolean): number {
  const finite = values.filter((value) => Number.isFinite(value));
  if (!finite.length) return 56;
  const min = Math.min(0, ...finite);
  const max = Math.max(0, ...finite);
  // Recharts rounds domain ticks up to a nice ceiling (e.g. 875M -> 1.000.000.000).
  const niceCeil = max > 0 ? Math.pow(10, Math.ceil(Math.log10(max))) : 0;
  const samples = [min, max, max * 1.15, niceCeil, (min + max) / 2, max * 0.75, max * 0.25];
  const maxChars = Math.max(
    3,
    ...samples.map((sample) => formatCompactAxisNumber(sample, compact).length),
  );
  return Math.min(156, Math.max(58, Math.ceil(maxChars * 7.6) + 20));
}

export function computeCategoryYAxisWidth(labels: string[], containerWidth: number): number {
  const maxLen = Math.min(22, Math.max(4, ...labels.map((label) => String(label ?? "").length)));
  const maxAllowed = Math.max(100, Math.floor(containerWidth * 0.36));
  return Math.min(maxAllowed, Math.max(88, Math.ceil(maxLen * 6.8) + 18));
}

export interface XAxisLayout {
  angle: number;
  textAnchor: "middle" | "end";
  interval: number;
  step: number;
  xAxisHeight: number;
  bottomMargin: number;
  maxLabelChars: number;
  minPlotWidth: number;
  dx: number;
  dy: number;
}

export function computeXAxisLayout(labels: string[], plotWidth: number): XAxisLayout {
  const count = Math.max(1, labels.length);
  const safeWidth = Math.max(220, plotWidth);
  const slotWidth = safeWidth / count;
  const maxLabelChars = count > 24 ? 14 : 18;
  const displayLabels = formatCategoryAxisLabels(labels);
  const longest = Math.min(
    maxLabelChars,
    Math.max(1, ...displayLabels.map((label) => String(label ?? "").length)),
  );
  const estimatedHorizontalWidth = longest * 6.6 + 14;

  if (estimatedHorizontalWidth <= slotWidth * 0.88) {
    return {
      angle: 0,
      textAnchor: "middle",
      interval: 0,
      step: 1,
      xAxisHeight: 32,
      bottomMargin: 8,
      maxLabelChars,
      minPlotWidth: safeWidth,
      dx: 0,
      dy: 8,
    };
  }

  const minRotatedSlotWidth = 26;
  const minPlotWidth = Math.max(safeWidth, count * minRotatedSlotWidth);
  const xAxisHeight = Math.min(112, Math.max(56, Math.round(longest * 4.8 + 24)));

  return {
    angle: -40,
    textAnchor: "end",
    interval: 0,
    step: 1,
    xAxisHeight,
    bottomMargin: 10,
    maxLabelChars,
    minPlotWidth,
    dx: -4,
    dy: 4,
  };
}

export function resolveChartColors(
  chart: Pick<AssistantChartResult, "palette" | "highlightColor" | "highlightLabels" | "colorByCategory">,
  defaultPalette: string[] = DEFAULT_DOM_CHART_COLORS,
): {
  palette: string[];
  highlightColor: string;
  highlightSet: Set<string>;
  colorByCategory: boolean;
} {
  const custom = Array.isArray(chart.palette)
    ? chart.palette.filter((color): color is string => typeof color === "string" && /^#[0-9a-fA-F]{6}$/.test(color.trim()))
    : [];
  const palette = custom.length
    ? [...custom, ...defaultPalette.filter((color) => !custom.includes(color.toLowerCase()))]
    : defaultPalette;

  const primaryLower = palette[0]?.toLowerCase() ?? "";
  const defaultHighlight =
    AMBER_HEX_COLORS.has(primaryLower) || primaryLower === "var(--color-tertiary)"
      ? "#e11d48"
      : "#f59e0b";
  const highlightColor =
    typeof chart.highlightColor === "string" && /^#[0-9a-fA-F]{6}$/.test(chart.highlightColor.trim())
      ? chart.highlightColor.trim().toLowerCase()
      : defaultHighlight;

  return {
    palette,
    highlightColor,
    highlightSet: new Set(chart.highlightLabels ?? []),
    colorByCategory: Boolean(chart.colorByCategory),
  };
}
