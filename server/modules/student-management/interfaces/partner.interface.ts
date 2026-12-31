import { Document } from "mongoose";
import type { CustomFieldValues } from "./custom-field.interface";

export interface IPayout {
  id: string;
  amount: number;
  date: string;
  method: "Tiền mặt" | "Chuyển khoản";
  note?: string;
}

export interface ManualCommission {
  key: string;
  amount: number;
  date: string;
  note: string;
  createdBy: string;
}

export interface IPartner extends Document {
  manualCommissions?: ManualCommission[];
  customFields?: CustomFieldValues;
  name: string;
  phone: string;
  email?: string;
  commissionType: "percentage" | "fixed";
  commissionValue: number;
  bankName?: string;
  bankAccountNo?: string;
  bankAccountName?: string;
  isActive: boolean;
  ownerId: string;
  branchId?: string;
  notes?: string;
  payoutHistory?: IPayout[];
  createdAt?: Date;
  updatedAt?: Date;
}
