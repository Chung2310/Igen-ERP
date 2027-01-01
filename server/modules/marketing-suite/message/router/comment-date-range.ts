// Calendar dates are inclusive in Vietnam. The upper bound is the next midnight.
export function commentDateRange({ from, to }: { from?: unknown; to?: unknown }) {
  function midnight(value: unknown) {
    if (value === undefined) return undefined;
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN;
    const utc = Date.parse(value);
    if (!Number.isFinite(utc) || new Date(utc).toISOString().slice(0, 10) !== value) return NaN;
    return Date.parse(value + "T00:00:00+07:00");
  }
  const start = midnight(from);
  const end = midnight(to);
  if (Number.isNaN(start) || Number.isNaN(end) || (start != null && end != null && start > end)) return null;
  return { start, until: end == null ? undefined : end + 86400000 };
}
