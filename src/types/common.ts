
export type TabType =
  | "GYM"
  | "TRỢ LÝ KIẾN TRÚC"
  | "BÁO GIÁ"
  | "QUẢN LÝ Y TẾ"
  | "QUẢN LÝ LAO ĐỘNG"
  | "QUẢN LÝ KHÁCH HÀNG"
  | "BÁN LẺ"
  | "ĐỐI TÁC BÁN LẺ"
  | "TÀI CHÍNH"
  | "MARKETING"
  | "CHIẾN DỊCH NỘI DUNG"
  | "OMNI INBOX"
  | "ĐỐI SOÁT NHÀ MẠNG"
  | "KHO TRI THỨC"
  | "ĐỐI TÁC PHÁP LUẬT"
  | "VĂN BẢN PHÁP LUẬT"
  | "TÍCH HỢP MARKETING"
  | "GÓI AI & LƯỢT SỬ DỤNG"
  | "TỔNG QUAN"
  | "NHÂN SỰ"
  | "ĐỐI TÁC LAO ĐỘNG"
  | "ĐỐI TÁC"
  | "KHO & SẢN PHẨM"
  | "SỬA CHỮA & BẢO HÀNH"
  | "QUẢN LÝ TÀI NGUYÊN"
  | "TRÒ CHUYỆN"
  | "TRỢ LÝ AI"
  | "TÀI NGUYÊN"
  | "QUẢN LÝ HỌC VIÊN"
  | "PHÂN TÍCH & BÁO CÁO"
  | "QUẢN TRỊ USER"
  | "CÀI ĐẶT";

export interface GoogleDriveIntegration {
  isConnected: boolean;
  driveEmail: string;
  connectedAt?: any | null;
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  role: string;
  permissions?: string[];
  createdAt: any;
  birthDate?: string;
  jobTitle?: string;
  qualification?: string;
  department?: string;
  jobDescriptionLink?: string;
  phone?: string;
  level?: number;
  parentId?: string;
  status?: "online" | "offline";
  division?: string;
  companyCode?: string;
  companyName?: string;
  branchId?: string;
  branchName?: string;
  /** Module nghiệp vụ được bật cho doanh nghiệp. Thiếu hoặc rỗng = bật tất cả. */
  canManagePayroll?: boolean;
  canReconcilePayroll?: boolean;
  canUseConversationSales?: boolean;
  canPersonalizeAssistant?: boolean;
  canUseAssistantVisualTools?: boolean;
  canUseAccountBot?: boolean;
  canUseAdvancedMarketing?: boolean;
  subscriptionExpiresAt?: string;
  subscriptionVersion?: string;
  canUseAdvancedFeatures?: boolean;
  canUseCompleteFeatures?: boolean;
  canUseWorkManagement?: boolean;
  canUseFinancialReports?: boolean;
  canUseAdvancedErpConfig?: boolean;
  canUseCustomFields?: boolean;
  canUseCompanyCommunications?: boolean;
  canViewActivity?: boolean;
  enabledModules?: string[];
  businessType?: "education" | "labor" | "service" | "recruitment" | "general";
  monthlySalary?: number;
  isLeader?: boolean;
  isActive?: boolean;
}

export interface CompanyProfile {
  id: string;
  code: string;
  name: string;
  createdAt: any;
  ownerEmail: string;
  enabledModules?: string[];
  businessType?: "education" | "labor" | "service" | "recruitment" | "general";
  monthlySalary?: number;
}

export interface TelegramLinkStatus {
  linked: boolean;
  telegramChatId: number | null;
  telegramUserId: number | null;
  linkedAt: any | null;
  pendingCode: string | null;
  pendingCodeExpiresAt: any | null;
  botUsername: string;
}
