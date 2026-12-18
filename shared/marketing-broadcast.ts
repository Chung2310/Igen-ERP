export type BroadcastSource = "retail" | "student" | "worker";
export function broadcastVietnamDay(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  return ["year", "month", "day"].map(key => parts.find(part => part.type === key)!.value).join("-");
}
export function broadcastScheduledAt(day: string, time: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
  const date = new Date(`${day}T00:00:00Z`);
  if (!Number.isFinite(date.valueOf()) || date.toISOString().slice(0, 10) !== day) return null;
  return new Date(`${day}T${time}:00+07:00`).toISOString();
}
export const BROADCAST_GROUPS: Record<BroadcastSource, Array<{ value: string; label: string }>> = {
  retail: [
    { value: "all", label: "Tất cả khách hàng đang hoạt động" },
    { value: "individual", label: "Khách hàng cá nhân" },
    { value: "business", label: "Khách hàng doanh nghiệp" },
    { value: "vat", label: "Khách hàng có hồ sơ VAT" },
  ],
  student: [
    { value: "all", label: "Tất cả học viên" },
    { value: "studying", label: "Học viên đang học" },
    { value: "debt", label: "Học viên còn nợ học phí" },
    { value: "exam", label: "Học viên sắp thi" },
    { value: "retake", label: "Học viên cần học lại" },
  ],
  worker: [
    { value: "all", label: "Tất cả lao động" },
    { value: "active", label: "Lao động đang hoạt động" },
    { value: "placed", label: "Lao động đang giao việc" },
    { value: "official", label: "Lao động chính thức" },
    { value: "seasonal", label: "Lao động thời vụ" },
    { value: "foreign", label: "Lao động nước ngoài" },
  ],
};
const common = [{ key: "ten", label: "Họ tên" }, { key: "email", label: "Email" }, { key: "sdt", label: "Số điện thoại" }];
export const BROADCAST_VARIABLES: Record<BroadcastSource, Array<{ key: string; label: string }>> = {
  retail: [...common, { key: "ma_khach", label: "Mã khách hàng" }, { key: "hang", label: "Hạng khách hàng" }],
  student: [...common, { key: "hang", label: "Hạng đào tạo" }, { key: "ngaythi", label: "Ngày thi" }, { key: "sotien", label: "Học phí còn nợ" }, { key: "nhac_dong_phi", label: "Gợi ý đóng phí" }],
  worker: [...common, { key: "loai", label: "Loại lao động" }, { key: "du_an", label: "Dự án" }],
};
