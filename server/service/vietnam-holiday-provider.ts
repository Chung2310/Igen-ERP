import type { HolidayBaselineDay } from "../interface/company-work-calendar.interface";

export class UnsupportedHolidayYearError extends Error {
  constructor(year: number) {
    super(`Chưa có lịch nghỉ lễ chính thức được kiểm duyệt cho năm ${year}.`);
    this.name = "UnsupportedHolidayYearError";
  }
}

const holiday = (sourceKey: string, date: string, name: string, dayType: HolidayBaselineDay["dayType"] = "holiday"): HolidayBaselineDay => ({
  sourceKey,
  sourceYear: Number(date.slice(0, 4)),
  date,
  name,
  dayType,
});

export const VIETNAM_HOLIDAYS_BY_YEAR: Readonly<Record<number, readonly HolidayBaselineDay[]>> = {
  2026: [
    holiday("new-year-2026", "2026-01-01", "Tết Dương lịch"),
    holiday("tet-2026-1", "2026-02-16", "Tết Nguyên đán - ngày 1"),
    holiday("tet-2026-2", "2026-02-17", "Tết Nguyên đán - ngày 2"),
    holiday("tet-2026-3", "2026-02-18", "Tết Nguyên đán - ngày 3"),
    holiday("tet-2026-4", "2026-02-19", "Tết Nguyên đán - ngày 4"),
    holiday("tet-2026-5", "2026-02-20", "Tết Nguyên đán - ngày 5"),
    holiday("hung-kings-2026", "2026-04-26", "Giỗ Tổ Hùng Vương"),
    holiday("hung-kings-substitute-2026", "2026-04-27", "Nghỉ bù Giỗ Tổ Hùng Vương", "substitute_holiday"),
    holiday("reunification-2026", "2026-04-30", "Ngày Chiến thắng"),
    holiday("labour-day-2026", "2026-05-01", "Ngày Quốc tế Lao động"),
    holiday("national-day-2026-1", "2026-09-01", "Nghỉ lễ Quốc khánh"),
    holiday("national-day-2026-2", "2026-09-02", "Ngày Quốc khánh"),
  ],
  2027: [
    holiday("new-year-2027", "2027-01-01", "Tết Dương lịch"),
    holiday("tet-2027-1", "2027-02-04", "Tết Nguyên đán - ngày 1"),
    holiday("tet-2027-2", "2027-02-05", "Tết Nguyên đán - ngày 2"),
    holiday("tet-2027-3", "2027-02-06", "Tết Nguyên đán - ngày 3"),
    holiday("tet-2027-4", "2027-02-07", "Tết Nguyên đán - ngày 4"),
    holiday("tet-2027-5", "2027-02-08", "Tết Nguyên đán - ngày 5"),
    holiday("tet-2027-substitute-1", "2027-02-09", "Nghỉ bù Tết Nguyên đán", "substitute_holiday"),
    holiday("tet-2027-substitute-2", "2027-02-10", "Nghỉ bù Tết Nguyên đán", "substitute_holiday"),
    holiday("hung-kings-2027", "2027-04-16", "Giỗ Tổ Hùng Vương"),
    holiday("reunification-2027", "2027-04-30", "Ngày Chiến thắng"),
    holiday("labour-day-2027", "2027-05-01", "Ngày Quốc tế Lao động"),
    holiday("labour-day-substitute-2027", "2027-05-03", "Nghỉ bù Ngày Quốc tế Lao động", "substitute_holiday"),
    holiday("gratitude-day-2027", "2027-07-27", "Ngày Tổ quốc tri ân - Ngày Thương binh, liệt sĩ"),
    holiday("national-day-2027-1", "2027-09-02", "Ngày Quốc khánh"),
    holiday("national-day-2027-2", "2027-09-03", "Nghỉ lễ Quốc khánh"),
    holiday("vietnam-culture-day-2027", "2027-11-24", "Ngày Văn hóa Việt Nam"),
  ],
  // Lịch tham khảo cho doanh nghiệp làm việc từ thứ Hai đến thứ Sáu.
  // Tết chọn phương án 2 ngày trước, 3 ngày sau; Quốc khánh chọn ngày 01/9.
  // Cần rà soát lại khi có thông báo lịch nghỉ chính thức năm 2028.
  2028: [
    holiday("new-year-2028", "2028-01-01", "Tết Dương lịch"),
    holiday("new-year-substitute-2028", "2028-01-03", "Nghỉ bù Tết Dương lịch", "substitute_holiday"),
    holiday("tet-2028-1", "2028-01-24", "Tết Nguyên đán - ngày 1"),
    holiday("tet-2028-2", "2028-01-25", "Tết Nguyên đán - ngày 2"),
    holiday("tet-2028-3", "2028-01-26", "Tết Nguyên đán - ngày 3"),
    holiday("tet-2028-4", "2028-01-27", "Tết Nguyên đán - ngày 4"),
    holiday("tet-2028-5", "2028-01-28", "Tết Nguyên đán - ngày 5"),
    holiday("hung-kings-2028", "2028-04-04", "Giỗ Tổ Hùng Vương"),
    holiday("reunification-2028", "2028-04-30", "Ngày Chiến thắng"),
    holiday("labour-day-2028", "2028-05-01", "Ngày Quốc tế Lao động"),
    holiday("reunification-substitute-2028", "2028-05-02", "Nghỉ bù Ngày Chiến thắng", "substitute_holiday"),
    holiday("gratitude-day-2028", "2028-07-27", "Ngày Tổ quốc tri ân - Ngày Thương binh, liệt sĩ"),
    holiday("national-day-2028-1", "2028-09-01", "Nghỉ lễ Quốc khánh"),
    holiday("national-day-2028-2", "2028-09-02", "Ngày Quốc khánh"),
    holiday("national-day-substitute-2028", "2028-09-04", "Nghỉ bù Quốc khánh", "substitute_holiday"),
    holiday("vietnam-culture-day-2028", "2028-11-24", "Ngày Văn hóa Việt Nam"),
  ],
};

export function getVietnamHolidayBaseline(year: number): HolidayBaselineDay[] {
  const baseline = VIETNAM_HOLIDAYS_BY_YEAR[year];
  if (!baseline) throw new UnsupportedHolidayYearError(year);
  return baseline.map((item) => ({ ...item }));
}
