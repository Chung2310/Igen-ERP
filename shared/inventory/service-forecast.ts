export type ServiceHistory = {
  code: string;
  name: string;
  previousUnits: number;
  units: number;
  sales: number;
};

export type ServiceHistoryReport = {
  from: string;
  to: string;
  rows: ServiceHistory[];
};

export function projectServices(rows: ServiceHistory[], days: 7 | 30 | 90) {
  const projected = rows.map(row => ({
    ...row,
    change: row.previousUnits ? Math.round((row.units / row.previousUnits - 1) * 100) : null,
    expectedUnits: Math.round(row.units * days / 30),
    expectedSales: Math.round(row.sales * days / 30),
  })).sort((a, b) => b.sales - a.sales || b.units - a.units || a.name.localeCompare(b.name, "vi"));
  const units = rows.reduce((sum, row) => sum + row.units, 0);
  const sales = rows.reduce((sum, row) => sum + row.sales, 0);
  const previous = rows.reduce((sum, row) => sum + row.previousUnits, 0);
  return {
    rows: projected, units, previous,
    expectedUnits: Math.round(units * days / 30),
    expectedSales: Math.round(sales * days / 30),
  };
}
