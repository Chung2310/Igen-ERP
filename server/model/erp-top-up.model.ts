import { model, Schema } from "mongoose";
import { topUpKinds, type TopUpLedgerKind } from "../../src/shared/erpTopUp";

const schema = new Schema({
  companyCode: { type: String, required: true, uppercase: true },
  actorId: { type: String, required: true },
  requestId: { type: String, required: true },
  orderCode: { type: Number, required: true, unique: true },
  kind: { type: String, enum: [...topUpKinds, "video-gift"] satisfies TopUpLedgerKind[], required: true },
  quantity: { type: Number, required: true, min: 1 },
  unitPrice: { type: Number, required: true, min: 0 },
  amount: { type: Number, required: true, min: 0 },
  months: { type: Number, required: true, min: 1 },
  status: { type: String, enum: ["pending", "paid", "cancelled", "failed"], default: "pending", required: true },
  paymentLinkId: String,
  checkoutUrl: String,
  paidAt: Date,
  expiresAt: Date,
  remaining: { type: Number, default: 0, min: 0 },
}, { timestamps: true });
schema.index({ companyCode: 1, actorId: 1, requestId: 1 }, { unique: true });
schema.index({ companyCode: 1, status: 1, expiresAt: 1 });
schema.index({ companyCode: 1, createdAt: -1 });
export const ErpTopUp = model("ErpTopUp", schema);
