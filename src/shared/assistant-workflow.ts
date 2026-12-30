import { ngocHuyenVoice, type AssistantSpeechVoice } from "./assistant-speech-voices";
import type { AssistantGeneratedFile, AssistantIllustration, AssistantSource } from "./assistant-document";
import { DEFAULT_ASSISTANT_CHAT_MODEL, type AssistantChatModelId } from "./assistant-chat-models";

export interface AssistantDataShape {
  type: string;
  required?: boolean;
  requiredWhen?: AssistantRequiredCondition;
  nullable?: boolean;
  keys?: Record<string, AssistantDataShape>;
  items?: AssistantDataShape;
  options?: (string | number | boolean)[];
  min?: number;
  exclusiveMin?: boolean;
  max?: number;
  integer?: boolean;
  pattern?: string;
  minItems?: number;
  maxItems?: number;
  minProperties?: number;
  open?: boolean;
  reference?: string;
  referenceValueKey?: string;
  referenceParentKey?: string;
  referenceParentOptional?: boolean;
  referenceContext?: Record<string, string | number | boolean>;
  label?: string;
}
export type AssistantValue = string | number | boolean;
export interface AssistantRequiredCondition {
  field: string;
  equals?: AssistantValue | AssistantValue[];
  present?: boolean;
}
export interface AssistantField {
  key: string;
  label: string;
  type: "text" | "email" | "phone" | "date" | "datetime" | "number" | "boolean" | "reference" | "json";
  max?: number;
  structure?: AssistantDataShape;
  source?: "path" | "query" | "body";
  apiKey?: string;
  systemRequired?: boolean;
  required?: boolean;
  defaultValue?: AssistantValue;
  options?: string[];
  min?: number;
  exclusiveMin?: boolean;
  integer?: boolean;
  pattern?: string;
  requiredWhen?: AssistantRequiredCondition;
  minItems?: number;
  /** Another editable field representing the same information, e.g. a selected doctor or an external name. */
  alternativeField?: string;
  reference?: string;
  referenceValueKey?: string;
  referenceParentKey?: string;
  referenceContext?: Record<string, string | number | boolean>;
}
export interface AssistantWorkflow {
  actionId: string;
  title: string;
  module: string;
  description: string;
  sourceText?: string;
  fields: AssistantField[];
  enabled: boolean;
  instructions: string;
  requireConfirmation: boolean;
  confirmationLocked: boolean;
  version: number;
}
export interface AssistantWorkflowUpdate {
  sourceText?: string;
  version: number;
  enabled: boolean;
  instructions: string;
  requireConfirmation: boolean;
  fields: { key: string; required: boolean; defaultValue?: AssistantValue }[];
}
export interface QuotationProductInput { value: string; quantity: number; note?: string }
export interface AssistantReferenceSelection {
  quotationProducts?: boolean;
  hideProductQuantity?: boolean;
  key: string;
  label: string;
  required: boolean;
  multiple: boolean;
  options: { label: string; value: string; aliases?: string[] }[];
}
export interface AssistantInputField {
  key: string;
  label: string;
  type: "text" | "email" | "phone" | "date" | "datetime" | "number" | "boolean";
  required: boolean;
  value?: AssistantValue;
  error?: string;
  min?: number;
  max?: number;
  integer?: boolean;
  pattern?: string;
}
export interface AssistantInputForm { id: string; fields: AssistantInputField[]; }
export interface AssistantFormSubmission {
  id: string;
  values: Record<string, AssistantValue>;
  referenceSelections?: Record<string, string[]>;
  skipReferenceKeys?: string[];
}
export interface AssistantWorkflowSelection { id: string; kind?: "module" | "action"; options: { value: string; label: string; aliases?: string[] }[]; }
export type AssistantTrainingLessonType = "youtube" | "document" | "other" | "text" | "video";
export interface AssistantTrainingLessonAnswer {
  title: string;
  type: AssistantTrainingLessonType;
  url?: string;
  content?: string;
  fileName?: string;
  uploadToken?: string;
}
export interface AssistantTrainingQuizAnswer {
  question: string;
  options: string[];
  correctOptionIndex: number;
}
export interface AssistantTrainingContentForm {
  lessons: AssistantTrainingLessonAnswer[];
  quizzes: AssistantTrainingQuizAnswer[];
}
export interface AssistantQuotationAcceptanceLine {
  lineIndex: number;
  name: string;
  sku?: string;
  description?: string;
  unit: string;
  contractQuantity: number;
  acceptedQuantity?: number;
  acceptedDetails?: string;
}
export interface AssistantQuotationAcceptanceForm {
  contractNumber: string;
  lines: AssistantQuotationAcceptanceLine[];
}
export interface AssistantQuotationAcceptanceLinesInput {
  lines: Array<{ lineIndex: number; acceptedQuantity: number; acceptedDetails?: string }>;
}
export interface EstimatePreviewLine {
  name: string;
  sku?: string;
  external?: boolean;
  unit: string;
  quantity: number;
  unitPrice?: number;
  currency?: string;
  note?: string;
}
export interface QuotationRevision {
  previewId: string;
  changes?: Record<string, AssistantValue | null>;
  lines?: AssistantQuotationAcceptanceLinesInput["lines"];
}
export interface EstimateRevision {
  previewId: string;
  rows: Array<{
    position?: number;
    lookup?: string;
    externalName?: string;
    unit?: string;
    quantity: number;
    unitPrice?: number;
    note?: string;
  }>;
}
export interface AssistantReply {
  legalStage?: import("./legal-stage").LegalStage;
  acceptsQuotationProducts?: boolean;
  reply: string;
  filePending?: boolean;
  files?: AssistantGeneratedFile[];
  sources?: AssistantSource[];
  illustrations?: AssistantIllustration[];
  status: "collecting" | "confirmation" | "completed" | "cancelled" | "unsupported" | "failed" | "processing" | "uncertain";
  action?: { quotationFields?: AssistantInputField[]; customerQuote?: boolean; estimateLines?: EstimatePreviewLine[]; requiresPassword?: boolean; id: string; title: string; values: { label: string; value: AssistantValue; defaulted?: boolean }[] };
  referenceSelections?: AssistantReferenceSelection[];
  inputForm?: AssistantInputForm;
  workflowSelection?: AssistantWorkflowSelection;
  trainingContentForm?: AssistantTrainingContentForm;
  quotationAcceptanceForm?: AssistantQuotationAcceptanceForm;
  link?: string;
}

export interface AssistantTableAttachment {
  fileName: string;
  headers: string[];
  rows: Array<Record<string, string>>;
}

export interface AssistantSettings { version: number; windowMode: "window" | "fullscreen"; chatModel: AssistantChatModelId; enterToSend: boolean; showSuggestions: boolean; instructions: string; responseRules: string; alwaysConfirm: boolean; speakReplies: boolean; speechVoice: AssistantSpeechVoice; wakeWordEnabled: boolean; memoryEnabled: boolean; autoMemoryEnabled: boolean; }
export const defaultAssistantSettings: AssistantSettings = { version: 0, windowMode: "window", chatModel: DEFAULT_ASSISTANT_CHAT_MODEL, enterToSend: true, showSuggestions: true, instructions: "", responseRules: "Trả lời bằng tiếng Việt tự nhiên, thân thiện và ngắn gọn; xưng mình–bạn. Giữ mạch hội thoại, tránh câu mẫu máy móc và không hiển thị JSON thô. Nếu thiếu thông tin, hỏi rõ từng ý cần bổ sung. Chỉ báo thao tác thành công khi hệ thống xác nhận đã hoàn tất; nếu không tìm thấy hoặc chưa hỗ trợ, giải thích nhẹ nhàng và gợi ý bước tiếp theo.", alwaysConfirm: false, speakReplies: false, speechVoice: ngocHuyenVoice.id, wakeWordEnabled: false, memoryEnabled: true, autoMemoryEnabled: true };

/** Human-readable source for existing personal workflows and seeded templates. */
export function workflowToText(workflow: AssistantWorkflow): string {
  return [
    workflow.enabled ? `Cho phép trợ lý dùng workflow: ${workflow.title}.` : `Tắt workflow: ${workflow.title}.`,
    "Kiểm tra thông tin theo thứ tự:",
    ...workflow.fields.map((field, index) => {
      const condition = field.requiredWhen;
      const conditionField = condition && workflow.fields.find(candidate => candidate.key === condition.field);
      const conditionText = condition ? condition.present
        ? ` Bắt buộc khi đã nhập ${conditionField?.label || condition.field}.`
        : ` Bắt buộc khi ${conditionField?.label || condition.field} là ${JSON.stringify(condition.equals)}.` : "";
      return `${index + 1}. ${field.label}: ${field.systemRequired || field.required ? "bắt buộc" : "không bắt buộc"}.${conditionText}${field.defaultValue !== undefined ? ` Nếu thiếu, dùng mặc định ${JSON.stringify(field.defaultValue)}.` : " Không tự điền khi thiếu."}`;
    }),
    "Nếu thiếu thông tin bắt buộc chưa có mặc định, hỏi người dùng bổ sung.",
    workflow.requireConfirmation ? "Khi đủ thông tin, yêu cầu xác nhận trước khi thực hiện." : "Khi đủ thông tin, thực hiện theo quyền của người dùng.",
    ...(workflow.instructions ? [`Hướng dẫn diễn giải: ${workflow.instructions}`] : []),
  ].join("\n");
}
