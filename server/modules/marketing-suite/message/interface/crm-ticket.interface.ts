import { Document } from "mongoose";
import type { LeadNeed, LeadTargetModule } from "../../../../../shared/marketing-suite/lead-intake";
import type { LeadCustomerTransfer } from "../../../../../shared/marketing-suite/lead-customer-transfer";
import type { LeadChatSummary } from "../../../../../shared/marketing-suite/lead-chat-summary";
import type { TelecomInvoicePlatform } from "../../../../../shared/marketing-suite/telecom-invoice";

export interface ILeadProductSelection {
  productId: string;
  name: string;
  price: number;
  quantity: number;
}

export interface ILeadIntakeFieldSnapshot {
  key: string;
  label: string;
  question: string;
  type: string;
  required: boolean;
  options: string[];
}

export interface ICRMTicket extends Document {
  createdAt?: Date;
  updatedAt?: Date;
  customerName: string;
  excelImportKey?: string;
  excelImportSource?: string;
  excelImportRowId?: string;
  company: string;
  value: number;
  phone: string;
  avatar: string;
  email: string;
  productOfChoice: string;
  status: "cold" | "warm" | "hot" | "won" | "upsell";
  lastInteraction?: string;
  companyCode: string;
  selectedProducts?: ILeadProductSelection[];
  answers?: Record<string, string>;
  intakeSearchText?: string;
  intakeFields?: ILeadIntakeFieldSnapshot[];
  sourcePlatform?: "facebook" | "zalo" | "tiktok";
  sourceAccountId?: string;
  sourceConversationId?: string;
  intakeProfileId?: string;
  intakeProfileVersion?: number;
  intakeRevision?: number;
  intakeStaffFields?: string[];
  lastIntakeMessageId?: string;
  lastIntakeMessageAt?: Date;
  collectionStatus?: "collecting" | "complete" | "needs_human";
  lastInteractionAt?: Date;
  customerId?: string;
  telecomSubscriberCode?: string;
  telecomDocumentKey?: string;
  hasContractPhotos?: boolean;
  telecomConversationId?: string;
  telecomPageId?: string;
  telecomPlatform?: TelecomInvoicePlatform;
  customerTransfer?: LeadCustomerTransfer<Date>;
  needs?: LeadNeed[];
  chatSummary?: LeadChatSummary;
  moduleSync?: { targetModule: LeadTargetModule; targetRecordId: string; syncedAt: Date; syncedBy: string };
}
