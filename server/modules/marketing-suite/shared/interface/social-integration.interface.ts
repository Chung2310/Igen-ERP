import { Document } from "mongoose";
import { IAiAutoReplyConfig } from "./user.interface.ts";

export interface IOrderSheetConfig {
  enabled: boolean;
  spreadsheetUrl: string;
  spreadsheetId: string;
  ordersSheetName: string;
  itemsSheetName: string;
  writeTrigger: "customer_confirmed";
  updatedAt?: Date;
}

export interface ISocialIntegration extends Document {
  tiktokOpenId?: string;
  companyCode: string;
  platform: "Facebook" | "TikTok" | "Zalo";
  displayName: string;
  username?: string;
  avatarUrl?: string;
  isConnected: boolean;
  facebookPublishHealth?: "valid" | "reconnect" | "unverified";
  facebookCheckedAt?: Date | null;
  connectedAt: Date;
  createdBy: string;
  blotatoAccountId?: string;
  fbAppId?: string;        // Facebook App ID (App ID từ Meta Developer)
  facebookUserId?: string;
  facebookUserToken?: string;
  facebookUserExpiresAt?: Date;
  facebookRevision?: string;
  facebookReconnectRequired?: boolean;
  accessToken?: string;
  refreshToken?: string;
  tokenExpiredAt?: Date;
  appSecret?: string;      // Facebook App Secret (Khóa bí mật từ Meta Developer)
  verifyToken?: string;
  zaloAppMode?: "default" | "custom";
  zaloAppId?: string;
  zaloAppSecret?: string;
  zaloWebhookSecret?: string;
  zaloTokenAppId?: string;
  zaloConnectionVersion?: number;
  isMock: boolean;
  aiAutoReplyConfig?: IAiAutoReplyConfig;
  orderSheetConfig?: IOrderSheetConfig;
  leadSheetConfig?: { enabled: boolean; spreadsheetUrl: string; spreadsheetId: string; sheetName: string; updatedAt?: Date };
  crmLeadSheetConfig?: { enabled: boolean; spreadsheetUrl: string; spreadsheetId: string; sheetName: string; updatedAt?: Date };
}

