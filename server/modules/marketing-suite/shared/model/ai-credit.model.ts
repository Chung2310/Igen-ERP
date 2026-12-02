import { model, Schema, type Types } from "mongoose";

export type AiCreditBillingPeriod = "month" | "year";
export type AiCreditPurchaseStatus = "pending" | "paid" | "expired" | "cancelled";

export interface AiCreditPurchaseRecord {
  companyCode: string;
  createdBy: string;
  monthlyCredits: number;
  purchasedCredits: number;
  creditsRemaining: number;
  creditsReserved: number;
  billingPeriod: AiCreditBillingPeriod;
  amountVnd: number;
  accountNumber: string;
  bankId: string;
  accountName: string;
  paymentCode: string;
  paymentProvider: "sepay";
  status: AiCreditPurchaseStatus;
  sepayTransactionId?: string;
  sepayReferenceCode?: string;
  paidAt?: Date;
  startsAt?: Date;
  expiresAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const integer = { validator: Number.isSafeInteger, message: "Giá trị phải là số nguyên." };

const creditAmount = {
  validator: (value: number) => Number.isFinite(value) && value >= 0 && Math.abs(value * 10 - Math.round(value * 10)) < 1e-8,
  message: "Credit phải là số không âm, theo bước 0,1.",
};

const AiCreditPurchaseSchema = new Schema<AiCreditPurchaseRecord>({
  companyCode: { type: String, required: true, trim: true, uppercase: true, index: true },
  createdBy: { type: String, required: true, index: true },
  monthlyCredits: { type: Number, required: true, min: 500, max: 25_000, validate: integer },
  purchasedCredits: { type: Number, required: true, min: 500, max: 300_000, validate: integer },
  creditsRemaining: { type: Number, default: 0, min: 0, validate: creditAmount },
  creditsReserved: { type: Number, default: 0, min: 0, validate: creditAmount },
  billingPeriod: { type: String, enum: ["month", "year"], required: true },
  amountVnd: { type: Number, required: true, min: 500_000, max: 300_000_000, validate: integer },
  accountNumber: { type: String, required: true },
  accountName: { type: String, required: true },
  bankId: { type: String, required: true },
  paymentCode: { type: String, required: true, maxlength: 30, trim: true, uppercase: true },
  paymentProvider: { type: String, enum: ["sepay"], default: "sepay" },
  status: { type: String, enum: ["pending", "paid", "expired", "cancelled"], default: "pending", index: true },
  sepayTransactionId: { type: String, trim: true },
  sepayReferenceCode: { type: String, trim: true },
  paidAt: Date,
  startsAt: Date,
  expiresAt: Date,
}, { timestamps: true });

AiCreditPurchaseSchema.index({ paymentCode: 1 }, { unique: true });
AiCreditPurchaseSchema.index({ companyCode: 1, status: 1, expiresAt: 1, creditsRemaining: 1 });
AiCreditPurchaseSchema.index({ paymentProvider: 1, sepayTransactionId: 1 }, {
  unique: true,
  partialFilterExpression: { sepayTransactionId: { $type: "string" } },
});

export const AiCreditPurchaseModel = model<AiCreditPurchaseRecord & { _id: Types.ObjectId }>("AiCreditPurchase", AiCreditPurchaseSchema);
