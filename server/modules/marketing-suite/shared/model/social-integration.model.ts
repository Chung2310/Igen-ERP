import { Schema, model } from "mongoose";
import { ISocialIntegration } from "../interface/social-integration.interface.ts";
import { AiAutoReplyConfigSchema } from "../../../../model/user.model.ts";
import { protectMarketingSecrets } from "../secret-fields";

const SocialIntegrationSchema = new Schema<ISocialIntegration>({
  companyCode: { type: String, required: true, index: true },
  platform: { type: String, enum: ["Facebook", "TikTok", "Zalo"], required: true, index: true },
  displayName: { type: String, required: true },
  tiktokOpenId: { type: String, index: true },
  username: { type: String, index: true },
  avatarUrl: { type: String },
  isConnected: { type: Boolean, default: true, index: true },
  facebookPublishHealth: { type: String, enum: ["valid", "reconnect", "unverified"] },
  facebookCheckedAt: { type: Date, index: true },
  connectedAt: { type: Date, default: Date.now },
  createdBy: { type: String, required: true },
  blotatoAccountId: { type: String, index: true },
  fbAppId: { type: String },      // Facebook App ID (từ Meta Developer, mỗi công ty có riêng)
  facebookUserToken: { type: String, select: false },
  facebookUserExpiresAt: Date,
  facebookRevision: String,
  facebookReconnectRequired: Boolean,
  facebookUserId: { type: String, index: true },
  accessToken: { type: String },
  refreshToken: { type: String },
  tokenExpiredAt: { type: Date },
  appSecret: { type: String },    // Facebook App Secret (từ Meta Developer, mỗi công ty có riêng)
  verifyToken: { type: String },
  zaloAppMode: { type: String, enum: ["default", "custom"], default: "default" },
  zaloAppId: String,
  zaloAppSecret: String,
  zaloWebhookSecret: String,
  zaloTokenAppId: String,
  zaloConnectionVersion: { type: Number, default: 0 },
  isMock: { type: Boolean, default: false },
  aiAutoReplyConfig: { type: AiAutoReplyConfigSchema, default: () => ({}) },
  leadSheetConfig: {
    enabled: { type: Boolean, default: false },
    spreadsheetUrl: { type: String, default: "", trim: true },
    spreadsheetId: { type: String, default: "", trim: true },
    sheetName: { type: String, default: "Leads", trim: true, maxlength: 80 },
    updatedAt: { type: Date },
  },
  crmLeadSheetConfig: {
    enabled: { type: Boolean, default: false },
    spreadsheetUrl: { type: String, default: "", trim: true },
    spreadsheetId: { type: String, default: "", trim: true },
    sheetName: { type: String, default: "Leads", trim: true, maxlength: 80 },
    updatedAt: { type: Date },
  },
  orderSheetConfig: {
    enabled: { type: Boolean, default: false },
    spreadsheetUrl: { type: String, default: "", trim: true },
    spreadsheetId: { type: String, default: "", trim: true },
    ordersSheetName: { type: String, default: "Orders", trim: true },
    itemsSheetName: { type: String, default: "OrderItems", trim: true },
    writeTrigger: { type: String, enum: ["customer_confirmed"], default: "customer_confirmed" },
    updatedAt: { type: Date },
  },
});


SocialIntegrationSchema.index({ platform: 1, username: 1, isConnected: 1 });
SocialIntegrationSchema.index({ companyCode: 1, platform: 1, isConnected: 1 });

protectMarketingSecrets(SocialIntegrationSchema, ["facebookUserToken", "accessToken", "refreshToken", "appSecret", "verifyToken", "zaloAppSecret", "zaloWebhookSecret"]);
SocialIntegrationSchema.index({ platform: 1, username: 1 }, { unique: true, partialFilterExpression: { isConnected: true, username: { $type: "string" } } });
export const SocialIntegrationModel = model<ISocialIntegration>(
  "SocialIntegration",
  SocialIntegrationSchema
);
