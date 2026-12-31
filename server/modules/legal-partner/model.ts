import type { ICommissionLevel } from "../student-management/interfaces/commission-level.interface";
import { CommissionLevel } from "../student-management/models/commission-level.model";
import { model, Schema } from "mongoose";
import type { IPartner } from "../student-management/interfaces/partner.interface";
import { Partner } from "../student-management/models/partner.model";

export const LegalPartner = model<IPartner>("LegalPartner", Partner.schema.clone());

export const LegalCommissionLevel = model<ICommissionLevel>("LegalCommissionLevel", CommissionLevel.schema.clone());
export const LegalReferral = model("LegalReferral", new Schema({
  partnerId: { type: String, required: true, index: true },
  fullName: { type: String, required: true },
  phone: { type: String, default: "" },
  fee: { type: String, required: true },
  registrationDate: { type: String, required: true },
  status: { type: [String], default: ["Đã giới thiệu"] },
}, { timestamps: true }));
