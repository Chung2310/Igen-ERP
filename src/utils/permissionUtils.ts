export interface PermissionDefinition {
  code: string;
  label: string;
  description?: string;
  group?: string;
}

/** Permission metadata is supplied by the backend registry catalog, with Vietnamese fallbacks for uncataloged codes. */
export const PERMISSION_TRANSLATIONS: Record<string, { label: string; group?: string; description?: string }> = {
  "*": { label: "Toàn quyền hệ thống" },
  "access:read": { label: "Xem người dùng và vai trò" },
  "access:manage": { label: "Quản lý người dùng và vai trò" },
  "hr:read": { label: "Xem nhân sự" },
  "hr:manage": { label: "Quản lý nhân sự" },
  "timekeeping:read": { label: "Xem chấm công" },
  "timekeeping:manage": { label: "Quản lý chấm công" },
  "payroll-period:read": { label: "Xem kỳ lương" },
  "payroll-period:manage": { label: "Quản lý kỳ lương" },
  "work:read": { label: "Xem công việc" },
  "work:manage": { label: "Quản lý công việc" },
  "inventory:read": { label: "Xem kho và sản phẩm" },
  "inventory:manage": { label: "Quản lý kho và sản phẩm" },
  "people:read": { label: "Xem con người" },
  "people:manage": { label: "Quản lý con người" },
  "resource:read": { label: "Xem tài nguyên" },
  "resource:manage": { label: "Quản lý tài nguyên" },
  "chat:read": { label: "Xem trò chuyện" },
  "chat:manage": { label: "Quản lý trò chuyện" },
  "finance-receivable:read": { label: "Xem công nợ phải thu" },
  "finance-receivable:manage": { label: "Quản lý công nợ phải thu" },
  "gym:read": { label: "Xem gym" },
  "gym:manage": { label: "Quản lý gym" },
  "pos:read": { label: "Xem quầy POS" },
  "pos:manage": { label: "Quản lý quầy POS" },
  "settings:read": { label: "Xem cài đặt hệ thống" },
  "settings:manage": { label: "Quản lý cài đặt hệ thống" },
};
export const DEFAULT_SYSTEM_PERMISSIONS: PermissionDefinition[] = [];

export function hasEffectivePermission(permissions: readonly string[] | undefined, code: string): boolean {
  if (permissions?.includes("*")) return true;
  if (permissions?.includes(code)) return true;
  if (!code.endsWith(":read")) return false;
  return Boolean(permissions?.includes(`${code.slice(0, -":read".length)}:manage`));
}

export function getPermissionLabel(code: string, fallbackName?: string): string {
  if (fallbackName && fallbackName !== code) return fallbackName;
  return PERMISSION_TRANSLATIONS[code]?.label || code;
}

export function getPermissionDescription(_code: string, fallbackDesc?: string): string {
  return fallbackDesc || "";
}

export function getRoleDisplayName(role: string, customDisplayName?: string): string {
  if (customDisplayName && customDisplayName !== role) return customDisplayName;
  const roleMap: Record<string, string> = {
    superadmin: "Quản trị viên cấp cao",
    admin: "Quản trị viên doanh nghiệp",
    branch_owner: "Chủ chi nhánh",
    manager: "Quản lý",
    pos_cashier: "Nhân viên bán hàng POS",
    user: "Nhân viên",
    staff: "Nhân viên",
    teacher: "Giáo viên",
    accountant: "Kế toán",
  };
  return roleMap[role?.toLowerCase()] || role || "Nhân viên";
}
