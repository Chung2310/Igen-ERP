export const reportColumns = {
  revenue: "Doanh thu", cost: "Giá vốn", expense: "Chi phí",
  grossProfit: "Lãi gộp", netProfit: "Lãi sau chi phí",
};
export const reportGroups = { day: "Ngày", month: "Tháng", quarter: "Quý", total: "Cả kỳ" };
export type ReportMetric = keyof typeof reportColumns;
export type ReportGroup = keyof typeof reportGroups;
export type ReportLayout = { group: ReportGroup; columns: ReportMetric[] };
export type ReportTemplate = ReportLayout & { name: string };
export type ReportRow = { period: string; values: (number | null)[] };

type Trend = { date: string; revenue: number; cost: number | null; expense: number };
function period(date: string, group: ReportGroup) {
  const [year, month, day] = date.split("-");
  if (group === "total") return "Cả kỳ";
  if (group === "quarter") return "Quý " + Math.ceil(Number(month) / 3) + "/" + year;
  return (group === "day" ? day + "/" : "") + month + "/" + year;
}

export function groupReport(trends: Trend[], layout: ReportLayout): ReportRow[] {
  const groups = new Map<string, Omit<Trend, "date">>();
  for (const row of trends) {
    const key = period(row.date, layout.group);
    const sum = groups.get(key) ?? { revenue: 0, cost: 0, expense: 0 };
    sum.revenue += row.revenue;
    sum.expense += row.expense;
    sum.cost = sum.cost === null || row.cost === null ? null : sum.cost + row.cost;
    groups.set(key, sum);
  }
  return Array.from(groups, ([period, sum]) => {
    const grossProfit = sum.cost === null ? null : sum.revenue - sum.cost;
    const values = { ...sum, grossProfit, netProfit: grossProfit === null ? null : grossProfit - sum.expense };
    return { period, values: layout.columns.map(key => values[key]) };
  });
}
