import { Document } from "mongoose";
import type { InventoryWorkspaceMode } from "../../shared/inventory/catalog-workspace";

export interface ICompanyDriveOAuth {
  refreshToken: string;
  connectedEmail: string;
  connectedAt?: Date | null;
}

export interface ICompanyLocationConfig {
  latitude: number;
  longitude: number;
  allowedRadius: number;
  addressName?: string;
  checkInLimit?: string;
  checkOutLimit?: string;
  lunchBreakStart?: string;
  lunchBreakEnd?: string;
  workingDays?: number[];
}

export interface ICompanyDashboardReportConfig {
  enabled: boolean;
  recipients: string[];
  hourLocal: number;
  lastSentDate?: string;
}

export interface ICompanySmtpConfig { host: string; port: number; secure: boolean; user: string; passwordEncrypted: string; fromEmail: string; fromName: string; updatedAt?: Date; }
export interface ICelebrationTemplate { subject: string; html: string; }
export interface ICompanyCelebrationConfig { birthdayEnabled: boolean; holidayEnabled: boolean; sendTime: string; birthdayTemplate: ICelebrationTemplate; holidayTemplate: ICelebrationTemplate; holidayOverrides?: Array<{ date: string; enabled: boolean; subject?: string; html?: string }>; }

export interface ICompanyVietqrConfig {
  bankId: string;
  accountNo: string;
  accountName: string;
}

export interface ICompanyContractConfig {
  expiryAlertDays: number;
  notifyManagers?: boolean;
}

export interface ICompany extends Document {
  elevenlabsConfig?: import("../modules/marketing-suite/shared/interface/company.interface").ICompanyElevenLabsConfig;
  heygenConfig?: import("../modules/marketing-suite/shared/interface/company.interface").ICompanyHeyGenConfig;
  telegramOrderConfig?: import("../modules/marketing-suite/shared/interface/company.interface").ICompanyTelegramOrderConfig;
  sepayConfig?: import("../modules/marketing-suite/shared/interface/company.interface").ICompanySepayConfig;
  productCatalogConfig?: import("../modules/marketing-suite/shared/interface/company.interface").ICompanyProductCatalogConfig;
  cakeCatalogConfig?: import("../modules/marketing-suite/shared/interface/company.interface").ICompanyCakeCatalogConfig;
  code: string;
  name: string;
  createdAt: Date;
  ownerEmail: string;
  businessType?: "education" | "labor" | "service" | "recruitment" | "general";
  inventoryWorkspaceMode?: InventoryWorkspaceMode;
  /** Các module nghiệp vụ được bật cho doanh nghiệp. Rỗng/thiếu = bật tất cả. */
  enabledModules?: string[];
  serviceSubscription?: { next?: { contract: import('../../src/shared/erpLimits').Contract; modules: string[]; planId: unknown; planName: string; startsAt: Date; expiresAt: Date; assignedBy: string; priceVnd: number; status: "active" }; contract?: import('../../src/shared/erpLimits').Contract; planId: unknown; planName: string; priceVnd: number; modules: string[]; startsAt: Date; expiresAt: Date; status: "active" | "cancelled"; assignedBy: string } | null;
  /** Link thư mục Google Drive dùng chung cho toàn công ty (tài liệu). */
  driveFolderLink?: string;
  /** OAuth Google Drive riêng của công ty (mỗi công ty kết nối tài khoản Google của họ). */
  driveOAuth?: ICompanyDriveOAuth;
  /** ID thư mục do app tạo trong Drive của công ty để chứa tài liệu. */
  driveFolderId?: string;
  locationConfig?: ICompanyLocationConfig;
  annualLeaveDays?: number;
  dashboardReportConfig?: ICompanyDashboardReportConfig;
  smtpConfig?: ICompanySmtpConfig;
  celebrationConfig?: ICompanyCelebrationConfig;
  vietqrConfig?: ICompanyVietqrConfig;
  contractConfig?: ICompanyContractConfig;

  lifecycleStatus?: "active" | "suspended" | "archived" | "scheduled-deletion";
  lifecycleChangedAt?: Date;
  deletionScheduledAt?: Date | null;
  retentionEndsAt?: Date | null;
  deletionReason?: string;
}
