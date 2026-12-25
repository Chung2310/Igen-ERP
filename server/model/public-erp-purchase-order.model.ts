import { Schema, model } from "mongoose";
import type { IndustryPricingSelection, IndustryPackage, Payment, PlanCode } from "../../src/shared/erpPricing";
import { MODULE_KEYS, type ModuleKey } from "../config/module-keys";

export type PublicErpPurchaseStatus = "pending_payment" | "paid_pending_activation" | "activated" | "payment_failed";
export type AccountSetupEmailStatus = "not_required" | "pending" | "sent" | "failed";

export interface PublicErpPurchaseOrderRecord {
  contract?: import("../../src/shared/erpLimits").Contract;
  change?: { requestedBy?: string; companyCode: string; revision: string; kind: "expand" | "renew" | "next"; expiresAt: Date };
  orderCode: number;
  planCode: PlanCode;
  planName: string;
  payment: Payment;
  months: number;
  scale: { employees: number; operators: number; sales: number; branches: number };
  industryPackage: { code: IndustryPackage; name: string; monthlyPrice: number; totalPrice: number };
  industrySelection?: IndustryPricingSelection;
  entitledModules: ModuleKey[];
  publicAppOrigin: string;
  listMonthlyVnd: number;
  discountRate: number;
  discountVnd: number;
  amountVnd: number;
  customer: { companyName: string; contactName: string; email: string; phone: string; taxCode: string };
  status: PublicErpPurchaseStatus;
  accountSetupEmailStatus: AccountSetupEmailStatus;
  accountSetupEmailAttemptedAt: Date | null;
  provisioningIssue: string;
  paymentCode?: string;
  sepayAccountNumber?: string;
  sepayTransactionId?: string;
  paymentLinkId: string;
  checkoutUrl: string;
  publicTokenHash: string;
  checkoutSetupHash?: string;
  activatedAdminId?: string;
  paidAt: Date | null;
  activatedAt: Date | null;
  activatedBy: string;
  activatedCompanyCode: string;
  activationReason: string;
  createdAt: Date;
  updatedAt: Date;
}

const schema = new Schema<PublicErpPurchaseOrderRecord>({
  contract: Schema.Types.Mixed,
  change: Schema.Types.Mixed,
  orderCode: { type: Number, required: true, unique: true, index: true },
  planCode: { type: String, enum: ["basic", "advanced", "complete"], required: true },
  planName: { type: String, required: true },
  payment: { type: String, enum: ["month", "year", "two-years", "three-years"], required: true },
  months: { type: Number, required: true, min: 1, max: 36 },
  scale: {
    employees: { type: Number, required: true, min: 5, max: 300 },
    operators: { type: Number, required: true, min: 1, max: 100 },
    sales: { type: Number, required: true, min: 0, max: 30 },
    branches: { type: Number, required: true, min: 1, max: 10 },
  },
  industryPackage: {
    code: { type: String, required: true }, name: { type: String, required: true },
    monthlyPrice: { type: Number, required: true, min: 0 }, totalPrice: { type: Number, required: true, min: 0 },
  },
  industrySelection: { type: Schema.Types.Mixed, default: undefined },
  entitledModules: { type: [String], enum: MODULE_KEYS, default: () => [] },
  publicAppOrigin: { type: String, default: "" },
  listMonthlyVnd: { type: Number, required: true, min: 0 },
  discountRate: { type: Number, required: true, min: 0, max: 1 },
  discountVnd: { type: Number, required: true, min: 0 },
  amountVnd: { type: Number, required: true, min: 2000, validate: Number.isSafeInteger },
  customer: {
    companyName: { type: String, required: true, trim: true, maxlength: 160 },
    contactName: { type: String, required: true, trim: true, maxlength: 120 },
    email: { type: String, required: true, trim: true, lowercase: true, maxlength: 254 },
    phone: { type: String, required: true, trim: true, maxlength: 30 },
    taxCode: { type: String, default: "", trim: true, maxlength: 30 },
  },
  status: { type: String, enum: ["pending_payment", "paid_pending_activation", "activated", "payment_failed"], required: true, default: "pending_payment", index: true },
  accountSetupEmailStatus: { type: String, enum: ["not_required", "pending", "sent", "failed"], default: "not_required" },
  accountSetupEmailAttemptedAt: { type: Date, default: null },
  provisioningIssue: { type: String, default: "", maxlength: 500 },
  paymentCode: { type: String, match: /^IGERP[A-F0-9]{12}$/, immutable: true },
  sepayAccountNumber: { type: String, immutable: true },
  sepayTransactionId: String,
  paymentLinkId: { type: String, default: "" },
  checkoutUrl: { type: String, default: "" },
  checkoutSetupHash: { type: String, select: false },
  activatedAdminId: { type: String, select: false },
  publicTokenHash: { type: String, required: true, select: false },
  paidAt: { type: Date, default: null },
  activatedAt: { type: Date, default: null },
  activatedBy: { type: String, default: "" },
  activatedCompanyCode: { type: String, default: "" },
  activationReason: { type: String, default: "", maxlength: 500 },
}, { timestamps: true });

schema.index({ paymentCode: 1 }, { unique: true, sparse: true });
schema.index({ sepayTransactionId: 1 }, { unique: true, sparse: true });
schema.index({ status: 1, createdAt: -1 });
schema.index({ activatedCompanyCode: 1, status: 1, activatedAt: -1 });

export const PublicErpPurchaseOrderModel = model<PublicErpPurchaseOrderRecord>("PublicErpPurchaseOrder", schema);
