import type { ICommissionLevel } from "../student-management/interfaces/commission-level.interface";
import { CommissionLevel } from "../student-management/models/commission-level.model";
import { model, Schema } from "mongoose";
import type { IPartner } from "../student-management/interfaces/partner.interface";
import { Partner } from "../student-management/models/partner.model";

const legalSchema = Partner.schema.clone();
legalSchema.add({
  manualCommissions: [new Schema({
    key: { type: String, required: true },
    amount: { type: Number, required: true, min: 1 },
    date: { type: String, required: true },
    note: { type: String, required: true, maxlength: 500 },
    createdBy: { type: String, required: true },
  }, { _id: false })],
});
export const LegalPartner = model<IPartner>("LegalPartner", legalSchema);

export const LegalCommissionLevel = model<ICommissionLevel>("LegalCommissionLevel", CommissionLevel.schema.clone());
export const LegalReferral = model("LegalReferral", new Schema({
  partnerId: { type: String, required: true, index: true },
  fullName: { type: String, required: true },
  phone: { type: String, default: "" },
  fee: { type: String, required: true },
  registrationDate: { type: String, required: true },
  status: { type: [String], default: ["Đã giới thiệu"] },
}, { timestamps: true }));
