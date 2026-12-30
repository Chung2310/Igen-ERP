import type { TabType, UserProfile } from "../types";

/** Đồng bộ với server/config/module-keys.ts */
export const MODULE_KEYS = ["gym", "hr", "inventory", "resource", "chat", "student", "worker", "student-partner", "labor-partner", "customer", "partner", "retail", "retail-partner", "repair", "finance", "marketing", "social-marketing", "omni-inbox", "telecom-reconciliation", "company-knowledge", "legal-partner", "legal-reference", "quotation", "healthcare", "architect-assistant"] as const;
export type ModuleKey = (typeof MODULE_KEYS)[number];
export const DEFAULT_MODULE_KEYS = MODULE_KEYS.filter((key) => key !== "gym" && key !== "partner" && key !== "retail" && key !== "retail-partner" && key !== "finance" && key !== "marketing" && key !== "social-marketing" && key !== "omni-inbox" && key !== "telecom-reconciliation" && key !== "company-knowledge" && key !== "legal-partner" && key !== "legal-reference" && key !== "quotation" && key !== "healthcare" && key !== "architect-assistant");

/** Expand the legacy shared partner flag into independently configurable modules. */
export function normalizeModuleKeys(input: readonly string[]): ModuleKey[] {
  const selected = new Set(input.filter((key): key is ModuleKey => MODULE_KEYS.includes(key as ModuleKey)));
  if (selected.delete("partner")) {
    selected.add("student-partner");
    selected.add("labor-partner");
  }
  return MODULE_KEYS.filter((key) => key !== "partner" && selected.has(key));
}

const allPlanModules = normalizeModuleKeys(MODULE_KEYS);

export function includesAllPlanModules(modules?: readonly string[] | null): boolean {
  if (!Array.isArray(modules)) return false;
  const selected = new Set(normalizeModuleKeys(modules));
  return allPlanModules.every(key => selected.has(key));
}

export const MODULE_LABELS: Record<ModuleKey, string> = {
  gym: "Gym",
  quotation: "Báo giá",
  healthcare: "Quản lý Hệ thống Y tế",
  "architect-assistant": "Trợ lý kiến trúc",
  hr: "Nhân sự",
  inventory: "Kho & Sản phẩm",
  resource: "iGen Drive",
  chat: "Trò chuyện",
  student: "Quản lý học viên",
  worker: "Quản lý lao động",
  "student-partner": "Đối tác",
  "labor-partner": "Đối tác lao động",
  customer: "Khách hàng",
  partner: "Đối tác (tương thích dữ liệu cũ)",
  retail: "Bán lẻ & POS",
  "retail-partner": "Đối tác bán lẻ",
  repair: "Sửa chữa & bảo hành",
  finance: "Tài chính",
  marketing: "Marketing tự động",
  "social-marketing": "Phòng Marketing AI",
  "omni-inbox": "Hộp thư đa kênh",
  "telecom-reconciliation": "Đối soát nhà mạng",
  "company-knowledge": "Kho tri thức",
  "legal-partner": "Đối tác pháp luật",
  "legal-reference": "Văn bản pháp luật",
};

export const MODULE_TAB_MAP: Partial<Record<ModuleKey, TabType>> = {
  gym: "GYM",
  quotation: "BÁO GIÁ",
  healthcare: "QUẢN LÝ Y TẾ",
  "architect-assistant": "TRỢ LÝ KIẾN TRÚC",
  hr: "NHÂN SỰ",
  inventory: "KHO & SẢN PHẨM",
  resource: "QUẢN LÝ TÀI NGUYÊN",
  chat: "TRÒ CHUYỆN",
  student: "QUẢN LÝ HỌC VIÊN",
  worker: "QUẢN LÝ LAO ĐỘNG",
  "student-partner": "ĐỐI TÁC",
  "labor-partner": "ĐỐI TÁC LAO ĐỘNG",
  customer: "QUẢN LÝ KHÁCH HÀNG",
  retail: "BÁN LẺ",
  "retail-partner": "ĐỐI TÁC BÁN LẺ",
  repair: "SỬA CHỮA & BẢO HÀNH",
  finance: "TÀI CHÍNH",
  marketing: "MARKETING",
  "social-marketing": "CHIẾN DỊCH NỘI DUNG",
  "omni-inbox": "OMNI INBOX",
  "telecom-reconciliation": "ĐỐI SOÁT NHÀ MẠNG",
  "company-knowledge": "KHO TRI THỨC",
  "legal-partner": "ĐỐI TÁC PHÁP LUẬT",
  "legal-reference": "VĂN BẢN PHÁP LUẬT",
};

export const TAB_MODULE_MAP: Partial<Record<TabType, ModuleKey>> = {
  "GYM": "gym",
  "BÁO GIÁ": "quotation",
  "QUẢN LÝ Y TẾ": "healthcare",
  "TRỢ LÝ KIẾN TRÚC": "architect-assistant",
  "NHÂN SỰ": "hr",
  "KHO & SẢN PHẨM": "inventory",
  "SỬA CHỮA & BẢO HÀNH": "repair",
  "QUẢN LÝ TÀI NGUYÊN": "resource",
  "TRÒ CHUYỆN": "chat",
  "TRỢ LÝ AI": "chat",
  "QUẢN LÝ HỌC VIÊN": "student",
  "QUẢN LÝ LAO ĐỘNG": "worker",
  "QUẢN LÝ KHÁCH HÀNG": "customer",
  "ĐỐI TÁC": "student-partner",
  "ĐỐI TÁC LAO ĐỘNG": "labor-partner",
  "BÁN LẺ": "retail",
  "ĐỐI TÁC BÁN LẺ": "retail-partner",
  "TÀI CHÍNH": "finance",
  "MARKETING": "marketing",
  "CHIẾN DỊCH NỘI DUNG": "social-marketing",
  "OMNI INBOX": "omni-inbox",
  "ĐỐI SOÁT NHÀ MẠNG": "telecom-reconciliation",
  "KHO TRI THỨC": "company-knowledge",
  "ĐỐI TÁC PHÁP LUẬT": "legal-partner",
  "VĂN BẢN PHÁP LUẬT": "legal-reference",
};

export const MODULE_OPTIONS = [
  { key: "gym", label: MODULE_LABELS.gym, moduleKeys: ["gym"] },
  { key: "quotation", label: MODULE_LABELS.quotation, moduleKeys: ["quotation"] },
  { key: "healthcare", label: MODULE_LABELS.healthcare, moduleKeys: ["healthcare"] },
  { key: "architect-assistant", label: MODULE_LABELS["architect-assistant"], moduleKeys: ["architect-assistant"] },
  { key: "hr", label: MODULE_LABELS.hr, moduleKeys: ["hr"] },
  { key: "inventory", label: MODULE_LABELS.inventory, moduleKeys: ["inventory"] },
  { key: "resource", label: MODULE_LABELS.resource, moduleKeys: ["resource"] },
  { key: "chat", label: MODULE_LABELS.chat, moduleKeys: ["chat"] },
  { key: "student", label: MODULE_LABELS.student, moduleKeys: ["student"] },
  { key: "worker", label: MODULE_LABELS.worker, moduleKeys: ["worker"] },
  { key: "student-partner", label: MODULE_LABELS["student-partner"], moduleKeys: ["student-partner"] },
  { key: "labor-partner", label: MODULE_LABELS["labor-partner"], moduleKeys: ["labor-partner"] },
  { key: "customer", label: MODULE_LABELS.customer, moduleKeys: ["customer"] },
  { key: "retail", label: MODULE_LABELS.retail, moduleKeys: ["retail"] },
  { key: "retail-partner", label: MODULE_LABELS["retail-partner"], moduleKeys: ["retail-partner"] },
  { key: "repair", label: MODULE_LABELS.repair, moduleKeys: ["repair"] },
  { key: "finance", label: MODULE_LABELS.finance, moduleKeys: ["finance"] },
  { key: "marketing", label: MODULE_LABELS.marketing, moduleKeys: ["marketing"] },
  { key: "social-marketing", label: MODULE_LABELS["social-marketing"], moduleKeys: ["social-marketing"] },
  { key: "omni-inbox", label: MODULE_LABELS["omni-inbox"], moduleKeys: ["omni-inbox"] },
  { key: "telecom-reconciliation", label: MODULE_LABELS["telecom-reconciliation"], moduleKeys: ["telecom-reconciliation"] },
  { key: "company-knowledge", label: MODULE_LABELS["company-knowledge"], moduleKeys: ["company-knowledge"] },
  { key: "legal-partner", label: MODULE_LABELS["legal-partner"], moduleKeys: ["legal-partner"] },
  { key: "legal-reference", label: MODULE_LABELS["legal-reference"], moduleKeys: ["legal-reference"] },
] as const satisfies ReadonlyArray<{ key: string; label: string; moduleKeys: readonly ModuleKey[] }>;

/**
 * Mã quyền tối thiểu (OR — có 1 trong danh sách là đủ) để user được coi là có quyền
 * truy cập tab, dùng để hiển thị khóa (Lock icon) trên sidebar khi module đã bật cho
 * công ty nhưng user cá nhân không được cấp quyền nào liên quan.
 */
export const MODULE_READ_PERMISSIONS: Partial<Record<TabType, string[]>> = {
  "GYM": ["gym:read", "gym:manage"],
  "BÁO GIÁ": ["quotation:read", "quotation:manage"],
  "QUẢN LÝ Y TẾ": ["healthcare:read", "healthcare:manage"],
  "TRỢ LÝ KIẾN TRÚC": ["architect-assistant:read", "architect-assistant:manage"],
  "TỔNG QUAN": ["dashboard:read"],
  "NHÂN SỰ": ["hr:read", "access:read", "work:read", "timekeeping:read"],
  "ĐỐI TÁC": ["relationship:read", "relationship:manage"],
  "ĐỐI TÁC LAO ĐỘNG": ["labor-partner:read", "labor-partner:manage"],
  "KHO & SẢN PHẨM": ["inventory:read"],
  "QUẢN LÝ HỌC VIÊN": ["people:read", "people:manage"],
  "QUẢN LÝ LAO ĐỘNG": ["people:read", "people:manage"],
  "QUẢN LÝ KHÁCH HÀNG": ["customer:read", "customer:manage"],
  "SỬA CHỮA & BẢO HÀNH": ["repair:read", "repair:manage"],
  "QUẢN LÝ TÀI NGUYÊN": ["resource:read"],
  "BÁN LẺ": ["retail:read", "retail:manage"],
  "ĐỐI TÁC BÁN LẺ": ["retail-partner:read", "retail-partner:manage", "retail-partner-policy:manage", "retail-partner-self:read"],
  "TÀI CHÍNH": ["finance-wallet:read", "finance-wallet:manage", "finance-receivable:read", "finance-receivable:manage", "asset:read", "asset:manage"],
  "TRÒ CHUYỆN": ["chat:read"],
  "TRỢ LÝ AI": ["chat:read"],
  "MARKETING": ["marketing:read", "marketing:manage"],
  "CHIẾN DỊCH NỘI DUNG": ["marketing:read", "marketing:manage"],
  "OMNI INBOX": ["omni-inbox:read", "omni-inbox:manage"],
  "ĐỐI SOÁT NHÀ MẠNG": ["omni-inbox:manage"],
  "KHO TRI THỨC": ["company-knowledge:read", "company-knowledge:manage"],
  "ĐỐI TÁC PHÁP LUẬT": ["legal-partner:read", "legal-partner:manage"],
  "VĂN BẢN PHÁP LUẬT": ["legal-reference:read", "legal-reference:manage"],
  "TÍCH HỢP MARKETING": ["social-integration:read", "social-integration:manage"],
  "GÓI AI & LƯỢT SỬ DỤNG": ["marketing:read", "omni-inbox:read", "company-knowledge:read", "social-integration:read", "quotation-ai:read", "quotation-ai:manage"],
};

export function canViewAiSubscription(user: UserProfile | null | undefined): boolean {
  return Boolean(user?.companyCode)
    && (user?.role === "admin" || user?.role === "superadmin"
      || Boolean(user?.permissions?.some((code) => code === "*" || MODULE_READ_PERMISSIONS["GÓI AI & LƯỢT SỬ DỤNG"]!.includes(code) || code === "architect-ai:read" || code === "architect-ai:manage")));
}

/**
 * Cấu hình ẩn tạm các module ở tầng UI (global — áp dụng cho mọi người dùng).
 * Đây là nguồn sự thật duy nhất: sidebar, router, cài đặt, header, dashboard đều
 * đọc từ đây. Muốn hiện lại module chỉ cần bỏ khỏi các tập hợp bên dưới.
 *
 * Các mục dưới đây chỉ còn phục vụ tương thích URL/quyền cũ; module đã được gỡ khỏi router ứng dụng.
 */
export const HIDDEN_TABS = new Set<TabType>();

export function isTabHidden(tab: TabType): boolean {
  return HIDDEN_TABS.has(tab);
}

/**
 * Các sub-tab trong trang Cài đặt bị ẩn (giá trị `value` của sub-tab).
 * personal-integrations = "MXH Cá Nhân", company-integrations = "MXH Doanh nghiệp".
 */
export const HIDDEN_SETTINGS_SUBTABS = new Set<string>([
  "personal-integrations",
  "company-integrations",
]);

export function isSettingsSubTabHidden(value: string): boolean {
  return HIDDEN_SETTINGS_SUBTABS.has(value);
}

/** Ẩn khối cấu hình AI trả lời tự động (thuộc CRM omni-inbox) trong Cấu hình ERP */
export const HIDE_AI_AUTO_REPLY = true;

/**
 * Thiếu dữ liệu (company cũ) → bật tất cả.
 */
export function isModuleEnabled(enabledModules: string[] | undefined, key: ModuleKey): boolean {
  if (key === "retail-partner") return Boolean(enabledModules?.includes("retail") && enabledModules.includes(key));
  if ((key === "student-partner" || key === "labor-partner") && enabledModules?.includes("partner")) return true;
  if (key === "gym" || key === "retail" || key === "finance" || key === "social-marketing" || key === "omni-inbox" || key === "telecom-reconciliation" || key === "company-knowledge" || key === "legal-partner" || key === "legal-reference" || key === "quotation" || key === "healthcare" || key === "architect-assistant") return Boolean(enabledModules?.includes(key));
  if (!enabledModules) return true;
  if (enabledModules.length === 0) return false;
  return enabledModules.includes(key);
}

function isTabEnabled(tab: TabType, enabledModules: string[] | undefined): boolean {
  if (tab === "GÓI AI & LƯỢT SỬ DỤNG") return true;
  if (tab === "ĐỐI TÁC" && !isModuleEnabled(enabledModules, "student")) return false;
  if (tab === "ĐỐI TÁC LAO ĐỘNG" && !isModuleEnabled(enabledModules, "worker")) return false;
  const moduleKey = TAB_MODULE_MAP[tab];
  return !moduleKey || isModuleEnabled(enabledModules, moduleKey);
}

/** Keep permanent tabs and tenant modules that are enabled. */
export function filterEnabledTabs(tabs: TabType[], enabledModules: string[] | undefined, _legacyBusinessType?: unknown): TabType[] {
  return tabs.filter((tab) => isTabEnabled(tab, enabledModules));
}

/** Resolve direct navigation to a disabled module without rendering restricted content. */
export function resolveEnabledTab(tab: TabType, enabledModules: string[] | undefined, _legacyBusinessType?: unknown): TabType {
  return !isTabHidden(tab) && isTabEnabled(tab, enabledModules) ? tab : "TỔNG QUAN";
}
