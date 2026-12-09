import { describe, expect, it } from "vitest";
import {
  UnsupportedHolidayYearError,
  getVietnamHolidayBaseline,
} from "./vietnam-holiday-provider";

describe("getVietnamHolidayBaseline", () => {
  it("returns the reviewed 2026 Vietnam holiday baseline with stable unique keys", () => {
    const holidays = getVietnamHolidayBaseline(2026);

    expect(new Set(holidays.map((holiday) => holiday.sourceKey)).size).toBe(holidays.length);
    expect(holidays).toEqual(expect.arrayContaining([
      expect.objectContaining({ sourceKey: "new-year-2026", date: "2026-01-01", dayType: "holiday" }),
      expect.objectContaining({ sourceKey: "tet-2026-1", date: "2026-02-16" }),
      expect.objectContaining({ sourceKey: "tet-2026-5", date: "2026-02-20" }),
      expect.objectContaining({ sourceKey: "hung-kings-2026", date: "2026-04-26" }),
      expect.objectContaining({ sourceKey: "hung-kings-substitute-2026", date: "2026-04-27", dayType: "substitute_holiday" }),
      expect.objectContaining({ sourceKey: "reunification-2026", date: "2026-04-30" }),
      expect.objectContaining({ sourceKey: "labour-day-2026", date: "2026-05-01" }),
      expect.objectContaining({ sourceKey: "national-day-2026-1", date: "2026-09-01" }),
      expect.objectContaining({ sourceKey: "national-day-2026-2", date: "2026-09-02" }),
    ]));
    expect(holidays.filter((holiday) => holiday.sourceKey.startsWith("tet-2026-"))).toHaveLength(5);
  });

  it("returns the reviewed 2027 holiday baseline with statutory holidays and substitute days", () => {
    const holidays = getVietnamHolidayBaseline(2027);

    expect(new Set(holidays.map((holiday) => holiday.sourceKey)).size).toBe(holidays.length);
    expect(holidays).toEqual(expect.arrayContaining([
      expect.objectContaining({ sourceKey: "new-year-2027", date: "2027-01-01", dayType: "holiday" }),
      expect.objectContaining({ sourceKey: "tet-2027-1", date: "2027-02-04" }),
      expect.objectContaining({ sourceKey: "tet-2027-5", date: "2027-02-08" }),
      expect.objectContaining({ sourceKey: "tet-2027-substitute-1", date: "2027-02-09", dayType: "substitute_holiday" }),
      expect.objectContaining({ sourceKey: "tet-2027-substitute-2", date: "2027-02-10", dayType: "substitute_holiday" }),
      expect.objectContaining({ sourceKey: "hung-kings-2027", date: "2027-04-16" }),
      expect.objectContaining({ sourceKey: "reunification-2027", date: "2027-04-30" }),
      expect.objectContaining({ sourceKey: "labour-day-2027", date: "2027-05-01" }),
      expect.objectContaining({ sourceKey: "labour-day-substitute-2027", date: "2027-05-03", dayType: "substitute_holiday" }),
      expect.objectContaining({ sourceKey: "gratitude-day-2027", date: "2027-07-27" }),
      expect.objectContaining({ sourceKey: "national-day-2027-1", date: "2027-09-02" }),
      expect.objectContaining({ sourceKey: "national-day-2027-2", date: "2027-09-03" }),
      expect.objectContaining({ sourceKey: "vietnam-culture-day-2027", date: "2027-11-24" }),
    ]));
    expect(holidays.filter((holiday) => holiday.sourceKey.startsWith("tet-2027-") && !holiday.sourceKey.includes("substitute"))).toHaveLength(5);
  });

  it("returns the 2028 planning baseline with unique holiday and substitute-day keys", () => {
    const holidays = getVietnamHolidayBaseline(2028);

    expect(new Set(holidays.map((holiday) => holiday.sourceKey)).size).toBe(holidays.length);
    expect(holidays).toEqual(expect.arrayContaining([
      expect.objectContaining({ sourceKey: "new-year-2028", date: "2028-01-01", dayType: "holiday" }),
      expect.objectContaining({ sourceKey: "new-year-substitute-2028", date: "2028-01-03", dayType: "substitute_holiday" }),
      expect.objectContaining({ sourceKey: "tet-2028-1", date: "2028-01-24" }),
      expect.objectContaining({ sourceKey: "tet-2028-5", date: "2028-01-28" }),
      expect.objectContaining({ sourceKey: "hung-kings-2028", date: "2028-04-04" }),
      expect.objectContaining({ sourceKey: "reunification-2028", date: "2028-04-30" }),
      expect.objectContaining({ sourceKey: "labour-day-2028", date: "2028-05-01" }),
      expect.objectContaining({ sourceKey: "reunification-substitute-2028", date: "2028-05-02", dayType: "substitute_holiday" }),
      expect.objectContaining({ sourceKey: "gratitude-day-2028", date: "2028-07-27" }),
      expect.objectContaining({ sourceKey: "national-day-2028-1", date: "2028-09-01" }),
      expect.objectContaining({ sourceKey: "national-day-2028-2", date: "2028-09-02" }),
      expect.objectContaining({ sourceKey: "national-day-substitute-2028", date: "2028-09-04", dayType: "substitute_holiday" }),
      expect.objectContaining({ sourceKey: "vietnam-culture-day-2028", date: "2028-11-24" }),
    ]));
    expect(holidays.filter((holiday) => holiday.sourceKey.startsWith("tet-2028-")).length).toBe(5);
  });

  it("rejects years without a reviewed official baseline", () => {
    expect(() => getVietnamHolidayBaseline(2029)).toThrow(UnsupportedHolidayYearError);
  });
});
