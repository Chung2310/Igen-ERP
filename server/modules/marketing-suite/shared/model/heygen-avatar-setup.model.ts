import { model, Schema, type Types } from "mongoose";

export type HeyGenAvatarSetupStatus = "pending" | "paid" | "cancelled";

export interface HeyGenAvatarSetupOrderRecord {
  companyCode: string;
  createdBy: string;
  amountUsd: number;
  exchangeRateVndPerUsd: number;
  amountVnd: number;
  accountNumber: string;
  bankId: string;
  accountName: string;
  paymentCode: string;
  legacyPaymentCode?: string;
  paymentProvider: "sepay";
  status: HeyGenAvatarSetupStatus;
  sepayTransactionId?: string;
  sepayReferenceCode?: string;
  paidAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const HeyGenAvatarSetupOrderSchema = new Schema<HeyGenAvatarSetupOrderRecord>({
  companyCode: { type: String, required: true, trim: true, uppercase: true, index: true },
  createdBy: { type: String, required: true, index: true },
  amountUsd: { type: Number, required: true, min: 60, max: 60 },
  exchangeRateVndPerUsd: { type: Number, required: true, min: 27_000, max: 27_000 },
  amountVnd: { type: Number, required: true, min: 1_620_000, max: 1_620_000, validate: Number.isSafeInteger },
  accountNumber: { type: String, required: true },
  bankId: { type: String, required: true },
  accountName: { type: String, required: true },
  paymentCode: { type: String, required: true, maxlength: 25, trim: true, uppercase: true },
  legacyPaymentCode: { type: String, default: "", maxlength: 25, trim: true, uppercase: true },
  paymentProvider: { type: String, enum: ["sepay"], default: "sepay" },
  status: { type: String, enum: ["pending", "paid", "cancelled"], default: "pending", index: true },
  sepayTransactionId: { type: String, trim: true },
  sepayReferenceCode: { type: String, trim: true },
  paidAt: Date,
}, { timestamps: true });

HeyGenAvatarSetupOrderSchema.index({ paymentCode: 1 }, { unique: true });
HeyGenAvatarSetupOrderSchema.index({ legacyPaymentCode: 1 }, { sparse: true });
HeyGenAvatarSetupOrderSchema.index({ paymentProvider: 1, sepayTransactionId: 1 }, {
  unique: true,
  partialFilterExpression: { sepayTransactionId: { $type: "string" } },
});
HeyGenAvatarSetupOrderSchema.index({ companyCode: 1, createdBy: 1, status: 1, createdAt: -1 });

export const HeyGenAvatarSetupOrderModel = model<HeyGenAvatarSetupOrderRecord & { _id: Types.ObjectId }>("HeyGenAvatarSetupOrder", HeyGenAvatarSetupOrderSchema);
