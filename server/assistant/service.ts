import { quotationPreviewFields } from "./quotation-preview";
import { interpretPreviewReply } from "./preview-reply";
import { regenerateAssistantAnswer } from "./regenerate-answer";
import { interpretRequest as interpretAssistantRequest } from "./semantic-interpreter";
import { combineAssistantPlanResults } from "./plan-results";
import { formatAssistantResultTable } from "../../src/shared/assistant-result-table";
import { ExecutionBudget, PlanStoppedError, PlanCancelledError } from "./execution-budget";
import { createHash, randomUUID } from "node:crypto";
import type { AuthenticatedRequest } from "../middleware/auth";
import type { AssistantDataShape, AssistantField, AssistantQuotationAcceptanceForm, AssistantQuotationAcceptanceLinesInput, AssistantReferenceSelection, AssistantReply, AssistantTableAttachment, AssistantTrainingContentForm, AssistantValue, AssistantWorkflow } from "../../src/shared/assistant-workflow";
import { TRAINING_CATEGORY_OPTIONS } from "../../src/shared/training-categories";
import { AI_PROVIDER_TEMPORARY_ERROR, isAiProviderBillingError } from "../../src/shared/ai-provider-error";
import { AssistantDocumentModel, AssistantSessionModel, AssistantTurnModel, ensureAssistantIndexes } from "./models";
import { actorScope, assertOperation, currentWorkflow, listWorkflows } from "./workflows";
import { AssistantError, collectValues, isAssistantFieldApplicable, isBlank } from "./policy";
import { callOperation, lookupRecords, projectRecords, resolveNamedReferenceSelectors, resolveReferences, suggestReferenceOptions, UncertainExecutionError } from "./executor";
import { canPersonalizeAssistant, personalizationMessage } from "./personalization";
import { getSettings } from "./settings";
import { directPartnerRecordActionId, directStudentRecordActionId, directWorkerRecordActionId, isEmployeeDetailsIntent } from "./interpreter";
import { ASSISTANT_OPERATIONS, operationById, type AssistantOperation } from "./catalog";
import { formatFriendlyAssistantResult, localizedAssistantFieldLabel } from "./result-format";
import { missingReportConstraint } from "./report-constraints";
import { hasAssistantOptionalInformationPrompt, presentAssistantReply } from "./reply-presentation";
import { applyAssistantResponseRules } from "./reply-rules";
import { assistantCourseChoiceGuidance } from "./request-guidance";
import { businessDiscoveryReply } from "./business-discovery";
import { DEFAULT_ASSISTANT_CHAT_MODEL } from "../../src/shared/assistant-chat-models";
import { appendAssistantFallback, type FallbackReason } from "./fallback-guidance";
import { AssistantInterpretationError } from "./interpretation-error";
import { assistantMemoryContext, containsSensitiveMemoryContent, forgetAssistantMemoryByContent, parseExplicitMemoryCommand, parseExplicitMemoryForgetCommand, saveAssistantMemory } from "./memory";
import { SESSION_MEMORY_LIMIT, summarizeAssistantSession } from "./session-memory";
import { assistantTablePreview, mapAssistantTableAttachment } from "./table-import";
import { exportBusinessList, isBusinessExcelRequest, saveBusinessWorkbook } from "./business-export";
import { answerAssistantChatMessage, answerAssistantChatTurn, answerAssistantResearchQuestion, normalizeAssistantReply } from "./general-answer";
import { decorateHealthcareResult, healthcareAttachment } from "./healthcare-executor";
import { formatHealthcareResult, healthcareValue } from "./healthcare-result";
import { readPendingQuotationFile } from "./quotation-executor";
import { formatQuotationResult, pendingQuotationFileNote, quotationResultLink, quotationValue } from "./quotation-result";
import { reviseClonePreview } from "./quotation-clone-revision";
import { cloneModifiers, mergeCloneChanges, customerQuoteBrief, perCustomerCopies, quotationIntent, quotationSteps } from "./quotation-intent";
import { quotationBudget, readVietnameseAmount } from "../../src/shared/vietnamese-amount";
import { quotationWorkflowInstructions } from "./quotation-catalog";
import { outsideQuotationModule } from "./module-scope";
import { quotationDocumentContext, quotationScopeNotice } from "./quotation-scope";
import { formatAssistantTemporalValue } from "../../src/shared/assistant-date";
import { completeAssistantOperation, hasAssistantUpdatePayload as hasUpdatePayload, type AssistantCompletion } from "./completion";
import { collectAnalysisPages, renderListAnalysis, validateListAnalysis } from "./list-analysis";
import { hydratePartialUpdate } from "./partial-update";
import { AssistantApiRejection } from "./api-rejection";
import { projectInstructionsForConversation } from "./projects";
import { readAssistantConversationFile, readAssistantConversationImages, type AssistantConversationFileContext } from "./conversation-file";
import { extractAssistantAttachmentValues } from "./attachment-values";
import { pendingActionIdForImageContinuation } from "./attachment-continuation";
import { billAiCall, getAiUsageContext } from "../modules/marketing-suite/shared/service/ai-subscription.service";
import { legalAnswerReply, legalQuestionValues } from "./legal-reference";
import { compositeQueryRequestText, projectCompositeSourceData, publicCompositeResultFields } from "./composite-query";
import { collectRelationRows, relationSourceFor, renderReadRelation, validateReadRelations } from "./read-relations";
import { buildAssistantAnalysisBusinessContext, isAssistantReadOnlyResult, requiresAssistantAnalysis, synthesizeAssistantAnalysis, type CompositeReportConversationTurn } from "./composite-report";
import { derivePreviousMonthIssueRows, deriveRetailBusinessOverviewRows } from "./retail-business-overview";
import { assistantGoalInterpretationInstructions, assistantGoalModelContext, assistantGoalOrchestrationEnabled, isAssistantGoalContinuation, observeAssistantGoal, restoreAssistantGoalContext, startAssistantGoalContext } from "./goal-context";
export { missingOptionalCreateFields } from "./completion";
const ASSISTANT_TURN_RECOVERY_WINDOW_MS = 8 * 60_000;
export interface TurnInput { regenerate?: import("../../src/shared/assistant-regeneration").AssistantRegenerationTarget; conversationId: string; requestId: string; previewId?: string; projectId?: string; moduleContext?: "quotation"; assistantScope?: "quotation"; mode?: "work" | "qa"; chatModel?: import("../../src/shared/assistant-chat-models").AssistantChatModelId; research?: boolean; deepResearch?: boolean; legalMode?: boolean; text?: string; attachment?: AssistantTableAttachment; conversationUpload?: { buffer: Buffer; fileName: string }; conversationUploads?: Array<{ buffer: Buffer; fileName: string }>; attachmentRefs?: Array<{ id: string; fileName: string }>; quotationProducts?: import("../../src/shared/assistant-workflow").QuotationProductInput[]; referenceSelections?: Record<string, string[]>; skipReferenceKeys?: string[]; workflowSelection?: { id: string; value: string }; trainingContent?: AssistantTrainingContentForm; quotationRevision?: import("../../src/shared/assistant-workflow").QuotationRevision; estimateRevision?: import("../../src/shared/assistant-workflow").EstimateRevision; acceptanceLines?: AssistantQuotationAcceptanceLinesInput; decision?: { id: string; confirmed: boolean; password?: string }; }
export interface PendingAction { id: string; actionId: string; provided: Record<string, unknown>; intent: string; resolved?: Record<string, AssistantValue>; readV2?: import("./read-v2-contract").PendingReadV2; productReadProof?: import("./product-read-prototype").ProductReadProofV1; selectedProductVariant?: { productId: string; variantId: string }; explicitReferenceKeys?: string[]; workflowVersion: number; preview: NonNullable<AssistantReply["action"]>; attachmentSummary?: { fieldKey: string; fileName: string; rowCount: number }; confirmationDetails?: Record<string, Array<{ label: string; value: string }>>; awaitingReferenceKeys?: string[]; awaitingReferenceLabels?: Record<string, string>; awaitingPathReferenceKeys?: string[]; skippedReferenceKeys?: string[]; referenceSelections?: AssistantReferenceSelection[]; defaultedKeys?: string[]; goalConfirmation?: boolean; }
const legacyWorkerAssistantActionIds: Record<string, string> = {
  "api.get.b070dbb8162243a4": "worker.labor.contract.list",
  "api.get.b4d5322ba79783f1": "worker.labor.contract.detail",
  "api.get.bc9ba16fba0ca4e9": "worker.labor.contract.history",
  "api.post.fbe4eca349fe93fc": "worker.labor.contract.create",
  "api.patch.bebea1c307e88fa1": "worker.labor.contract.update",
  "api.post.f3bb997532b2f035": "worker.labor.contract.renew",
  "api.delete.dd78410c3575d814": "worker.labor.contract.delete",
  "api.delete.cd33f1ce09975a67": "worker.delete",
  "api.get.d4f5a3e88ed24bfe": "worker.project.detail",
  "api.delete.69ae03528f746353": "worker.project.delete",
  "api.post.facbd0e9d2d59f60": "worker.attendance.mark",
  "api.get.6b7e623a8e53193a": "worker.attendance.list",
  "api.patch.8420504a6713279e": "worker.attendance.update",
  "api.get.f741231162e2386f": "worker.dashboard",
  "api.get.2e254d29d24ae6e2": "worker.notification.list",
  "api.post.b796152f071570ec": "worker.notification.create",
};
function restorePendingActionId(pending: PendingAction | null): PendingAction | null {
  if (!pending || operationById(pending.actionId)) return pending;
  const legacyActionId = legacyWorkerAssistantActionIds[pending.actionId];
  if (legacyActionId && operationById(legacyActionId)) return { ...pending, actionId: legacyActionId };
  const previousTitle = String(pending.preview?.title || "").trim();
  if (!previousTitle) return pending;
  const matches = ASSISTANT_OPERATIONS.filter(operation => operation.title.trim() === previousTitle);
  return matches.length === 1 ? { ...pending, actionId: matches[0].id } : pending;
}
const internalAssistantIdPattern = /\b(?:[a-f\d]{24}|[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12})\b/gi;
function hideInternalAssistantIds(value: string): string;
function hideInternalAssistantIds(value: AssistantValue): AssistantValue;
function hideInternalAssistantIds(value: AssistantValue): AssistantValue {
  return typeof value === "string" ? value.replace(internalAssistantIdPattern, "Bản ghi đã chọn") : value;
}
function safeAssistantPreviewFieldValue(field: AssistantField, rawValue: AssistantValue, displayValue: AssistantValue): AssistantValue {
  if (field.reference && (typeof displayValue === "number" || (typeof displayValue === "string" && /^\d{6,32}$/.test(displayValue.trim())))) {
    return "Bản ghi đã chọn";
  }
  if (field.reference && typeof rawValue === "string" && /^\d{6,32}$/.test(rawValue.trim()) && displayValue === rawValue) {
    return "Bản ghi đã chọn";
  }
  const visibleValue = hideInternalAssistantIds(displayValue);
  const calendarField = ["date", "datetime"].includes(field.type)
    || (field.key === "date" && Boolean(field.pattern?.includes("d{4}")));
  return (typeof visibleValue === "string" && calendarField
    ? formatAssistantTemporalValue(visibleValue) : undefined) ?? visibleValue;
}
async function workerProjectDisplayNames(req: AuthenticatedRequest, workerId?: unknown, projectId?: unknown) {
  const idOf = (value: unknown) => value && typeof value === "object"
    ? String((value as Record<string, unknown>)._id || (value as Record<string, unknown>).id || "")
    : String(value || "");
  const workerKey = idOf(workerId);
  const projectKey = idOf(projectId);
  const [workers, projects] = await Promise.all([
    workerKey ? lookupRecords(req, "worker.list") : Promise.resolve([]),
    projectKey ? lookupRecords(req, "worker.project.list") : Promise.resolve([]),
  ]);
  return {
    ...(workerKey ? { workerName: workers.find(item => String(item.id || "") === workerKey)?.fullName as string | undefined } : {}),
    ...(projectKey ? { projectName: projects.find(item => String(item.id || "") === projectKey)?.name as string | undefined } : {}),
  };
}
async function addWorkerNamesToContractResult(req: AuthenticatedRequest, value: unknown) {
  const decorate = async (record: unknown) => {
    if (!record || typeof record !== "object" || Array.isArray(record)) return record;
    const source = record as Record<string, unknown>;
    const { workerName } = await workerProjectDisplayNames(req, source.workerId);
    return workerName ? { ...source, workerName } : source;
  };
  return Array.isArray(value) ? Promise.all(value.map(decorate)) : decorate(value);
}
function sanitizeActionPreview(preview: NonNullable<AssistantReply["action"]>, operation?: AssistantOperation) {
  return { ...preview, values: preview.values.filter(item => !item.defaulted).map(item => {
    const field = operation?.fields.find(candidate => candidate.label === item.label);
    const displayValue = field && operation ? assistantPreviewValue(operation, field.key, item.value) : item.value;
    return { ...item, value: field && operation ? safeAssistantPreviewFieldValue(field, item.value, displayValue) : hideInternalAssistantIds(item.value) };
  }) };
}
function sanitizeReplyPreview(reply: AssistantReply | null | undefined, operation?: AssistantOperation, mode: TurnInput["mode"] = "work"): AssistantReply | null {
  if (!reply) return null;
  const sanitized = { ...reply, ...(reply.action ? { action: sanitizeActionPreview(reply.action, operation) } : {}) };
  return mode === "qa" ? sanitized : presentAssistantReply(sanitized);
}
async function previewStudentDeletion(req: AuthenticatedRequest, values: Record<string, AssistantValue>) {
  const previewOperation = operationById("student.bulk.delete.preview");
  if (!previewOperation) throw new AssistantError("Chưa bật bước xem trước ảnh hưởng khi xóa học viên. Chưa có hồ sơ nào bị xóa.");
  let ids: unknown = values.ids;
  try { if (typeof ids === "string") ids = JSON.parse(ids); } catch { ids = null; }
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > 20) throw new AssistantError("Chọn từ 1 đến 20 học viên trước khi xem ảnh hưởng xóa.");
  await assertOperation(req, previewOperation.id);
  let result: any;
  try { result = await callOperation(req, previewOperation, values); }
  catch { throw new AssistantError("Chưa đọc được ảnh hưởng khi xóa học viên. Chưa có hồ sơ nào bị xóa. Hãy thử lại để xem trước."); }
  const data = result?.data && typeof result.data === "object" ? result.data : result;
  const deletableCount = Number(data?.deletableCount);
  const blockedCount = Number(data?.blockedCount);
  const impactSummary = typeof data?.impactSummary === "string" ? data.impactSummary.trim().slice(0, 1800) : "";
  if (!Number.isSafeInteger(deletableCount) || !Number.isSafeInteger(blockedCount)
    || deletableCount !== ids.length || blockedCount !== 0 || !impactSummary) {
    throw new AssistantError(`Chưa xóa học viên vì kết quả xem trước không khớp hoặc có hồ sơ bị chặn. ${impactSummary}`.trim());
  }
  return [{ label: "Ảnh hưởng khi xóa", value: `${deletableCount} hồ sơ đủ điều kiện. ${impactSummary}` }];
}
const isAssistantRecord = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === "object" && !Array.isArray(value));
function parseStructuredAssistantValue(value: unknown) {
  if (typeof value !== "string") return value && typeof value === "object" ? value : undefined;
  try { return JSON.parse(value); } catch { return undefined; }
}
function requireExplicitReceiptItemSelections(op: AssistantOperation, values: Record<string, unknown>, selectedKeys: ReadonlySet<string>) {
  if (op.id !== "inventory.receipt.create" || typeof values.items !== "string") return;
  const items = parseStructuredAssistantValue(values.items);
  if (!Array.isArray(items)) return;
  items.forEach((item, index) => {
    if (!isAssistantRecord(item)) return;
    for (const key of ["productId", "variantId"]) {
      if (!selectedKeys.has(`items[${index + 1}].${key}`)) delete item[key];
    }
  });
  values.items = JSON.stringify(items);
}
function mergeStructuredAssistantValue(previous: unknown, incoming: unknown, shape: AssistantDataShape | undefined): unknown {
  if (isBlank(incoming) && !isBlank(previous)) return previous;
  if (shape?.type === "object" && isAssistantRecord(previous) && isAssistantRecord(incoming)) {
    const merged = { ...previous };
    for (const [key, value] of Object.entries(incoming)) {
      merged[key] = Object.prototype.hasOwnProperty.call(previous, key)
        ? mergeStructuredAssistantValue(previous[key], value, shape.keys?.[key])
        : value;
    }
    return merged;
  }
  if (shape?.type === "array" && Array.isArray(previous) && Array.isArray(incoming)) {
    if (!incoming.length && previous.length) return previous;
    return incoming.map((value, index) => index < previous.length
      ? mergeStructuredAssistantValue(previous[index], value, shape.items)
      : value);
  }
  return incoming;
}
function normalizeStructuredAssistantValues(op: AssistantOperation, values: Record<string, unknown>, previous: Record<string, unknown> = {}) {
  const normalized = { ...values };
  for (const field of op.fields) {
    if (field.type !== "json" || normalized[field.key] === undefined) continue;
    const incoming = parseStructuredAssistantValue(normalized[field.key]);
    const prior = parseStructuredAssistantValue(previous[field.key]);
    if (incoming === undefined) {
      // A plain-language reply can be mistakenly assigned to a JSON field by
      // the interpreter. Preserve the valid partial object already collected
      // (for example, the selected SKU unit) instead of replacing it with that
      // raw sentence and losing the user's choice.
      if (prior !== undefined) normalized[field.key] = JSON.stringify(prior);
      continue;
    }
    // A clone references original products by selector, never by the index of the edit array.
    if (op.module === "quotation" && op.id.endsWith(".clone") && Array.isArray(incoming)) {
      normalized[field.key] = JSON.stringify(incoming);
      continue;
    }
    normalized[field.key] = JSON.stringify(prior === undefined
      ? incoming
      : mergeStructuredAssistantValue(prior, incoming, field.structure));
  }
  return normalized;
}
const acceptanceFieldAliases: Record<string, string> = {
  acceptanceDate: "acceptedDate",
  acceptanceLocation: "location",
  acceptanceResult: "result",
  handedOverDocuments: "handoverDetails",
  finalSettlementValue: "settlementAmount",
};
function parseVietnameseClock(hourText: string, minuteText = "0", period = "") {
  let hour = Number(hourText);
  const minute = Number(minuteText);
  if (!Number.isInteger(hour) || hour < 0 || hour > 23 || !Number.isInteger(minute) || minute < 0 || minute > 59) return "";
  if ((period === "chieu" || period === "toi") && hour < 12) hour += 12;
  if (period === "sang" && hour === 12) hour = 0;
  if (period === "trua" && hour > 0 && hour < 11) hour += 12;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}
function parseVietnameseTimeRange(text: string) {
  const normalized = normalizeAssistantText(text);
  const match = normalized.match(/(?:\btu\s+)?(\d{1,2})\s*(?:h|:)\s*(?:(\d{1,2})\s*(?:p|phut)?)?\s*(sang|trua|chieu|toi)?\s*(?:den|toi)\s*(\d{1,2})\s*(?:h|:)\s*(?:(\d{1,2})\s*(?:p|phut)?)?\s*(sang|trua|chieu|toi)?\b/);
  if (!match) return undefined;
  const startTime = parseVietnameseClock(match[1], match[2], match[3]);
  const endTime = parseVietnameseClock(match[4], match[5], match[6]);
  return startTime && endTime ? { startTime, endTime } : undefined;
}
function normalizeAcceptanceValues(op: AssistantOperation, values: Record<string, unknown>, responseText: string) {
  if (!op.id.startsWith("quotation.acceptance.")) return values;
  const normalized = { ...values };
  const fieldKeys = new Set(op.fields.map(field => field.key));
  for (const [alias, key] of Object.entries(acceptanceFieldAliases)) {
    if (!fieldKeys.has(key)) continue;
    if ((normalized[key] === undefined || isBlank(normalized[key])) && normalized[alias] !== undefined && !isBlank(normalized[alias])) {
      normalized[key] = normalized[alias];
    }
    delete normalized[alias];
  }

  const response = normalizeAssistantText(responseText);
  for (const key of ["handoverDetails", "qualityAssessment"]) {
    if (typeof normalized[key] === "string" && /^(?:k|ko|khong|chua) co$/.test(normalizeAssistantText(normalized[key]))) normalized[key] = "Không có";
  }
  if (/\b(?:gia tri quyet toan|quyet toan)\s*[:=]?\s*(?:k|ko|khong|chua)\s+(?:co|can|phat sinh)\b/.test(response)) delete normalized.settlementAmount;
  if (/\b(?:so tien da thanh toan|da thanh toan|thanh toan)\s*[:=]?\s*(?:k|ko|khong|chua)\s+(?:co|can|phat sinh)\b/.test(response)) delete normalized.amountPaid;
  const responseWithoutEndingPunctuation = response.replace(/[.!?,;:]+$/, "").trim();
  if (/\b(?:gia tri quyet toan|quyet toan)\s*$/.test(responseWithoutEndingPunctuation)) delete normalized.settlementAmount;
  if (/\b(?:so tien da thanh toan|da thanh toan)\s*$/.test(responseWithoutEndingPunctuation)) delete normalized.amountPaid;

  const timeRange = parseVietnameseTimeRange(responseText);
  if (timeRange && fieldKeys.has("startTime") && fieldKeys.has("endTime")) Object.assign(normalized, timeRange);
  for (const key of ["startTime", "endTime"]) {
    const value = normalized[key];
    if (typeof value !== "string") continue;
    const time = normalizeAssistantText(value).match(/^(\d{1,2})\s*(?:h|:)\s*(?:(\d{1,2})\s*(?:p|phut)?)?\s*(sang|trua|chieu|toi)?$/);
    if (time) {
      const parsed = parseVietnameseClock(time[1], time[2], time[3]);
      if (parsed) normalized[key] = parsed;
    }
  }
  return normalized;
}
const scopeOf = (req: AuthenticatedRequest) => ({ ...actorScope(req), branchId: req.user?.branchId || "" });
const conversationReadScope = (req: AuthenticatedRequest) => {
  const scope = scopeOf(req);
  if (req.user?.role !== "admin") return scope;
  return { ...scope, branchId: { $in: [...new Set(["", scope.branchId])] } };
};
const sessionMemoryVersionFilter = (version: number) => version === 0
  ? { $or: [{ sessionMemoryVersion: 0 }, { sessionMemoryVersion: { $exists: false } }] }
  : { sessionMemoryVersion: version };
const friendlyResult = (op: AssistantOperation, value: unknown) => hideInternalAssistantIds(op.module === "quotation" ? formatQuotationResult(op, value) : op.module === "healthcare" ? formatHealthcareResult(op, value) : formatFriendlyAssistantResult(op, value));
function friendlyFailure(error: unknown, mode: TurnInput["mode"] = "work") {
  const errorCode = (error as { code?: unknown } | null)?.code;
  if (mode === "qa" && errorCode === "AI_SUBSCRIPTION_LIMIT" && error instanceof Error) return error.message;
  if (mode === "qa" && error instanceof Error && (error.message === AI_PROVIDER_TEMPORARY_ERROR || isAiProviderBillingError(error.message))) return AI_PROVIDER_TEMPORARY_ERROR;
  if (mode === "qa" && !(error instanceof AssistantError)) return "Mình chưa trả lời được tin nhắn này. Bạn thử gửi lại sau nhé.";
  if (error instanceof AssistantApiRejection && [400, 409, 422].includes(error.status)) {
    return `Dữ liệu chưa được chấp nhận: ${error.message}\nBạn sửa thông tin được nêu rồi gửi lại nhé.`;
  }
  if (!(error instanceof AssistantError)) return "Mình gặp trục trặc khi xử lý yêu cầu. Hiện chưa xác nhận thao tác nào thành công. Bạn thử lại sau giúp mình nhé.";
  const message = error.message || "";
  if (message === AI_PROVIDER_TEMPORARY_ERROR || isAiProviderBillingError(message)) return AI_PROVIDER_TEMPORARY_ERROR;
  if (/dữ liệu yêu cầu không hợp lệ/i.test(message)) {
    return `Dữ liệu chưa được chấp nhận: ${message}\nBạn sửa thông tin được nêu rồi gửi lại nhé.`;
  }
  if (/(?:không có quyền|chưa được cấp quyền|phân hệ chưa được bật)/i.test(message)) {
    return "Tài khoản hiện chưa có quyền cho thao tác này hoặc phân hệ chưa được bật. Bạn nhờ quản trị viên kiểm tra giúp mình nhé.";
  }
  if (/(?:không tìm thấy|chưa tìm thấy)/i.test(message)) {
    return `Mình chưa tìm được thông tin phù hợp. ${message}`;
  }
  return `Mình chưa làm được việc này: ${message}`;
}
export function inventoryReceiptFollowUpQuestion(
  op: AssistantOperation,
  missingLabels: string[],
  referenceSelections: AssistantReferenceSelection[],
  textPrompts: string[],
) {
  if (op.id !== "inventory.receipt.create") return "";
  const productPending = referenceSelections.some(selection => /^items\[\d+\]\.productId$/.test(selection.key))
    || textPrompts.some(prompt => prompt.includes("Tên hoặc mã sản phẩm"));
  const variantPending = referenceSelections.some(selection => /^items\[\d+\]\.variantId$/.test(selection.key))
    || textPrompts.some(prompt => prompt.includes("SKU cần nhập"));
  if (productPending && variantPending) return "Bạn chọn giúp mình sản phẩm và SKU cần nhập trong danh sách bên dưới nhé.";
  if (productPending) return "Bạn chọn giúp mình sản phẩm cần nhập trong danh sách bên dưới nhé.";
  if (variantPending) return "Bạn chọn giúp mình SKU cần nhập trong danh sách bên dưới nhé.";

  const itemFields = missingLabels.flatMap(label => {
    const match = label.match(/^items · Mục (\d+) · (quantity|unitCost)$/u);
    return match ? [{ row: match[1], field: match[2] }] : [];
  });
  const needsQuantity = itemFields.some(item => item.field === "quantity");
  const needsUnitCost = itemFields.some(item => item.field === "unitCost");
  if (!needsQuantity && !needsUnitCost) return "";

  const multipleItems = new Set(itemFields.map(item => item.row)).size > 1;
  if (needsQuantity && needsUnitCost) {
    return multipleItems
      ? "Bạn gửi giúp mình số lượng và giá nhập của từng SKU nhé. Ví dụ: SKU màu trắng: số lượng 10, giá nhập 25.000đ."
      : "Bạn muốn nhập số lượng bao nhiêu và giá nhập của SKU này là bao nhiêu? Ví dụ: số lượng 10, giá nhập 25.000đ.";
  }
  if (needsQuantity) return "Bạn muốn nhập số lượng bao nhiêu cho SKU này?";
  return "Bạn cho mình biết giá nhập của SKU này nhé. Ví dụ: 25.000đ.";
}
const processingReply = (): AssistantReply => ({ status: "processing", reply: "Mình đang xử lý yêu cầu trước. Bạn chờ mình một chút nhé. Chưa cần gửi lại yêu cầu." });
const uncertainReply = (): AssistantReply => ({ status: "uncertain", reply: "Mình chưa xác nhận được yêu cầu trước đã hoàn tất hay chưa. Bạn kiểm tra dữ liệu trong phân hệ giúp mình trước khi thử lại nhé. Mình không tự chạy lại để tránh tạo trùng." });
function updateDetailsQuestion(op: AssistantOperation, intent: string, values: Record<string, unknown>) {
  if (op.id === "employee.update" && /\b(?:so dien thoai|dien thoai|sdt)\b/.test(normalizeAssistantText(intent))) {
    return "Bạn gửi giúp mình số điện thoại mới của nhân sự này nhé.";
  }
  if (op.id === "healthcare.patient.update" && normalizeAssistantText(intent).includes("bo sung thong tin benh nhan vua tao")) {
    return "Bạn gửi thông tin muốn bổ sung cho bệnh nhân vừa tạo nhé: số điện thoại, ngày sinh, địa chỉ hoặc ghi chú. Bạn có thể chỉ bổ sung những mục đang có thông tin.";
  }
  if (op.id === "student.batch.update" && isBatchTitleRenameRequest(intent)) {
    return "Bạn muốn sửa thông tin nào của lớp đã chọn? Tên và mã lớp không thể đổi sau khi tạo. Tiêu đề hiển thị lấy từ khóa học. Nếu muốn đổi khóa học gắn với riêng lớp này, hãy cho biết khóa học muốn chọn. Bạn cũng có thể sửa lịch học, giờ, ngày, giảng viên, địa điểm hoặc lộ trình.";
  }
  if (op.id === "student.batch.update") {
    return "Bạn muốn sửa thông tin nào của lớp đã chọn? Có thể cập nhật lịch học, giờ, ngày, giảng viên, địa điểm, khóa học hoặc lộ trình.";
  }
  if (op.id === "hr.workflow.update") {
    let processName = "quy trình đã chọn";
    let stepTitles: string[] = [];
    try {
      const existing = JSON.parse(String(values.__assistantExistingRecord || ""));
      if (typeof existing.name === "string" && existing.name.trim()) processName = existing.name.trim();
      if (Array.isArray(existing.steps)) stepTitles = existing.steps.slice(0, 30).map((step: any) => String(step?.title || "").trim()).filter(Boolean);
    } catch { /* keep the follow-up question useful without an optional summary */ }
    if (values.workflowAction === "Thêm giai đoạn con" && isBlank(values.workflowValue)) {
      const parentStep = typeof values.workflowTarget === "string" ? values.workflowTarget.trim() : "";
      return parentStep
        ? `Bạn muốn đặt tên bước con là gì? Mình sẽ thêm vào bước “${parentStep}” của quy trình “${processName}”.`
        : `Bạn muốn thêm bước con vào bước nào của quy trình “${processName}”, và tên bước con là gì?`;
    }
    const currentSteps = stepTitles.length
      ? ` Hiện có các bước: ${stepTitles.map((title, index) => `${index + 1}. ${title}`).join("; ")}. Nếu sửa danh sách bước, gửi giúp mình đầy đủ thứ tự các bước muốn giữ. Mình sẽ giữ thông tin của bước trùng tên.`
      : " Nếu sửa danh sách bước, gửi giúp mình đầy đủ thứ tự các bước muốn có nhé.";
    return `Bạn muốn mình cập nhật thông tin nào của quy trình “${processName}” — tên, nhóm, mô tả hay các bước?${currentSteps}`;
  }
  if (op.id === "company-knowledge.documents.scopes.update") return "Bạn muốn mình đổi kênh áp dụng, mục đích sử dụng, loại tài liệu hay áp dụng cho tất cả trang?";
  if (op.path === "/partners/:id" && /(?:thông tin (?:chuyển khoản|tài khoản)|chuyển khoản)/i.test(intent)) {
    const required = [
      ["bankName", "tên ngân hàng"],
      ["bankAccountNo", "số tài khoản"],
      ["bankAccountName", "tên chủ tài khoản"],
    ] as const;
    const missing = required.filter(([key]) => values[key] === undefined || values[key] === null || String(values[key]).trim() === "").map(([, label]) => label);
    if (missing.length) return `Mình còn thiếu ${missing.join(", ")} để cập nhật thông tin chuyển khoản cho đối tác. Bạn gửi giúp mình nhé.`;
  }
  if (op.path === "/partners/:id" && /(?:cấu hình hoa hồng|hoa hồng|hoa hong|commission)/i.test(intent)) {
    const required = [
      ["commissionType", "hình thức (phần trăm hoặc số tiền cố định)"],
      ["commissionValue", "mức hoa hồng (số % hoặc số tiền)"],
    ] as const;
    const missing = required.filter(([key]) => values[key] === undefined || values[key] === null || String(values[key]).trim() === "").map(([, label]) => label);
    if (missing.length) return `Để cập nhật hoa hồng cho đối tác, bạn cho mình biết ${missing.join(" và ")} nhé.`;
  }
  return "Bạn muốn mình cập nhật những thông tin nào?";
}
const normalizePartnerIntent = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[đĐ]/g, "d").toLowerCase();
const isBatchTitleRenameRequest = (value: string) => {
  const intent = normalizePartnerIntent(value);
  return /\b(?:sua|doi|cap nhat|dat lai)\b.{0,50}\b(?:ten|title|tieu de)\b.{0,30}\b(?:lop|lop hoc)\b/.test(intent)
    || /\b(?:sua|doi|cap nhat|dat lai)\b.{0,50}\b(?:lop|lop hoc)\b.{0,50}\b(?:ten|title|tieu de)\b/.test(intent);
};
const normalizeAssistantText = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[đĐ]/g, "d").toLowerCase().replace(/\s+/g, " ").trim();

const normalizeSelectionPhrase = (value: string) => normalizeAssistantText(value).replace(/[^a-z0-9]+/g, " ").trim();
const isQuestionLikeAssistantReply = (text: string) => {
  const normalized = normalizeSelectionPhrase(text);
  return !normalized || /[?？]/u.test(text)
    || /^(?:co the|lam sao|tai sao|vi sao|cai nao|phuong an nao|chon cai nao|cho (?:toi|minh|em) hoi)\b/u.test(normalized)
    || /\b(?:la gi|la sao|nghia la gi|nghia la sao|y ban la gi|the nao|nhu the nao|ra sao|khac gi|co nghia gi|giai thich|giai tich|noi ro|y nghia|chua hieu|khong hieu|phan biet|nen chon|tot hon|phu hop hon)\b/u.test(normalized);
};
function isAssistantReplyExplanationRequest(text: string) {
  const normalized = normalizeSelectionPhrase(text);
  const explanationCue = /\b(?:la gi|la sao|nghia la gi|nghia la sao|y ban la gi|tai sao|vi sao|giai thich|giai tich|noi ro|y nghia|chua hieu|khong hieu|chua ro|khong ro)\b/u.test(normalized);
  if (!explanationCue) return false;
  const refersToPreviousReply = /\b(?:cai nay|cai do|dieu nay|dieu do|y nay|y do|phan nay|phan do|cau nay|cau tren|cau tra loi|ket qua nay|thong tin nay|loi nay|thong bao nay|dong nay|chi tiet nay|lua chon nay|cac lua chon nay|phuong an nay|cac phuong an nay|ban vua noi|vua tra loi|o tren)\b/u.test(normalized);
  const shortFollowUp = /^(?:(?:toi|minh|em)[ ]+)?(?:la gi|la sao|nghia la gi|nghia la sao|y ban la gi|y ban la sao|tai sao|vi sao|giai thich|giai thich giup toi|giai thich giup minh|giai tich cai nay giup toi|noi ro|noi ro hon|chua hieu|toi chua hieu|minh chua hieu|khong hieu|toi khong hieu|minh khong hieu|chua ro|toi chua ro|khong ro)(?:[ ]+(?:giup toi|giup minh|nhe|nha))?$/u.test(normalized);
  return refersToPreviousReply || shortFollowUp;
}
function isPendingChoiceExplanationRequest(text: string, groups: AssistantReferenceSelection[]) {
  if (!groups.length) return false;
  const normalized = normalizeSelectionPhrase(text);
  const explanationCue = /\b(?:giai thich|giai tich|noi ro|la gi|la sao|nghia la gi|nghia la sao|tai sao|vi sao|y nghia|chua hieu|khong hieu|phan biet|khac nhau|nen chon|tot hon|phu hop hon)\b/u.test(normalized);
  if (!explanationCue) return false;
  const mentionsVisibleChoice = groups.some(group => [group.label, ...group.options.map(option => option.label)].some(rawLabel => {
    const label = normalizeSelectionPhrase(rawLabel);
    if (!label) return false;
    const normalizedText = ` ${normalized} `;
    if (normalizedText.includes(` ${label} `)) return true;
    const words = label.split(/\s+/u);
    return [4, 3, 2].some(size => words.some((_word, index) => {
      if (words.length - index < size) return false;
      const phrase = words.slice(index, index + size).join(" ");
      return normalizedText.includes(` ${phrase} `);
    }));
  }));
  const pointsToChoice = /\b(?:lua chon|phuong an|cach chon|cai nay|cai do|cac cach|ben duoi|ben tren|nhom nay|muc nay)\b/u.test(normalized)
    || mentionsVisibleChoice;
  const shortFollowUp = /^(?:la sao|nghia la gi|nghia la sao|y nghia|giai thich|giai thich giup toi|giai tich cai nay giup toi|toi chua hieu|chua hieu|noi ro|nen chon cai nao)$/u.test(normalized);
  return pointsToChoice || shortFollowUp;
}
function selectionOrdinalIndex(value: string, optionCount: number) {
  const normalized = normalizeSelectionPhrase(value)
    .replace(/^(?:(?:phuong an|lua chon|chon|cai|muc|so|thu|option|choice|number|choose|select|the)\s+)+/u, "")
    .replace(/\s+(?:option|choice|phuong an|lua chon)$/u, "")
    .replace(/\s+(?:nhe|nha)$/u, "");
  const words: Record<string, number> = { mot: 1, nhat: 1, dau: 1, "dau tien": 1, first: 1, one: 1, hai: 2, nhi: 2, second: 2, two: 2, ba: 3, third: 3, three: 3, bon: 4, tu: 4, fourth: 4, four: 4, nam: 5, fifth: 5, five: 5, sau: 6, bay: 7, tam: 8, chin: 9, muoi: 10 };
  const number = /^(?:cuoi|cuoi cung|last)$/u.test(normalized) ? optionCount
    : /^\d{1,2}$/u.test(normalized) ? Number(normalized) : words[normalized];
  return Number.isInteger(number) && number! >= 1 && number! <= optionCount ? number! - 1 : -1;
}
function explicitSelectionLabelIndex(text: string, label: string) {
  const source = normalizeAssistantText(text);
  const normalizedLabel = normalizeAssistantText(label);
  if (!normalizedLabel) return -1;
  let index = source.indexOf(normalizedLabel);
  while (index >= 0) {
    const before = source.slice(0, index).trimEnd();
    const after = source.slice(index + normalizedLabel.length);
    const hasFieldCue = !before || /(?:^|\s)(?:(?:toi|minh|em|anh|chi|ban)\s+)?(?:chon|lua chon|phuong an|truong|muc|dung|lay|su dung|chon giup minh|chon giup toi)$/u.test(before);
    const hasValueDelimiter = /^\s*(?::|=|[-–—])\s*/u.test(after) || /^\s+(?:la|bang)\s+/u.test(after);
    if (hasFieldCue && hasValueDelimiter) return index;
    index = source.indexOf(normalizedLabel, index + 1);
  }
  return -1;
}
export function resolvePendingReferenceSelectionAnswer(text: string, groups: AssistantReferenceSelection[]) {
  const normalizedText = normalizeSelectionPhrase(text);
  const delegatesOnlyTemplate = groups.length === 1 && groups[0].key === "templateId"
    && !/[?？]/u.test(text) && /^cai nao cung (?:duoc|ok)(?: nhe| nha)?$/u.test(normalizedText);
  if (!delegatesOnlyTemplate && isQuestionLikeAssistantReply(text)) return null;
  const skipCommand = /^(?:thoi\s+)?(?:bo qua|khong can|de trong|khong gan|khong lien ket|khong chon)(?:\s|$)/u.test(normalizedText);
  const skipTarget = skipCommand
    ? normalizedText.replace(/^(?:thoi\s+)?(?:bo qua|khong can|de trong|khong gan|khong lien ket|khong chon)\s*/u, "").trim()
    : "";
  const skipKeys = skipCommand ? groups.filter(group => !group.required && (!skipTarget
    || [group.label, group.key].some(value => {
      const candidate = normalizeSelectionPhrase(value);
      return candidate && (skipTarget.includes(candidate) || candidate.includes(skipTarget));
    }))).map(group => group.key) : [];

  const cleanSegment = (value: string) => {
    let normalized = normalizeSelectionPhrase(value);
    for (let index = 0; index < 4; index += 1) {
      const previous = normalized;
      normalized = normalized.replace(/^(?:(?:de|cho|hay|xin)\s+)?(?:toi|minh|em|anh|chi|ban)\s+/u, "");
      normalized = normalized.replace(/^(?:(?:muon|can|hay|xin|chon|lua chon|phuong an|lua chon so|lay|dung|option|choice|choose|select)\s+)+/u, "");
      if (normalized === previous) break;
    }
    normalized = normalized.replace(/\s+(?:nhe|nha|giup minh|giup toi|giup|voi)$/u, "");
    return normalized.trim();
  };
  // A visible field label can itself contain “và” (for example, “Danh sách
  // sản phẩm và SKU”). Protect conjunctions inside exact labels before
  // splitting a sentence into separate selections.
  const protectedConjunctions: string[] = [];
  let segmentedText = text;
  for (const group of groups) {
    if (!/\s+(?:v(?:a|\u00e0)|and)\s+/iu.test(group.label)) continue;
    const escapedLabel = group.label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const exactLabel = new RegExp(escapedLabel, "giu");
    segmentedText = segmentedText.replace(exactLabel, label => label.replace(/\s+(?:v(?:a|\u00e0)|and)\s+/giu, conjunction => {
      const index = protectedConjunctions.push(conjunction) - 1;
      return `\uE000${index}\uE001`;
    }));
  }
  const templateGroup = groups.find(group => group.key === "templateId");
  // A filename can contain periods, commas and even the conjunction "và".
  // Keep the whole reply when it names a visible template or ends in a file extension.
  const templatePhrase = cleanSegment(text).replace(/^(?:(?:mau(?: du toan| bao gia)?|file|tep) )+/u, "").replace(/ (?:di|nhe|nha)$/u, "");
  const templateNames = (option: AssistantReferenceSelection["options"][number]) =>
    [option.label, option.value, ...(option.aliases || [])].flatMap(name => [name, ...name.split(" · ")]).map(normalizeSelectionPhrase);
  const namesFile = /\.(?:xlsx?|docx?|pdf|xlsm)\s*(?:[.!]|nhé|nha|đi)?$/iu.test(text.trim());
  const wholeTemplate = templateGroup && templatePhrase && (groups.length === 1 || namesFile || /^(?:mau|file|tep)\b/u.test(cleanSegment(text))) && (
    templateGroup.options.some(option => templateNames(option).some(name => ` ${name} `.includes(` ${templatePhrase} `)))
    || namesFile
  );
  const segments = (wholeTemplate ? [text] : segmentedText.split(/[,;|.!?\n]+|\s+(?:v(?:a|\u00e0)|and)\s+/iu))
    .map(segment => segment.replace(/\uE000(\d+)\uE001/gu, (_marker, index: string) => protectedConjunctions[Number(index)] || " và ").trim())
    .filter(Boolean);
  const segmentVariants = segments.length ? segments : [text];
  const hasSelectionIntent = /\b(?:chon|lua chon|phuong an|option|tu chon)\b/u.test(normalizedText);
  const results: Array<{ group: AssistantReferenceSelection; values: string[]; ambiguous: boolean; evidence: number[]; explicitLabel: boolean }> = [];
  const completeChoiceSegments = new Set<number>();
  const templateSegments = new Map<number, string>();
  const anyTemplate = /^(?:ngau nhien|random|bat k[iy]|(?:mau |cai )?nao cung (?:duoc|ok)|tuy (?:y|ban|em))$/u;
  if (templateGroup) {
    segmentVariants.forEach((segment, index) => {
      const phrase = cleanSegment(segment).replace(/ (?:di|nhe|nha)$/u, "");
      const match = /^(?:con )?(?:mau(?: du toan| bao gia)?|tep|file) (?:thi )?(?:(?:chon|dung|lay) )?(.+)$/u.exec(phrase);
      if (wholeTemplate) templateSegments.set(index, templatePhrase);
      else if (match) templateSegments.set(index, match[1]);
      else if (groups.length === 1 && anyTemplate.test(phrase)) templateSegments.set(index, phrase);
    });
  }

  for (const group of groups) {
    const label = normalizeSelectionPhrase(group.label);
    const explicitLabelIndex = explicitSelectionLabelIndex(text, group.label);
    const explicitLabel = explicitLabelIndex >= 0;
    const labeledVariants = label ? segmentVariants.map((segment, index) => {
      const normalizedSegment = normalizeAssistantText(segment);
      const labelIndex = explicitLabelIndex >= 0 ? explicitSelectionLabelIndex(segment, group.label) : -1;
      if (labelIndex < 0) return null;
      const remainder = normalizedSegment.slice(labelIndex + normalizeAssistantText(group.label).length)
        .replace(/^\s*(?::|=|[-–—])\s*/u, "").replace(/^\s+(?:la|bang)\s+/u, "");
      return { index, value: cleanSegment(remainder) };
    }).filter((variant): variant is { index: number; value: string } => Boolean(variant?.value)) : [];
    const variants = explicitLabel && labeledVariants.length
      ? labeledVariants
      : segmentVariants.map((segment, index) => ({ index, value: cleanSegment(segment) })).filter(item => item.value);
    const score = (variant: string, candidate: string) => {
      if (!variant || !candidate) return 0;
      if (variant === candidate) return 5;
      const paddedVariant = ` ${variant} `;
      const paddedCandidate = ` ${candidate} `;
      if (paddedVariant.includes(paddedCandidate)) return 4;
      if (paddedCandidate.includes(paddedVariant)) return 2;
      // Words such as “nghiệm thu” also label dates, locations and results.
      if (group.key === "templateId") return 0;
      const candidateTokens = [...new Set(candidate.split(" ").filter(token => token.length > 1))];
      const variantTokens = new Set(variant.split(" "));
      const coveredTokens = candidateTokens.filter(token => variantTokens.has(token)).length;
      if (candidateTokens.length >= 2 && coveredTokens >= 2 && coveredTokens / candidateTokens.length >= 0.65) return 3;
      return 0;
    };
    const selected = new Set<string>();
    const evidence: number[] = [];
    let ambiguous = false;
    for (const variant of variants) {
      const templateQuery = templateSegments.get(variant.index);
      if (templateQuery) {
        if (group.key !== "templateId") continue;
        const delegated = anyTemplate.test(templateQuery);
        const named = group.options.map(option => ({
          option, names: templateNames(option),
        }));
        const exact = named.filter(({ names }) => names.includes(templateQuery) || names.includes(variant.value));
        const matches = exact.length ? exact : named.filter(({ names }) => names.some(name => ` ${name} `.includes(` ${templateQuery} `)));
        const ordinal = selectionOrdinalIndex(templateQuery, group.options.length);
        const choice = delegated ? group.options[/^(?:ngau nhien|random)$/.test(templateQuery) ? Math.floor(Math.random() * group.options.length) : 0] : matches.length === 1 ? matches[0].option
          : !matches.length && ordinal >= 0 ? group.options[ordinal] : undefined;
        if (choice) {
          selected.add(choice.value);
          evidence.push(variant.index);
          completeChoiceSegments.add(variant.index);
        } else {
          ambiguous = true;
        }
        continue;
      }
      const optionScores = group.options.map(option => {
        const candidates = [normalizeSelectionPhrase(option.label), normalizeSelectionPhrase(option.value)];
        const aliases = (option.aliases || []).map(normalizeSelectionPhrase).filter(Boolean);
        const scored = [
          ...candidates.map(candidate => ({ candidate, score: score(variant.value, candidate) })),
          ...aliases.map(candidate => ({ candidate, score: variant.value === candidate || ` ${variant.value} `.includes(` ${candidate} `) ? 4 : score(variant.value, candidate) })),
        ];
        const best = scored.reduce((current, candidate) => candidate.score > current.score ? candidate : current, { candidate: "", score: 0 });
        return { value: option.value, score: best.score, candidate: best.candidate };
      }).filter(option => option.score > 0);
      const ordinalIndex = selectionOrdinalIndex(variant.value, group.options.length);
      if (ordinalIndex >= 0) {
        const ordinalOption = group.options[ordinalIndex];
        const current = optionScores.find(option => option.value === ordinalOption.value);
        if (current) current.score = Math.max(current.score, 4);
        else optionScores.push({ value: ordinalOption.value, score: 4, candidate: normalizeSelectionPhrase(ordinalOption.label) });
        completeChoiceSegments.add(variant.index);
      }
      if (!optionScores.length) continue;
      const bestScore = Math.max(...optionScores.map(option => option.score));
      const bestOptions = [...new Map(optionScores.filter(option => option.score === bestScore).map(option => [option.value, option])).values()];
      if (bestOptions.length !== 1) {
        ambiguous = true;
        continue;
      }
      selected.add(bestOptions[0].value);
      evidence.push(variant.index);
      if (bestScore >= 4 || bestScore === 2) completeChoiceSegments.add(variant.index);
      if (bestScore === 3) {
        const candidateTokens = new Set(bestOptions[0].candidate.split(" ").filter(token => token.length > 1));
        const variantTokens = new Set(variant.value.split(" ").filter(token => token.length > 1));
        const extraTokens = [...variantTokens].filter(token => !candidateTokens.has(token));
        if (extraTokens.length <= 1) completeChoiceSegments.add(variant.index);
      }
    }
    if (!group.multiple && selected.size > 1) ambiguous = true;
    results.push({ group, values: ambiguous ? [] : [...selected], ambiguous, evidence, explicitLabel });
  }

  // The same short answer (for example a branch name) can appear in multiple
  // pending groups. Require the user to name the field before applying it twice.
  const evidenceOwners = new Map<number, typeof results>();
  for (const result of results) {
    if (!result.values.length) continue;
    for (const evidenceIndex of result.evidence) {
      const owners = evidenceOwners.get(evidenceIndex) || [];
      owners.push(result);
      evidenceOwners.set(evidenceIndex, owners);
    }
  }
  for (const owners of evidenceOwners.values()) {
    if (owners.length > 1) {
      const explicitlyLabeled = owners.filter(owner => owner.explicitLabel);
      if (explicitlyLabeled.length === 1) {
        for (const owner of owners.filter(candidate => candidate !== explicitlyLabeled[0])) {
          owner.values = [];
          owner.ambiguous = true;
        }
      } else {
        for (const owner of owners) {
          owner.values = [];
          owner.ambiguous = true;
        }
      }
    }
  }

  const selections = Object.fromEntries(results.filter(result => result.values.length)
    .map(result => [result.group.key, result.values]));
  const ambiguousKeys = results.filter(result => result.ambiguous).map(result => result.group.key);
  if (skipCommand && !skipKeys.length) ambiguousKeys.push(...groups.filter(group => group.required).map(group => group.key));
  if (!Object.keys(selections).length && !ambiguousKeys.length && !skipKeys.length && !hasSelectionIntent) return null;
  return {
    selections,
    ambiguousKeys,
    skipKeys,
    choiceOnly: skipKeys.length > 0 || segmentVariants.every((_segment, index) => completeChoiceSegments.has(index)),
  };
}

function assistantWorkflowActionAliases(actionId: string) {
  const type = actionId.split(".").at(-1)?.toLowerCase();
  if (["detail", "show", "read", "get"].includes(type || "")) return ["xem", "tra cuu", "chi tiet", "xem ho so", "tra cuu ho so", "xem chi tiet"];
  if (["update", "edit", "patch"].includes(type || "")) return ["sua", "chinh sua", "cap nhat", "dieu chinh", "sua ho so", "chinh sua ho so", "cap nhat ho so"];
  if (["create", "add", "post"].includes(type || "")) return ["tao", "them", "lap", "tao moi", "them moi", "tao ho so", "them ho so"];
  if (["delete", "remove", "destroy"].includes(type || "")) return ["xoa", "huy", "xoa ho so", "huy ho so"];
  if (["list", "search", "find"].includes(type || "")) return ["danh sach", "liet ke", "xem danh sach", "tra cuu danh sach"];
  if (["report", "count", "summary", "overview"].includes(type || "")) return ["bao cao", "thong ke", "tong hop", "so lieu"];
  return [];
}

function workflowSelectionReferenceGroup(selection: NonNullable<AssistantReply["workflowSelection"]>): AssistantReferenceSelection {
  return {
    key: "workflowAction",
    label: "Thao tác",
    required: true,
    multiple: false,
    options: selection.options.map(option => ({ ...option, aliases: option.aliases || assistantWorkflowActionAliases(option.value) })),
  };
}

function assistantWorkflowActionSelection(workflows: AssistantWorkflow[], suggestedActionIds: string[] | undefined) {
  const ids = [...new Set((suggestedActionIds || []).filter((id): id is string => typeof id === "string"))];
  const options = ids.flatMap(id => {
    const workflow = workflows.find(candidate => candidate.enabled && candidate.actionId === id);
    return workflow ? [{ value: workflow.actionId, label: workflow.title, aliases: assistantWorkflowActionAliases(workflow.actionId) }] : [];
  });
  return options.length > 1 ? { id: randomUUID(), kind: "action" as const, options } : undefined;
}

export function extractPendingScalarAnswer(workflow: AssistantWorkflow, provided: Record<string, AssistantValue>, text: string) {
  const normalized = normalizeAssistantText(text);
  if (!normalized || /[?？]/.test(text)
    || /^\s*(?:hay\s+)?(?:xem|tra cuu|thong ke|bao cao|doi chieu|liet ke|tao(?: giup toi)? phieu|lap(?: giup toi)? phieu|huy phieu|chuyen phieu)\b/.test(normalized)) return undefined;
  const missing = collectValues(workflow, provided).missing;
  const missingFields = workflow.fields.filter(candidate => candidate.type === "text" && !candidate.reference && missing.includes(candidate.label));
  const prefixFor = (field: AssistantField) => {
    const escapedLabel = field.label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (workflow.actionId === "quotation.customer-quote.create" && field.key === "customerName") {
      return /^\s*(?:tên\s+khách(?:\s+hàng)?|khách(?:\s+hàng)?\s+tên)\s*(?:(?:là|la)\s+|[:：-]\s*)?/iu;
    }
    return new RegExp(`^\\s*(?:${escapedLabel})\\s*(?:(?:là|la)\\s+|[:：-]\\s*)?`, "iu");
  };
  const explicitlyLabeled = missingFields.map(field => ({ field, prefix: prefixFor(field) })).find(candidate => candidate.prefix.test(text));
  if (workflow.actionId === "quotation.customer-quote.create" && explicitlyLabeled?.field.key === "customerName"
    && /\b(?:yeu cau|noi dung|email|so dien thoai|dien thoai)\b/.test(normalized)) return undefined;
  const field = explicitlyLabeled?.field || (missing.length === 1 ? missingFields[0] : undefined);
  if (!field) return undefined;
  const labelPrefix = explicitlyLabeled?.prefix || prefixFor(field);
  const identifierMatch = ["inventory.transfer.create", "inventory.stock-log.internal.issue.create"].includes(workflow.actionId)
    ? text.match(/\b(?:imei|serial)\b.{0,80}?\b(?:là|la)\s*[:\-]?\s*([a-z0-9][a-z0-9-]{5,})/iu)
    : null;
  const answerText = identifierMatch ? text.replace(identifierMatch[0], "") : text;
  const value = answerText.replace(labelPrefix, "").replace(/[.!?;]+$/u, "").trim();
  if (!value) return undefined;
  const result: Record<string, AssistantValue> = { [field.key]: value };
  if (identifierMatch && typeof provided.items === "string") {
    try {
      const items = JSON.parse(provided.items);
      if (Array.isArray(items) && items.length && items.every(item => item && typeof item === "object" && !Array.isArray(item))) {
        items[0].unitIdentifiers = [identifierMatch[1]];
        result.items = JSON.stringify(items);
      }
    } catch { /* leave malformed structured values for the workflow validator */ }
  }
  return result;
}
function isLabeledPendingFieldAnswer(workflow: AssistantWorkflow, provided: Record<string, AssistantValue>, text: string): boolean {
  const missing = new Set(collectValues(workflow, provided).missing);
  const normalized = ` ${normalizeAssistantText(text).replace(/[^a-z0-9]+/g, " ")} `;
  const matched = workflow.fields.filter(field => {
    if (!missing.has(field.label) || !["text", "date"].includes(field.type)) return false;
    const label = normalizeAssistantText(field.label).replace(/[^a-z0-9]+/g, " ").trim();
    return label.length > 0 && normalized.includes(` ${label} `);
  });
  return matched.length >= 2;
}
const pendingAnswerFieldAliases: Record<string, string[]> = {
  customerName: ["Tên khách"],
  customerAddress: ["Địa chỉ", "Đại chỉ", "Địa chỉ khách", "Đại chỉ khách"],
  customerRepresentative: ["Đại diện"],
  projectName: ["Tên con trình"],
  deliveryTerms: ["Tiền độ bàn giao"],
};
const usesProductSelection = (id: string) => id === "quotation.customer-quote.create" || id === "quotation.estimate.direct";
const quotationDocumentCreates = new Set(["quotation.estimate.direct", "quotation.request.create", "quotation.estimate.create", "quotation.estimate.from-customer", "quotation.contract.create", "quotation.acceptance.create"]);
const acceptanceReceivedRow = /(?:^|[,;\n]\s*|\s+(?:và|va)\s+)((?:(?!\s+(?:và|va)\s+)[^,;\n]){1,160}?)\s+(?:(?:chỉ|chi)\s+)?(?:nhận|nhan)\s+(\d+(?:[.,]\d+)?)(?:\s+(?:cái|cai|bộ|bo|chiếc|chiec|mét|met|m|cặp|cap))?[.!]?(?=\s*(?:$|[,;\n]|\s+(?:và|va)\s+))/giu;
function contractDepositFromText(value: string) {
  return readVietnameseAmount(value);
}
function extractPendingLabeledAnswers(workflow: AssistantWorkflow, provided: Record<string, AssistantValue>, text: string, allowSingle = false) {
  const missing = new Set(collectValues(workflow, provided).missing);
  const acceptance = workflow.actionId === "quotation.acceptance.create";
  const document = quotationDocumentCreates.has(workflow.actionId);
  const fields = workflow.fields.filter(field => (document || missing.has(field.label)) &&
    (["text", "date", "email"].includes(field.type) || document && ["depositAmount", "paymentDueDays"].includes(field.key)));
  const aliases: Record<string, string[]> = acceptance
    ? { location: ["Địa điểm", "Nghiệm thu ở"], result: ["Kết quả"], handoverDetails: ["Hồ sơ bàn giao"], paymentDueDays: ["hạn thanh toán"] }
    : document || workflow.actionId === "quotation.customer-quote.create"
    ? { ...pendingAnswerFieldAliases, customerPhone: ["SĐT", "điện thoại"], customerEmail: ["email"],
      requestText: ["yêu cầu", "nhu cầu"], sourceRequirements: ["yêu cầu", "nhu cầu"], depositAmount: ["tiền cọc", "đặt cọc", "cọc"], paymentTerms: ["thanh toán"] } : {};
  const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const candidates = fields.flatMap(field => [field.label, ...(aliases[field.key] || [])].flatMap(label =>
    (document ? [...new Set([label, normalizeAssistantText(label)])] : [label]).map(label => ({ field, label }))))
    .sort((left, right) => right.label.length - left.label.length);
  const values: Record<string, AssistantValue> = {};
  const otherLabels = ["mẫu", "chọn mẫu", "dùng mẫu", "file", "tệp", "giờ nghiệm thu", "khối lượng", "số lượng",
    ...workflow.fields.filter(field => !fields.includes(field)).map(field => field.label)];
  const nextLabels = [...otherLabels, ...otherLabels.map(normalizeAssistantText), ...candidates.map(candidate => candidate.label)].map(escapeRegExp).join("|");
  const separator = document
    ? new RegExp(`(?:[,，;；\\n|]+\\s*|[.!]\\s+|\\s+(?:và|va)\\s+)(?=(?:${nextLabels})(?=\\s|[:：]|$))`, "iu")
    : new RegExp(`[,，;；\\n|]+|[.!]\\s+(?=(?:${nextLabels})(?=\\s|:|$))`, "iu");
  const scalarText = acceptance ? text.replace(acceptanceReceivedRow, "") : text;
  for (const segment of scalarText.split(separator)) {
    const match = candidates.map(candidate => ({ ...candidate,
      prefix: new RegExp(`^\\s*${escapeRegExp(candidate.label)}(?=\\s|[:：-]|$)\\s*(?:(?:là|la)\\s+|[:：-]\\s*)?`, "iu"),
    })).find(candidate => candidate.prefix.test(segment));
    if (!match) continue;
    let rawValue = segment.replace(match.prefix, "").replace(/[.!?;]+$/u, "").trim();
    if (document) rawValue = rawValue.replace(/\s+(?:mới đúng|moi dung)$/iu, "");
    if (match.field.type === "date") rawValue = rawValue.replace(/^(?:ngày|ngay)\s+/iu, "");
    if (["customerAddress", "projectAddress", "signingPlace"].includes(match.field.key)) rawValue = rawValue.replace(/^ở\s+/iu, "");
    if (match.field.type === "date" && normalizeAssistantText(rawValue) === "hom nay") {
      rawValue = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    }
    if (!rawValue) continue;
    if (match.field.type === "number") {
      const amount = match.field.key === "depositAmount" ? contractDepositFromText(rawValue)
        : readVietnameseAmount(normalizeAssistantText(rawValue).replace(/\s*ngay$/, ""));
      if (amount === undefined || !Number.isFinite(amount)) return;
      values[match.field.key] = amount;
      continue;
    }
    const dateParts = match.field.type === "date" ? rawValue.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})$/u) : null;
    values[match.field.key] = dateParts
      ? `${dateParts[3]}-${dateParts[2].padStart(2, "0")}-${dateParts[1].padStart(2, "0")}`
      : rawValue;
  }
  return Object.keys(values).length >= (allowSingle ? 1 : 2) ? values : undefined;
}
function taskTimestamp(value: unknown): number | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const input = value.trim();
  const floating = input.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/);
  if (floating) {
    const [, year, month, day, hour, minute, second = "0", fraction = "0"] = floating;
    const milliseconds = Number(fraction.padEnd(3, "0"));
    const timestamp = Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second), milliseconds);
    const parsed = new Date(timestamp);
    if (parsed.getUTCFullYear() !== Number(year) || parsed.getUTCMonth() !== Number(month) - 1 || parsed.getUTCDate() !== Number(day)
      || parsed.getUTCHours() !== Number(hour) || parsed.getUTCMinutes() !== Number(minute) || parsed.getUTCSeconds() !== Number(second)) return null;
    return timestamp;
  }
  const timestamp = Date.parse(input);
  return Number.isFinite(timestamp) ? timestamp : null;
}
export function inferTaskDeadline(op: AssistantOperation, values: Record<string, unknown>, intent: string) {
  if (op.id !== "task.create") return values;
  const startValue = values.startTime;
  const start = taskTimestamp(startValue);
  const hours = Number(values.estTime);
  if (start === null || !Number.isFinite(hours) || hours <= 0) return values;
  const existingDue = taskTimestamp(values.dueDate);
  if (existingDue !== null && existingDue >= start) return values;
  const normalizedIntent = normalizeAssistantText(intent);
  if (/\b(?:han(?: chot| hoan thanh)?|deadline|due date|ngay ket thuc|ket thuc ngay|hoan thanh truoc|phai xong truoc)\b/.test(normalizedIntent)) return values;
  const deadline = start + hours * 60 * 60 * 1000;
  const dueDate = typeof startValue === "string" && !/(?:Z|[+-]\d{2}:?\d{2})$/i.test(startValue.trim())
    ? new Date(deadline).toISOString().slice(0, 23)
    : new Date(deadline).toISOString();
  return { ...values, dueDate };
}
function parseWorkHoursFromText(value: string) {
  const normalized = normalizeAssistantText(value);
  const breakIndex = normalized.search(/\b(?:nghi|break|lunch)\b/);
  const workText = breakIndex < 0 ? normalized : normalized.slice(0, breakIndex);
  const breakText = breakIndex < 0 ? "" : normalized.slice(breakIndex);
  const times = (text: string) => {
    const found: string[] = [];
    const expression = /\b(\d{1,2})\s*(?:h|:)\s*(\d{1,2})?\s*p?\s*(sang|chieu|toi|trua)?\b/g;
    for (const match of text.matchAll(expression)) {
      let hour = Number(match[1]);
      const minute = Number(match[2] || 0);
      const period = match[3] || "";
      if (hour > 23 || minute > 59) continue;
      if (["chieu", "toi"].includes(period) && hour < 12) hour += 12;
      else if (period === "sang" && hour === 12) hour = 0;
      else if (period === "trua" && hour > 0 && hour < 11) hour += 12;
      found.push(`${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`);
    }
    return found;
  };
  const workTimes = times(workText);
  const breakTimes = times(breakText);
  return {
    ...(workTimes.length >= 2 ? { checkInLimit: workTimes[0], checkOutLimit: workTimes[1] } : {}),
    ...(breakTimes.length >= 2 ? { lunchBreakStart: breakTimes[0], lunchBreakEnd: breakTimes[1] } : {}),
  };
}
export function inferCustomWorkHoursMode(op: AssistantOperation, values: Record<string, unknown>, intent: string, detailText = intent): Record<string, unknown> {
  if (op.id !== "api.patch.6bc968347283a069") return values;
  const schedule = parseWorkHoursFromText(detailText);
  const merged = { ...values, ...schedule };
  const normalizedIntent = normalizeAssistantText(`${intent} ${detailText}`);
  const explicitlyDisablesPrivateHours = /\b(?:tat|bo|ngung|khong dung|khong ap dung)\b.{0,40}\b(?:gio rieng|gio lam rieng|gio lam viec rieng|gio tuy chinh|gio cong ty|gio mac dinh|gio chung)\b|\b(?:dung gio cong ty|theo gio cong ty|dung gio mac dinh)\b/.test(normalizedIntent);
  if (explicitlyDisablesPrivateHours) return { ...merged, useCustom: false };
  const requestsPrivateHours = /\b(?:gio lam (?:viec )?rieng|gio rieng|gio lam tuy chinh|tuy chinh gio lam|gio lam viec ca nhan)\b/.test(normalizedIntent);
  const suppliesCustomHours = ["checkInLimit", "checkOutLimit", "lunchBreakStart", "lunchBreakEnd"]
    .some(key => typeof merged[key] === "string" && String(merged[key]).trim());
  return requestsPrivateHours || suppliesCustomHours ? { ...merged, useCustom: true } : merged;
}
const customerQuoteMissingProductLabel = "Sản phẩm khách hàng cần báo giá (chọn sản phẩm từ bảng giá hoặc nhập Yêu cầu khách hàng để AI gợi ý)";
// Only short, unambiguous answers bypass interpretation. Leave other clauses to the interpreter.
function manualProductAnswer(text: string) {
  const answer = text.trim().normalize("NFC");
  const mode = answer.match(/(?:^|[,.;\n]\s*|\s+(?:và|va)\s+|\s+)(?:(?:để|de)\s+)?(?:(?:tôi|toi|mình|minh|em)\s+(?:sẽ|se|muốn|muon)?\s*)?(?:tự|tu)\s+(?:chọn|chon)(?:\s+(?:sản phẩm|san pham|sp))?(?:\s+(?:từ bảng giá|tu bang gia))?(?:\s+(?:nhé|nhe|nha))?[.!]*$/iu);
  if (!mode) return;
  const label = answer.slice(0, mode.index).trim().replace(/[,;.]+$/, "").trim();
  if (!label) return { __assistantQuotationMode: "manual" };
  const customer = label.match(/^(?:(?:tên|ten)\s+)?(?:khách|khach)(?:\s+(?:hàng|hang))?(?:\s+(?:tên|ten))?(?:\s+(?:là|la)|\s*:)\s*([\p{L}\p{M}\d &'’-]{1,100})$/iu);
  if (customer && !/\b(?:va|doi|them|mau|san pham|email|sdt|khong|dung)\b/.test(normalizeAssistantText(customer[1]))) {
    return { customerName: customer[1].trim(), __assistantQuotationMode: "manual" };
  }
}

export function inferCustomerQuoteMode(
  op: AssistantOperation,
  values: Record<string, unknown>,
  detailText = "",
  previousMode?: unknown,
  previousValues?: Record<string, unknown>,
): Record<string, unknown> {
  if (!usesProductSelection(op.id)) return values;
  const next: Record<string, unknown> = { ...values };
  // An empty list from the interpreter means the user has not picked products yet.
  const items = parseStructuredAssistantValue(next.items);
  if (Array.isArray(items) && !items.length) delete next.items;
  const rawDetail = detailText.trim();
  const text = normalizeAssistantText(rawDetail);
  const budget = quotationBudget(rawDetail);
  if (budget) next.__assistantQuotationBudgetRequest = budget.phrase;
  for (const [key, value] of Object.entries(customerQuoteBrief(rawDetail) || {})) {
    if (isBlank(next[key]) || (key === "sourceRequirements" && next[key] === rawDetail)) next[key] = value;
  }
  // A quote addressed directly to someone need not include the label “khách hàng”.
  const addressedQuote = rawDetail.match(
    /^(?:(?:tạo|tao|lập|lap|làm|lam|soạn|soan|lên|len)\s+)?(?:báo\s+giá|bao\s+gia)\s+cho\s+(?:(?:khách(?:\s+hàng)?|khach(?:\s+hang)?)\s+)?((?:a|anh|chị|chi|ông|ong|bà|ba|cô|co|chú|chu|em|công ty|cong ty)\s+[\p{L}\p{M}\d '&-]+?)\s*(?:\s+(?:giúp|giup|cho)\s+(?:tôi|toi|mình|minh))?[.,;:\s]+(?:yêu cầu|yeu cau|nhu cầu|nhu cau)(?:\s+(?:là|la))?\s*[:,-]?\s*([\s\S]+)$/iu,
  );
  const combinedCustomerAndRequirement = addressedQuote || rawDetail.match(
    /^(?:cho\s+)?(?:khách(?:\s+hàng)?(?:\s+tên(?:\s+là)?)?|tên\s+khách(?:\s+hàng)?(?:\s+là)?)\s*[:,-]?\s*([^,.;"\n]+?)\s*(?:[,.;-]?\s*(?:có\s+)?(?:yêu\s+cầu|nhu\s+cầu)(?:\s+là)?\s*[:,-]?|[,.;-]\s+|\s+(?=(?:cần|muốn|lắp|lặp|thi\s+công)\b))\s*["“”']?(.+?)["“”']?\s*$/iu,
  );
  if (combinedCustomerAndRequirement) {
    const extractedName = combinedCustomerAndRequirement[1].trim().replace(/^["“”']+|["“”']+$/g, "").trim();
    const extractedRequirement = combinedCustomerAndRequirement[2].trim().replace(/^["“”']+|["“”']+$/g, "").trim();
    if (isBlank(next.customerName) && extractedName) next.customerName = extractedName;
    if ((isBlank(next.sourceRequirements) || String(next.sourceRequirements).trim() === rawDetail) && extractedRequirement) {
      next.sourceRequirements = extractedRequirement;
    }
  }
  const explicitManual = /^(?:minh\s+chon\s+|chon\s+|phuong\s+thuc\s+|cach\s+chon\s+san\s+pham(?:\s+bao\s+gia)?\s*[:,-]?\s*)?(?:tu\s+chon(?:\s+san\s+pham(?:\s+tu\s+bang\s+gia)?)?|chon\s+truc\s+tiep(?:\s+san\s+pham)?|chon\s+san\s+pham(?:\s+tu\s+bang\s+gia)?)[.!? ]*$/.test(text)
    || /\b(?:san\s+pham(?:\s+thi)?\s+(?:toi|minh)\s+(?:se\s+)?tu\s+chon|(?:de\s+)?(?:toi|minh)\s+(?:se\s+)?tu\s+chon\s+san\s+pham)\b/.test(text);
  const explicitAi = /^(?:minh\s+chon\s+|chon\s+|phuong\s+thuc\s+|cach\s+chon\s+san\s+pham(?:\s+bao\s+gia)?\s*[:,-]?\s*)?(?:de\s+ai\s+goi\s+y(?:\s+san\s+pham(?:\s+theo\s+yeu\s+cau)?)?|ai\s+goi\s+y(?:\s+san\s+pham)?|goi\s+y\s+san\s+pham(?:\s+theo\s+yeu\s+cau)?|theo\s+prompt)[.!? ]*$/.test(text);
  const manualAnswer = manualProductAnswer(rawDetail);
  if (explicitManual || manualAnswer) {
    if (manualAnswer?.customerName) next.customerName = manualAnswer.customerName;
    delete next.sourceRequirements;
    delete next.__assistantQuotationSuggested;
    return { ...next, __assistantQuotationMode: "manual" };
  }
  if (explicitAi) {
    delete next.items;
    return { ...next, __assistantQuotationMode: "ai" };
  }
  const budgetPhrase = next.__assistantQuotationBudgetRequest || previousValues?.__assistantQuotationBudgetRequest;
  if (typeof budgetPhrase === "string" && (next.sourceRequirements || next.items || previousMode !== "manual")) {
    const priorDescription = String(previousValues?.sourceRequirements || "");
    const budgetOnly = budget && /^(?:(?:doi|sua|chinh|nang|ha|giam|tang|cap nhat)\s+)?[.!\s]*(?:nhe|giup toi)?[.!\s]*$/.test(normalizeAssistantText(rawDetail.replace(budget.phrase, "")));
    const description = String((budgetOnly && priorDescription) || next.sourceRequirements || priorDescription || (budget && !next.items ? rawDetail : "")).normalize("NFC");
    const currentBudget = quotationBudget(description);
    if (!currentBudget) next.sourceRequirements = [description, budgetPhrase].filter(Boolean).join(". ");
    else if (budget && currentBudget.amount !== budget.amount) next.sourceRequirements = description.replace(currentBudget.phrase, budgetPhrase);
    else next.sourceRequirements = description;
  }
  if (!isBlank(next.items)) return { ...next, __assistantQuotationMode: "manual" };
  if (!isBlank(next.sourceRequirements)) return { ...next, __assistantQuotationMode: "ai" };
  if (/\b(?:tu chon|chon truc tiep|chon san pham(?:\s+tu\s+bang\s+gia)?)\b/.test(text)) return { ...next, __assistantQuotationMode: "manual" };
  if (/\b(?:de ai goi y|ai goi y|goi y san pham|theo prompt)\b/.test(text)) return { ...next, __assistantQuotationMode: "ai" };
  const customerOnlyMatch = rawDetail.match(
    /^(?:cho\s+)?(?:khách(?:\s+hàng)?(?:\s+tên(?:\s+là)?)?|tên\s+khách(?:\s+hàng)?(?:\s+là)?)\s*[:,-]?\s*([^,.;"\n]{1,80})$/iu,
  );
  if (customerOnlyMatch && isBlank(next.customerName) && !/\b(?:yeu cau|nhu cau|lap dat|thi cong|camera|wifi|tang|m2)\b/.test(text)) {
    next.customerName = customerOnlyMatch[1].trim().replace(/^["“”']+|["“”']+$/g, "").trim();
  }
  if (previousMode === "ai" && next.__assistantQuotationMode === "ai" && isBlank(next.sourceRequirements) && rawDetail && !/^(?:(?:tao|lap|them)\s+(?:bao\s+gia|du\s+toan)|huy|bo\s+qua)\b/.test(text)) {
    const suppliedNewCustomerName = isBlank(previousValues?.customerName) && !isBlank(next.customerName);
    const suppliedNewEmail = isBlank(previousValues?.customerEmail) && !isBlank(next.customerEmail);
    const suppliedNewPhone = isBlank(previousValues?.customerPhone) && !isBlank(next.customerPhone);
    const suppliedNewTemplate = isBlank(previousValues?.templateId) && !isBlank(next.templateId);
    let remainder = text;
    if (suppliedNewCustomerName) {
      const normName = normalizeAssistantText(String(next.customerName));
      if (normName) remainder = remainder.replace(normName, " ");
    }
    if (suppliedNewEmail) {
      const normEmail = normalizeAssistantText(String(next.customerEmail));
      if (normEmail) remainder = remainder.replace(normEmail, " ");
    }
    if (suppliedNewPhone) {
      const normPhone = normalizeAssistantText(String(next.customerPhone));
      if (normPhone) remainder = remainder.replace(normPhone, " ");
    }
    if (suppliedNewTemplate) {
      const normTemplate = normalizeAssistantText(String(next.templateId));
      if (normTemplate) remainder = remainder.replace(normTemplate, " ");
    }
    remainder = remainder
      .replace(/\b(?:khach hang|khach|ten|la|anh|chi|cong ty|email|so dien thoai|sdt|dien thoai|mau bao gia|mau|dung|chon|cho|cua|nhe|nha|giup|minh)\b/g, " ")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
    if (remainder || (!suppliedNewCustomerName && !suppliedNewEmail && !suppliedNewPhone && !suppliedNewTemplate)) {
      const cleanedRequirement = rawDetail
        .replace(/^(?:yêu\s+cầu(?:\s+khách\s+hàng)?(?:\s+là)?|nhu\s+cầu(?:\s+khách\s+hàng)?(?:\s+là)?)\s*[:,-]?\s*/iu, "")
        .replace(/^["“”']+|["“”']+$/g, "")
        .trim();
      return { ...next, sourceRequirements: cleanedRequirement || rawDetail };
    }
  }
  return next;
}
export function customerQuoteFollowUpQuestion(op: AssistantOperation, values: Record<string, unknown>, referenceSelections: AssistantReferenceSelection[]) {
  if (!usesProductSelection(op.id) || !isBlank(values.items) || !isBlank(values.sourceRequirements)) return "";
  if (values.__assistantQuotationMode === "file") return "Bạn đính kèm tệp để AI đọc tên hoặc mã sản phẩm, số lượng và đơn vị tính nhé.";
  if (values.__assistantQuotationMode === "manual") {
    if (op.id === "quotation.estimate.direct") return referenceSelections.some(selection => selection.key === "items")
      ? "Bạn tích chọn sản phẩm bên dưới, nhập số lượng và thêm ghi chú nếu cần nhé."
      : "";
    return referenceSelections.some(selection => selection.key === "items")
      ? "Bạn chọn một hoặc nhiều sản phẩm từ bảng giá bên dưới (hoặc nhập tên/mã SKU sản phẩm) để lập báo giá nhé."
      : "Bạn gửi giúp mình tên hoặc mã SKU các sản phẩm trong bảng giá cần báo giá nhé.";
  }
  if (values.__assistantQuotationMode === "ai") {
    return "Bạn nhập mô tả yêu cầu của khách hàng (nhu cầu sử dụng, công suất, quy mô hoặc sản phẩm mong muốn) để AI gợi ý danh sách sản phẩm phù hợp nhé.";
  }
  return "Bạn muốn tự chọn sản phẩm từ bảng giá hay để AI gợi ý sản phẩm theo yêu cầu? Bạn cũng có thể gửi tệp để AI trích xuất sản phẩm.";
}
const customWorkHoursFieldKeys = ["checkInLimit", "checkOutLimit", "lunchBreakStart", "lunchBreakEnd"] as const;
export function missingCustomWorkHoursLabels(op: AssistantOperation, values: Record<string, unknown>) {
  if (op.id !== "api.patch.6bc968347283a069" || values.useCustom !== true) return [];
  return customWorkHoursFieldKeys
    .filter(key => isBlank(values[key]))
    .map(key => op.fields.find(field => field.key === key)?.label || key);
}
export function customWorkHoursFollowUpQuestion(op: AssistantOperation, missingLabels: string[]) {
  if (op.id !== "api.patch.6bc968347283a069" || !missingLabels.length) return "";
  const keys = new Set(customWorkHoursFieldKeys.filter(key => missingLabels.includes(op.fields.find(field => field.key === key)?.label || key)));
  const scheduleExample = "Ví dụ: 9h30 sáng đến 7h tối, nghỉ trưa từ 2h chiều đến 3h30 chiều.";
  if (keys.size === customWorkHoursFieldKeys.length) {
    return `Để cài giờ làm riêng, bạn cho mình giờ vào, giờ ra và thời gian nghỉ trưa nhé. ${scheduleExample}`;
  }
  const names: Record<(typeof customWorkHoursFieldKeys)[number], string> = {
    checkInLimit: "giờ vào",
    checkOutLimit: "giờ ra",
    lunchBreakStart: "giờ bắt đầu nghỉ trưa",
    lunchBreakEnd: "giờ kết thúc nghỉ trưa",
  };
  const missing = customWorkHoursFieldKeys.filter(key => keys.has(key)).map(key => names[key]);
  return `Mình còn thiếu ${missing.join(", ")} để cài giờ làm riêng. Bạn gửi giúp mình nhé. ${scheduleExample}`;
}
export function trainingContentFollowUpQuestion(op: AssistantOperation, missingLabels: string[]) {
  if (op.id !== "training.create") return "";
  const missingLessons = op.fields.find(field => field.key === "lessons")?.label;
  const missingQuizzes = op.fields.find(field => field.key === "quizzes")?.label;
  const asksLessons = Boolean(missingLessons && missingLabels.includes(missingLessons));
  const asksQuizzes = Boolean(missingQuizzes && missingLabels.includes(missingQuizzes));
  return [
    ...(asksLessons ? ["Bạn muốn gắn bài giảng nào? Gửi tên bài kèm đường dẫn hoặc nội dung. Nếu chưa có, nói ‘bỏ qua bài giảng’ nhé."] : []),
    ...(asksQuizzes ? ["Bạn muốn thêm câu hỏi trắc nghiệm nào? Gửi câu hỏi, các phương án và đáp án đúng. Nếu chưa có, nói ‘bỏ qua câu hỏi’ nhé."] : []),
  ].join("\n");
}
function trainingContentSkipFields(text: string): Array<"lessons" | "quizzes"> {
  const normalized = normalizeAssistantText(text);
  const skipVerb = "(?:bo qua|khong can|chua co|chua muon|khong muon them|khong them)";
  if (new RegExp(`^${skipVerb}(?: ca hai| het)?[.!? ]*$`).test(normalized)) return ["lessons", "quizzes"];
  const skips: Array<"lessons" | "quizzes"> = [];
  if (new RegExp(`(?:${skipVerb}).{0,36}\\b(?:bai giang|bai hoc)\\b|\\b(?:bai giang|bai hoc)\\b.{0,36}(?:${skipVerb})`).test(normalized)) skips.push("lessons");
  if (new RegExp(`(?:${skipVerb}).{0,36}\\b(?:cau hoi|trac nghiem|quiz)\\b|\\b(?:cau hoi|trac nghiem|quiz)\\b.{0,36}(?:${skipVerb})`).test(normalized)) skips.push("quizzes");
  return skips;
}
const isWorkerMissingInfoIntent = (value: string) => {
  const intent = normalizeAssistantText(value);
  return /\b(?:lao dong|nguoi lao dong|ho so)\b/.test(intent)
    && /\b(?:thieu|bo trong|chua co)\b/.test(intent)
    && /\b(?:thong tin|muc|gi)\b/.test(intent);
};
const isMissingProfileInfoIntent = (value: string) => {
  const intent = normalizeAssistantText(value);
  return /\b(?:thieu|trong|chua co|bo sung)\b/.test(intent)
    && /\b(?:thong tin|muc|truong|gi)\b/.test(intent);
};
const isLaborPartnerMissingInfoIntent = (value: string) => {
  const intent = normalizeAssistantText(value);
  return isMissingProfileInfoIntent(value)
    && /\b(?:doi tac|cong tac vien)\b/.test(intent)
    && /\b(?:lao dong|cung ung)\b/.test(intent);
};
const isLaborPartnerProfileUpdateIntent = (value: string) => {
  const intent = normalizeAssistantText(value);
  return /\b(?:them|cap nhat|sua|bo sung|doi|thay doi)\b/.test(intent)
    && /\b(?:email|tax code|ma so thue|nguoi dai dien|dia chi|address|ngan hang|so tai khoan|stk|chu tai khoan|ghi chu)\b/.test(intent);
};
const explicitlyMentionsLaborPartner = (value: string) =>
  /\b(?:doi tac lao dong|doi tac cung ung|cong tac vien lao dong)\b/.test(normalizeAssistantText(value));
const workerCreateActionIds = new Set([
  ...ASSISTANT_OPERATIONS.filter(operation => operation.method === "POST" && operation.path === "/worker-management/workers").map(operation => operation.id),
  "api.post.479b054fb833c67d",
]);
const laborPartnerContextActionIds = new Set(ASSISTANT_OPERATIONS
  .filter(operation => /^\/worker-management\/partners(?:\/:[^/]+)?$/.test(operation.path))
  .map(operation => operation.id));
async function latestCompletedAction(req: AuthenticatedRequest, conversationId: string) {
  return await AssistantTurnModel.findOne({
    ...scopeOf(req), conversationId, status: "completed", "result.status": "completed",
    actionId: { $exists: true, $ne: "" },
  }).sort({ createdAt: -1 }).select("actionId payload").lean() as any;
}
async function createdRecordFollowUp(req: AuthenticatedRequest, conversationId: string): Promise<{ actionId: string; values: Record<string, AssistantValue> } | null> {
  const previous = await latestCompletedAction(req, conversationId);
  const followUp = previous?.payload?.__assistantFollowUp;
  const update = followUp && operationById(followUp.actionId);
  if (!update || !["PATCH", "PUT"].includes(update.method) || !followUp.values || typeof followUp.values !== "object") return null;
  return { actionId: update.id, values: Object.fromEntries(Object.entries(followUp.values).filter(([key, value]) =>
    update.fields.some(field => field.key === key) && ["string", "number", "boolean"].includes(typeof value))) as Record<string, AssistantValue> };
}
async function lastCreatedContract(req: AuthenticatedRequest, conversationId: string) {
  const created = await AssistantTurnModel.findOne({
    ...scopeOf(req), conversationId, actionId: "quotation.contract.create", status: "completed", "result.status": "completed",
  }).sort({ createdAt: -1 }).select("payload.targetBranch result.link").lean();
  const link = created?.result?.link;
  const targetBranch = created?.payload?.targetBranch;
  if (typeof link !== "string" || !link.startsWith("/bao-gia?") || typeof targetBranch !== "string") return {};
  const query = new URLSearchParams(link.slice(link.indexOf("?") + 1));
  const id = query.get("id") || "";
  return query.get("view") === "hop-dong" && /^[a-f\d]{24}$/i.test(id) ? { path_id: id, targetBranch } : {};
}
function quotationFileRetryFollowUp(quoteId: unknown, targetBranch: unknown, actionId = "quotation.quote.export-retry") {
  if (!["quotation.quote.export-retry", "quotation.contract.export"].includes(actionId)) return null;
  const retry = operationById(actionId);
  const target = retry?.fields.find(field => field.source === "path" && field.key === "path_id");
  const branch = retry?.fields.find(field => field.source === "query" && field.apiKey === "branchId");
  const id = String(quoteId || "");
  const branchId = String(targetBranch || "");
  if (!retry || !target || !/^[a-f\d]{24}$/i.test(id) || !/^[a-f\d]{24}$/i.test(branchId)) return null;
  return { actionId: retry.id, values: { [target.key]: id, ...(branch ? { [branch.key]: branchId } : {}) } as Record<string, AssistantValue> };
}
async function createdQuotationFileRetryFollowUp(req: AuthenticatedRequest, conversationId: string) {
  const previous = await latestCompletedAction(req, conversationId);
  const retryFollowUp = previous?.payload?.__assistantQuotationFileRetryFollowUp;
  if (typeof retryFollowUp?.actionId === "string") {
    return quotationFileRetryFollowUp(retryFollowUp.values?.path_id, retryFollowUp.values?.targetBranch, retryFollowUp.actionId);
  }
  // Older contract creations persisted their identity in the optional-edit follow-up.
  const edit = previous?.payload?.__assistantFollowUp;
  if (previous?.actionId === "quotation.contract.create" && edit?.actionId === "quotation.contract.update") {
    return quotationFileRetryFollowUp(edit.values?.path_id, edit.values?.targetBranch, "quotation.contract.export");
  }
  return null;
}
const workerProfileFields = [
  ["phone", "Số điện thoại"],
  ["email", "Email"],
  ["idCard", "CCCD/CMND"],
  ["birthday", "Ngày sinh"],
  ["registrationDate", "Ngày tiếp nhận"],
  ["nationality", "Quốc tịch"],
  ["address", "Địa chỉ"],
  ["note", "Ghi chú"],
] as const;
const legacyWorkerCreateActionId = "api.post.479b054fb833c67d";
async function workerMissingInfoReply(req: AuthenticatedRequest, conversationId: string, text: string): Promise<AssistantReply> {
  const listOperation = operationById("worker.list");
  if (!listOperation) throw new AssistantError("Chưa bật thao tác xem hồ sơ lao động.", 403);
  const createActionIds = [...new Set([
    ...ASSISTANT_OPERATIONS.filter(operation => operation.method === "POST" && operation.path === "/worker-management/workers").map(operation => operation.id),
    legacyWorkerCreateActionId,
  ])];
  const previousCreate = await AssistantTurnModel.findOne({
    ...scopeOf(req),
    conversationId,
    actionId: { $in: createActionIds },
    status: "completed",
    "result.status": "completed",
  }).sort({ createdAt: -1 }).select("payload createdAt").lean() as any;
  const previousName = [previousCreate?.payload?.fullName, previousCreate?.payload?.body_fullName, previousCreate?.payload?.worker?.fullName]
    .find(value => typeof value === "string" && value.trim());

  const response = await callOperation(req, listOperation, {});
  const data = response?.data ?? response;
  const workers: Record<string, any>[] = Array.isArray(data?.workers)
    ? data.workers
    : Array.isArray(data?.items)
      ? data.items
      : Array.isArray(data)
        ? data
        : [];
  const normalizedText = normalizeAssistantText(text);
  const mentioned = workers.filter(worker => {
    const name = typeof worker?.fullName === "string" ? normalizeAssistantText(worker.fullName) : "";
    return name.length >= 3 && normalizedText.includes(name);
  });
  const mentionedNames = [...new Map(mentioned.map(worker => [normalizeAssistantText(String(worker.fullName)), String(worker.fullName)])).values()];
  if (mentionedNames.length > 1) {
    return { status: "completed", reply: "Bạn đang nhắc đến nhiều người lao động. Bạn cho mình biết hồ sơ nào cần kiểm tra nhé.", link: listOperation.link };
  }
  const targetName = String(mentionedNames[0] || previousName || "").trim();
  if (!targetName) {
    return { status: "completed", reply: "Bạn đang muốn kiểm tra hồ sơ lao động nào? Gửi mình tên người đó nhé.", link: listOperation.link };
  }
  let candidates = workers.filter(worker => typeof worker?.fullName === "string" && normalizeAssistantText(worker.fullName) === normalizeAssistantText(targetName));
  if (candidates.length > 1 && previousCreate?.createdAt) {
    const createdAt = new Date(previousCreate.createdAt).getTime();
    const recent = candidates.filter(worker => {
      const workerCreatedAt = new Date(worker.createdAt || "").getTime();
      return Number.isFinite(createdAt) && Number.isFinite(workerCreatedAt) && Math.abs(workerCreatedAt - createdAt) <= 120_000;
    });
    if (recent.length === 1) candidates = recent;
  }
  if (!candidates.length) {
    return { status: "completed", reply: `Mình chưa tìm thấy hồ sơ của ${targetName} trong phạm vi bạn được xem. Bạn kiểm tra lại tên hoặc chi nhánh giúp mình nhé.`, link: listOperation.link };
  }
  if (candidates.length > 1) {
    return { status: "completed", reply: `Mình thấy ${targetName} có nhiều hồ sơ trùng tên. Bạn cho mình biết chi nhánh của người cần kiểm tra nhé.`, link: listOperation.link };
  }

  const worker = candidates[0];
  const fields = worker.laborType === "foreign"
    ? [...workerProfileFields, ["workPermitNumber", "Số giấy phép lao động/visa"], ["workPermitExpiry", "Ngày hết hạn giấy phép/visa"]] as const
    : workerProfileFields;
  const missing = fields.filter(([key]) => worker[key] === undefined || worker[key] === null || String(worker[key]).trim() === "").map(([, label]) => label);
  return {
    status: "completed",
    reply: missing.length
      ? `Mình đã xem hồ sơ của ${worker.fullName}. Các mục còn đang để trống là: ${missing.join(", ")}. Đây là những thông tin có thể bổ sung. Bạn muốn cập nhật mục nào trước?`
      : `Mình đã xem hồ sơ của ${worker.fullName}. Các trường thông tin cơ bản hiện đều đã có. Bạn muốn mình kiểm tra thêm nội dung nào không?`,
    link: listOperation.link,
  };
}
function laborPartnerTargetFromText(value: string) {
  const text = value.trim();
  const match = text.match(/(?:của|cho)\s+(.+)$/iu)
    || text.match(/(?:đối tác|cộng tác viên)(?: cung ứng)?(?: lao động)?\s+(.+)$/iu);
  return String(match?.[1] || "")
    .replace(/^(?:(?:đối tác|cộng tác viên)(?: cung ứng)?(?: lao động)?|lao động)\s+/iu, "")
    .replace(/[?!.…]+$/u, "")
    .trim();
}
function laborPartnerReferenceFromAction(previousAction?: any) {
  const payload = previousAction?.payload && typeof previousAction.payload === "object" ? previousAction.payload : {};
  const previousOperation = previousAction?.actionId ? operationById(previousAction.actionId) : undefined;
  const pathField = previousOperation?.fields.find(field => field.source === "path" && field.apiKey === "partnerId");
  const reference = [pathField ? payload[pathField.key] : undefined, payload.path_partnerId, payload.partnerId, payload.id]
    .find(value => typeof value === "string" && value.trim());
  if (typeof reference === "string") return reference.trim();
  return [payload.name, payload.code, payload.search, payload.query_search]
    .find(value => typeof value === "string" && value.trim() && !/^[a-f\d]{24}$/i.test(value.trim()))?.trim() || "";
}
async function laborPartnerMissingInfoReply(req: AuthenticatedRequest, text: string, previousAction?: any): Promise<AssistantReply> {
  const listOperation = operationById("worker.partner.list");
  if (!listOperation) throw new AssistantError("Chưa bật thao tác tra cứu đối tác lao động.", 403);
  const payload = previousAction?.payload && typeof previousAction.payload === "object" ? previousAction.payload : {};
  const targetFromText = laborPartnerTargetFromText(text);
  const previousTarget = [payload.name, payload.code, payload.search, payload.query_search]
    .find(value => typeof value === "string" && value.trim() && !/^[a-f\d]{24}$/i.test(value.trim()));
  const target = String(targetFromText || previousTarget || "").trim();
  const previousOperation = previousAction?.actionId ? operationById(previousAction.actionId) : undefined;
  let previouslyViewedPartner: Record<string, any> | undefined;
  if (!targetFromText && previousOperation?.method === "GET" && /^\/worker-management\/partners\/:[^/]+$/.test(previousOperation.path)) {
    await assertOperation(req, previousOperation.id);
    const detailResponse = await callOperation(req, previousOperation, payload);
    const detailData = detailResponse?.data?.data ?? detailResponse?.data ?? detailResponse;
    const candidate = detailData?.partner ?? detailData?.item ?? detailData;
    if (candidate && typeof candidate === "object" && !Array.isArray(candidate) && (candidate.name || candidate.code)) previouslyViewedPartner = candidate;
  }
  if (!target && !previouslyViewedPartner) {
    return { status: "completed", reply: "Bạn muốn kiểm tra hồ sơ đối tác lao động nào? Gửi mình tên hoặc mã đối tác nhé.", link: listOperation.link };
  }

  let partners: Record<string, any>[] = previouslyViewedPartner ? [previouslyViewedPartner] : [];
  if (!previouslyViewedPartner) {
    const listInput: Record<string, AssistantValue> = {};
    const searchField = listOperation.fields.find(field => field.source === "query" && field.apiKey === "search");
    if (searchField) listInput[searchField.key] = target;
    else listInput.search = target;
    for (const field of listOperation.fields) {
      if (field.source !== "query") continue;
      const apiKey = String(field.apiKey || field.key).toLowerCase();
      if (/page$/.test(apiKey)) listInput[field.key] = 1;
      else if (/pagesize$|limit$/.test(apiKey)) listInput[field.key] = 100;
    }

    const response = await callOperation(req, listOperation, listInput);
    const data = response?.data?.data ?? response?.data ?? response;
    partners = Array.isArray(data?.items)
      ? data.items
      : Array.isArray(data?.partners)
        ? data.partners
        : Array.isArray(data)
          ? data
          : [];
  }
  const normalizedTarget = normalizeAssistantText(target);
  const matching = previouslyViewedPartner ? partners : partners.filter(partner => [partner?.name, partner?.code]
    .some(value => typeof value === "string" && normalizeAssistantText(value).includes(normalizedTarget)));
  const exact = previouslyViewedPartner ? matching : matching.filter(partner => [partner?.name, partner?.code]
    .some(value => typeof value === "string" && normalizeAssistantText(value) === normalizedTarget));
  const candidates = previouslyViewedPartner ? matching : exact.length ? exact : matching;
  if (!candidates.length) {
    return { status: "completed", reply: `Mình chưa tìm thấy hồ sơ đối tác lao động “${target}” trong phạm vi bạn được xem. Bạn kiểm tra lại tên hoặc mã giúp mình nhé.`, link: listOperation.link };
  }
  if (candidates.length > 1) {
    const choices = candidates.slice(0, 5).map((partner, index) => `${index + 1}. ${partner.name || "Chưa có tên"}${partner.code ? ` · Mã: ${partner.code}` : ""}`).join("\n");
    return { status: "completed", reply: `Mình tìm thấy nhiều đối tác phù hợp với “${target}”. Bạn chọn đúng hồ sơ nhé:\n${choices}`, link: listOperation.link };
  }

  const partner = candidates[0];
  const optionalFields = [
    ["email", "Email"],
    ["taxCode", "Mã số thuế"],
    ["representative", "Người đại diện"],
    ["address", "Địa chỉ"],
    ["bankName", "Ngân hàng"],
    ["bankAccountNo", "Số tài khoản ngân hàng"],
    ["bankAccountName", "Tên chủ tài khoản"],
    ["defaultPolicyId", "Chính sách hoa hồng mặc định"],
    ["defaultOfficialPolicyId", "Chính sách hoa hồng chính thức"],
    ["defaultSeasonalPolicyId", "Chính sách hoa hồng thời vụ"],
    ["note", "Ghi chú"],
  ] as const;
  const missing = optionalFields.filter(([key]) => partner[key] === undefined || partner[key] === null || String(partner[key]).trim() === "").map(([, label]) => label);
  return {
    status: "completed",
    reply: missing.length
      ? `Mình đã xem hồ sơ đối tác lao động ${partner.name}. Các mục tùy chọn còn để trống là: ${missing.join(", ")}. Bạn muốn bổ sung mục nào trước?`
      : `Mình đã xem hồ sơ đối tác lao động ${partner.name}. Các mục thông tin tùy chọn hiện đã có dữ liệu. Bạn muốn kiểm tra thêm nội dung nào không?`,
    link: listOperation.link,
  };
}
const relationMentioned = (intent: string, field: AssistantField) => {
  const text = normalizeAssistantText(intent);
  if (/interviewerIds/.test(field.key)) return /\b(?:nguoi phong van|hoi dong phong van)\b/.test(text);
  if (field.key === "applicantId") return /\b(?:doi|thay|chuyen)\s+(?:sang\s+)?ung vien\b/.test(text);
  if (/workerIds/.test(field.key)) return /\b(?:them|gan|giao|phan cong|bo sung|go|xoa|doi|chuyen)\s+(?:cac\s+)?(?:lao dong|nhan cong|cong nhan)\b/.test(text);
  const stopWords = new Set(["ten", "ma", "hoac", "va", "cua", "cho", "ho", "hoc", "mot", "cac", "ban", "ghi", "lien", "quan", "tai", "ngay", "trong"]);
  const intentTokens = new Set(text.split(/\s+/).filter(Boolean));
  const isManagerReference = /manager|supervisor/i.test(`${field.key} ${field.apiKey || ""}`);
  const tokens = [field.key, field.apiKey || "", field.label]
    .flatMap(value => normalizeAssistantText(value).split(/[^a-z0-9]+/))
    .filter(token => token.length >= 3 && !stopWords.has(token) && !(isManagerReference && token === "phong"));
  return tokens.some(token => intentTokens.has(token));
};
const relationChangeRequested = (intent: string, field: AssistantField) => {
  const text = normalizeAssistantText(intent);
  return relationMentioned(intent, field)
    && /(?:^|\s)(?:doi|chuyen|gan|lien ket|thuoc|cap nhat|thay doi|them vao|bo sung vao|dat vao|assign|set)(?:\s|$)/.test(text);
};
function containsReference(shape?: AssistantDataShape): boolean {
  if (!shape) return false;
  return Boolean(shape.reference || Object.values(shape.keys || {}).some(containsReference) || containsReference(shape.items));
}
function fixedResourceTypeForRequest(op: AssistantOperation, intent: string): "Phòng học" | "Thiết bị" | undefined {
  if (op.id !== "student.resource.create") return undefined;
  const match = normalizeAssistantText(intent).match(/\b(?:tao|them)\s+(?:(?:them|moi|mot|giup toi)\s+){0,3}(phong hoc|thiet bi)\b/);
  if (match?.[1] === "phong hoc") return "Phòng học";
  if (match?.[1] === "thiet bi") return "Thiết bị";
  return undefined;
}
function withoutFieldReference(field: AssistantField): AssistantField {
  const { reference: _reference, referenceValueKey: _referenceValueKey, referenceParentKey: _referenceParentKey, referenceContext: _referenceContext, ...plainField } = field;
  return { ...plainField, type: "text" };
}
function operationForRequest(op: AssistantOperation, intent: string): AssistantOperation {
  if (!fixedResourceTypeForRequest(op, intent)) return op;
  return {
    ...op,
    fields: op.fields.map(field => field.source === "body" && field.apiKey === "type" ? withoutFieldReference(field) : field),
  };
}
function workflowForRequest(op: AssistantOperation, workflow: AssistantWorkflow, intent: string): AssistantWorkflow {
  const fixedResourceType = fixedResourceTypeForRequest(op, intent);
  if (!["PATCH", "PUT"].includes(op.method) && !fixedResourceType) return workflow;
  return {
    ...workflow,
    fields: workflow.fields.map(field => {
      if (fixedResourceType && field.source === "body" && field.apiKey === "type") {
        return { ...withoutFieldReference(field), defaultValue: fixedResourceType };
      }
      const isReferenceField = Boolean(field.reference || containsReference(field.structure));
      if (!isReferenceField || field.systemRequired || relationMentioned(intent, field)) return field;
      // Partial updates should only require linked records when the user asks
      // to change that relationship. Changing product status, for example,
      // does not require unrelated media or document selections.
      return { ...field, required: false };
    }),
  };
}
const referenceSearchKey = (key: string) => `__assistantReferenceSearch_${key}`;
const isReferenceCorrectionReply = (text: string) => {
  const normalized = normalizeAssistantText(text);
  if (!normalized) return false;
  return !/^(?:hay\s+)?(?:tao|them|cap nhat|sua|xoa|huy|chuyen|doi|liet ke|tra cuu|tim|xem|nhap|xuat|ghi nhan|xac nhan|bo qua)(?:\s|$)/.test(normalized);
};
const isSkippingReference = (text: string) => /^(?:thoi\s+)?(?:bo qua|khong can|de trong|khong gan|khong lien ket|khong chon)(?:\s|$)/.test(normalizeAssistantText(text));
function unavailableReferencePrompt(op: AssistantOperation, field: AssistantField, label: string, skipHint = "", lookupFailed = false) {
  if (op.id === "quotation.estimate.direct" && field.key === "templateId") {
    return lookupFailed
      ? "Mình chưa tải được danh sách mẫu dự toán. Bạn kiểm tra quyền xem mẫu rồi nhắn “tải lại mẫu” nhé."
      : "Chưa có mẫu dự toán để chọn. Bạn vào Báo giá → Mẫu tài liệu → Mẫu dự toán để thêm mẫu hoặc nhờ người có quyền thêm, rồi nhắn “tải lại mẫu”. Mình sẽ giữ thông tin bạn đã nhập.";
  }
  if (op.id === "payroll.run.reconciliation.publish" && field.key === "path_id") {
    return lookupFailed
      ? "Mình chưa tải được danh sách lượt lương để kiểm tra. Bạn thử lại sau nhé."
      : "Hãy tạo lượt lương nháp cho kỳ này hoặc chọn một kỳ khác có lượt nháp để phát hành.";
  }
  if (op.id === "quotation.contract.create" && field.key === "quoteId") {
    return lookupFailed
      ? "Mình chưa tải được danh sách dự toán đã duyệt. Bạn thử lại sau hoặc gửi mã dự toán nếu đã biết nhé."
      : "Chưa có dự toán đã duyệt và đủ thông tin để tạo hợp đồng. Hãy duyệt, bổ sung đầy đủ dự toán rồi thử lại nhé.";
  }
  if (op.id === "quotation.estimate.from-customer" && field.key === "sourceQuoteId") {
    return lookupFailed
      ? "Mình chưa tải được danh sách báo giá khách hàng. Bạn thử lại sau hoặc gửi mã/tên báo giá nếu đã biết nhé."
      : "Chưa có báo giá khách hàng nào để chọn. Bạn có thể tạo báo giá trước, hoặc gửi “tạo dự toán” để bắt đầu bằng yêu cầu mới.";
  }
  if (field.reference === "batch.list" && field.key === "path_id") {
    return lookupFailed
      ? "M\u00ECnh ch\u01B0a t\u1EA3i \u0111\u01B0\u1EE3c danh s\u00E1ch l\u1EDBp trong chi nh\u00E1nh hi\u1EC7n t\u1EA1i. B\u1EA1n th\u1EED l\u1EA1i sau ho\u1EB7c g\u1EEDi m\u00E3 l\u1EDBp n\u1EBFu \u0111\u00E3 bi\u1EBFt nh\u00E9."
      : "M\u00ECnh ch\u01B0a t\u00ECm th\u1EA5y l\u1EDBp theo th\u00F4ng tin b\u1EA1n v\u1EEBa g\u1EEDi. B\u1EA1n c\u00F3 th\u1EC3 nh\u1EADp m\u1ED9t ph\u1EA7n t\u00EAn/m\u00E3 l\u1EDBp ho\u1EB7c t\u00EAn kh\u00F3a h\u1ECDc; n\u1EBFu l\u1EDBp ch\u01B0a \u0111\u01B0\u1EE3c t\u1EA1o, h\u00E3y t\u1EA1o l\u1EDBp tr\u01B0\u1EDBc r\u1ED3i th\u1EED l\u1EA1i."
  }
  if (op.method === "POST" && op.path === "/courses" && field.apiKey === "category") {
    return lookupFailed
      ? "Mình chưa tải được danh sách danh mục khóa học để bạn chọn. Khóa học chưa được tạo. Bạn thử lại giúp mình nhé."
      : "Hiện chưa có danh mục khóa học trong phạm vi đang chọn để đưa ra lựa chọn. Khóa học chưa được tạo. Bạn kiểm tra chi nhánh đang chọn hoặc nhờ quản trị viên kiểm tra danh mục giúp mình nhé.";
  }
  if (op.method === "POST" && op.path === "/inventory/catalog/resources/:kind" && field.apiKey === "parentCode") {
    return "Mình chưa tìm thấy thể loại / thư mục cha nào đang hoạt động. Bạn hãy tạo một mục gốc trước, rồi mình có thể tạo các mục con bên dưới nhé.";
  }
  if (op.path === "/inventory/catalog/products" && field.reference === "inventory.catalog.resource.list") {
    if (field.referenceContext?.path_kind === "categories") {
      return "Chưa có thể loại / thư mục sản phẩm để chọn. Bạn có thể tạo một mục trong Cây thể loại / Thư mục rồi gửi lại yêu cầu nhé.";
    }
    if (field.referenceContext?.path_kind === "units") {
      return "Chưa có đơn vị tính để chọn. Tạo đơn vị tính rồi gửi lại yêu cầu này nhé.";
    }
  }
  if (op.id === "inventory.receipt.create" && field.reference === "inventory.product.detail") {
    return lookupFailed
      ? "Mình chưa đọc được danh sách SKU của sản phẩm đã chọn. Phiếu nhập chưa được tạo. Nhà cung cấp và kho bạn chọn vẫn được giữ. Bạn thử lại sau hoặc gửi mã SKU nếu đã biết nhé."
      : "Mình chưa tìm thấy SKU nào cho sản phẩm đã chọn. Phiếu nhập kho cần một SKU cụ thể. Nếu sản phẩm chưa có SKU, hãy thêm SKU cho sản phẩm rồi gửi lại yêu cầu nhập kho nhé. Nhà cung cấp và kho bạn chọn vẫn được giữ. Bản ghi chưa được tạo."
  }
  return `Chưa có lựa chọn khả dụng cho ${label}.${skipHint}`;
}
function assistantOptionLabel(op: AssistantOperation, field: AssistantField, value: string) {
  if (op.id === "payroll.reconciliation.schedule.update" && field.key === "recurrence" && value === "monthly") return "Hằng tháng";
  if (op.module === "quotation") return quotationValue(field.apiKey || field.key, value);
  if (op.module === "healthcare") return healthcareValue(field.apiKey || field.key, value);
  if (op.id === "retail.coupon.create" && field.key === "targetType") {
    const labels: Record<string, string> = {
      all_customers: "Tất cả khách hàng",
      specific_customer: "Một khách hàng cụ thể",
    };
    return labels[value] || value;
  }
  if (op.id === "retail.coupon.create" && field.apiKey === "discountType") {
    return value === "amount" ? "Giảm theo số tiền" : value === "percent" ? "Giảm theo phần trăm" : value;
  }
  if (op.path.startsWith("/worker-management/partners/policies")) {
    const labels: Record<string, string> = {
      "settlementCycle.type.calendar_month": "Theo tháng dương lịch",
      "settlementCycle.type.cutoff_day": "Theo ngày chốt (chọn ngày từ 1 đến 28)",
      "official.enabled.true": "Có áp dụng",
      "official.enabled.false": "Không áp dụng",
      "seasonal.enabled.true": "Có áp dụng",
      "seasonal.enabled.false": "Không áp dụng",
      "official.milestones.eligibilityRule.contract_active": "Hợp đồng còn hiệu lực",
      "official.milestones.eligibilityRule.manual_confirmation": "Xác nhận thủ công",
      "official.milestones.eligibilityRule.attendance_threshold": "Đạt ngưỡng chấm công",
      "seasonal.aggregationScope.partner_period": "Cộng giờ theo đối tác trong kỳ",
      "seasonal.aggregationScope.partner_project_period": "Cộng giờ theo đối tác, dự án và kỳ",
      "seasonal.tierMode.flat": "Áp dụng một mức cho toàn bộ số giờ",
      "seasonal.tierMode.progressive": "Áp dụng mức theo từng bậc giờ",
      "seasonal.hourRounding.unitMinutes.1": "Mỗi 1 phút",
      "seasonal.hourRounding.unitMinutes.5": "Mỗi 5 phút",
      "seasonal.hourRounding.unitMinutes.15": "Mỗi 15 phút",
      "seasonal.hourRounding.unitMinutes.30": "Mỗi 30 phút",
      "seasonal.hourRounding.unitMinutes.60": "Mỗi 60 phút",
      "seasonal.hourRounding.mode.floor": "Làm tròn xuống",
      "seasonal.hourRounding.mode.nearest": "Làm tròn đến giá trị gần nhất",
      "seasonal.hourRounding.mode.ceil": "Làm tròn lên",
      "seasonal.moneyRounding.mode.floor": "Làm tròn xuống",
      "seasonal.moneyRounding.mode.nearest": "Làm tròn đến giá trị gần nhất",
      "seasonal.moneyRounding.mode.ceil": "Làm tròn lên",
    };
    const normalizedFieldKey = field.key.replace(/\[\d+\]/g, "");
    return labels[`${normalizedFieldKey}.${value}`] || value;
  }
  if (op.id.startsWith("training.") && field.key === "category") {
    return TRAINING_CATEGORY_OPTIONS.find(option => option.value === value)?.label || value;
  }
  if (op.id === "inventory.catalog.unit.create" && field.apiKey === "category") {
    const labels: Record<string, string> = { count: "Đếm", weight: "Khối lượng", volume: "Thể tích", length: "Chiều dài", time: "Thời gian", other: "Khác" };
    return labels[value] || value;
  }
  if (op.path === "/inventory/catalog/resources/:kind" && field.key === "path_kind") {
    if (value === "categories") return "Cây thể loại / thư mục sản phẩm";
    if (value === "brands") return "Thương hiệu";
    if (value === "units") return "Đơn vị tính";
    if (value === "attributes") return "Thuộc tính sản phẩm";
  }
  if (op.path === "/inventory/catalog/products" && field.key === "productType") {
    if (value === "physical") return "Hàng hóa vật lý (quản lý kho, IMEI/số lượng)";
    if (value === "service") return "Dịch vụ (sửa chữa, thay pin, không theo dõi kho)";
    if (value === "bundle") return "Gói sản phẩm";
  }
  if (op.path === "/inventory/catalog/products/:id" && field.apiKey === "status") {
    const labels: Record<string, string> = { draft: "Bản nháp", active: "Đang kinh doanh", inactive: "Ngừng kinh doanh", archived: "Đã lưu trữ" };
    return labels[value] || value;
  }
  return value;
}
function assistantPreviewValue(op: AssistantOperation, fieldKey: string, value: AssistantValue): AssistantValue {
  if (["recruitment.interview.create", "recruitment.interview.update"].includes(op.id) && fieldKey === "interviewerIds") {
    const parsed = parseStructuredAssistantValue(value);
    if (Array.isArray(parsed)) {
      const interviewers = parsed.flatMap(item => {
        const label = typeof item === "string"
          ? item.trim()
          : isAssistantRecord(item)
            ? String(item.displayName || item.fullName || item.name || item.label || "").trim()
            : "";
        return label ? [label] : [];
      });
      if (interviewers.length) return interviewers.join(", ");
    }
  }
  if (op.id === "student.learning-roadmap.create" && fieldKey === "steps") {
    const parsed = parseStructuredAssistantValue(value);
    if (!Array.isArray(parsed)) return value;
    return parsed.map((step: any, index: number) => {
      const order = Number.isInteger(Number(step?.order)) && Number(step.order) > 0 ? Number(step.order) : index + 1;
      const course = typeof step?.courseId === "string" && step.courseId.trim() ? step.courseId.trim() : "Chưa chọn khóa học";
      const details = [`Chặng ${order}: ${course}`];
      if (step?.minClassSize !== undefined && Number.isFinite(Number(step.minClassSize))) details.push(`Sĩ số tối thiểu: ${step.minClassSize}`);
      if (step?.maxClassSize !== undefined && Number.isFinite(Number(step.maxClassSize))) details.push(`Sĩ số tối đa: ${Number(step.maxClassSize) === 0 ? "Không giới hạn" : step.maxClassSize}`);
      const policy = isAssistantRecord(step?.eligibilityPolicy) ? step.eligibilityPolicy : {};
      const thresholds = [
        ["Chuyên cần", policy.minAttendanceRate],
        ["Bài tập", policy.minAssignmentRate],
        ["Mini test", policy.minMiniTestRate],
        ["Điểm thi", policy.minExamRate],
      ].filter(([, rate]) => rate !== undefined && rate !== null && Number.isFinite(Number(rate)))
        .map(([label, rate]) => `${label}: ${rate}%`);
      if (thresholds.length) details.push(`Điều kiện: ${thresholds.join(", ")}`);
      return details.join(" · ");
    }).join("\n");
  }
  if (["hr.workflow.create", "hr.workflow.update"].includes(op.id) && fieldKey === "steps") {
    const parsed = parseStructuredAssistantValue(value);
    if (!Array.isArray(parsed)) return value;
    return parsed.map((step: any, index: number) => [
      `${index + 1}. ${String(step?.title || "Bước chưa có tên")}`,
      typeof step?.description === "string" && step.description.trim() ? step.description.trim() : "",
      typeof step?.estDays === "number" ? `${step.estDays} ngày dự kiến` : "",
      typeof step?.deliverable === "string" && step.deliverable.trim() ? `Bàn giao: ${step.deliverable.trim()}` : "",
      typeof step?.note === "string" && step.note.trim() ? `Ghi chú: ${step.note.trim()}` : "",
    ].filter(Boolean).join(" · ")).join("\n");
  }
  if (!op.id.startsWith("training.") || !["lessons", "quizzes"].includes(fieldKey)) return value;
  const parsed = parseStructuredAssistantValue(value);
  if (!Array.isArray(parsed)) return value;
  if (fieldKey === "lessons") return parsed.length ? `${parsed.length} bài giảng` : "Chưa thêm bài giảng";
  return parsed.length ? `${parsed.length} câu trắc nghiệm` : "Chưa thêm câu hỏi trắc nghiệm";
}
function trainingContentFormFromValues(values: Record<string, unknown>): AssistantTrainingContentForm {
  const parseArray = (key: string) => {
    const parsed = parseStructuredAssistantValue(values[key]);
    return Array.isArray(parsed) ? parsed : [];
  };
  const lessonTypes = new Set(["youtube", "document", "other", "text", "video"]);
  const lessons = parseArray("lessons").flatMap(value => {
    if (!isAssistantRecord(value)) return [];
    const type = String(value.type || "text");
    return [{
      title: String(value.title || ""),
      type: (lessonTypes.has(type) ? type : "text") as AssistantTrainingContentForm["lessons"][number]["type"],
      ...(typeof value.url === "string" ? { url: value.url } : {}),
      ...(typeof value.content === "string" ? { content: value.content } : {}),
      ...(typeof value.fileName === "string" ? { fileName: value.fileName } : {}),
      ...(typeof value.uploadToken === "string" ? { uploadToken: value.uploadToken } : {}),
    }];
  });
  const quizzes = parseArray("quizzes").flatMap(value => {
    if (!isAssistantRecord(value)) return [];
    return [{
      question: String(value.question || ""),
      options: Array.isArray(value.options) ? value.options.map(option => String(option || "")) : [],
      correctOptionIndex: Number.isSafeInteger(value.correctOptionIndex) ? Number(value.correctOptionIndex) : -1,
    }];
  });
  return { lessons, quizzes };
}
function quotationAcceptanceFormFromValues(values: Record<string, unknown>): AssistantQuotationAcceptanceForm | undefined {
  const contract = parseStructuredAssistantValue(values.__assistantQuotationAcceptanceContract);
  if (!isAssistantRecord(contract) || !Array.isArray(contract.lines) || !contract.lines.length) return undefined;
  const priorLines = parseStructuredAssistantValue(values.lines);
  const priorByIndex = new Map<number, Record<string, unknown>>();
  if (Array.isArray(priorLines)) for (const value of priorLines) {
    if (isAssistantRecord(value) && Number.isInteger(value.lineIndex)) priorByIndex.set(Number(value.lineIndex), value);
  }
  const lines = contract.lines.flatMap((value, lineIndex) => {
    if (!isAssistantRecord(value)) return [];
    const name = typeof value.name === "string" ? value.name.trim().slice(0, 250) : "";
    const unit = typeof value.unit === "string" ? value.unit.trim().slice(0, 50) : "";
    const contractQuantity = Number(value.quantity);
    if (!name || !Number.isFinite(contractQuantity) || contractQuantity < 0) return [];
    const prior = priorByIndex.get(lineIndex);
    return [{
      lineIndex,
      name,
      ...(typeof value.sku === "string" && value.sku.trim() ? { sku: value.sku.trim().slice(0, 100) } : {}),
      ...(typeof value.description === "string" && value.description.trim() ? { description: value.description.trim().slice(0, 500) } : {}),
      unit,
      contractQuantity,
      ...(typeof prior?.acceptedQuantity === "number" ? { acceptedQuantity: prior.acceptedQuantity } : {}),
      ...(typeof prior?.acceptedDetails === "string" ? { acceptedDetails: prior.acceptedDetails.slice(0, 1000) } : {}),
    }];
  });
  if (lines.length !== contract.lines.length) return undefined;
  return { contractNumber: String(contract.contractNumber || "").slice(0, 100), lines };
}
function acceptanceLineEdit(text: string, values: Record<string, unknown>) {
  const match = normalizeAssistantText(text).match(/^(so luong|khoi luong|ghi chu|thong tin nghiem thu)(?: nghiem thu)?(?: cua)?\s+(.+?)\s+(?:thanh|con|len|xuong)\s+(.+)$/);
  if (!match) return;
  const form = quotationAcceptanceFormFromValues(values);
  if (!form) return;
  const target = match[2];
  const names = [target, target.replace(/^(?:san pham|mat hang|ma sku|sku)\s+/, "")];
  const exact = form.lines.filter(line => [line.name, line.sku].some(label => label && names.includes(normalizeAssistantText(label))));
  const candidates = exact.length ? exact : form.lines.filter(line => names.some(name => ` ${normalizeAssistantText(line.name)} `.includes(` ${name} `)));
  if (candidates.length !== 1) return { form, message: "Bạn gửi tên đầy đủ hoặc mã SKU của một dòng trong bảng để mình sửa đúng sản phẩm nhé." };
  const line = candidates[0];
  const isQuantity = ["so luong", "khoi luong"].includes(match[1]);
  const quantity = Number(match[3].replace(/ (?:nhe|di)$/u, "").replace(",", "."));
  if (isQuantity && (!Number.isFinite(quantity) || quantity < 0 || quantity > line.contractQuantity)) {
    return { form, message: `Số lượng nghiệm thu của ${line.name} phải từ 0 đến ${line.contractQuantity} ${line.unit}. Bạn muốn nhập bao nhiêu?` };
  }
  const details = text.match(/\s+(?:thành|thanh|còn|con|lên|len|xuống|xuong)\s+(.+)$/iu)?.[1];
  const lines = form.lines.map(({ lineIndex, acceptedQuantity, acceptedDetails }) => ({
    lineIndex, acceptedQuantity: isQuantity && lineIndex === line.lineIndex ? quantity : acceptedQuantity,
    acceptedDetails: !isQuantity && lineIndex === line.lineIndex ? details : acceptedDetails,
  }));
  if (!lines.some(item => Number(item.acceptedQuantity) > 0)) return { form, message: "Cần ít nhất một sản phẩm có số lượng nghiệm thu lớn hơn 0." };
  return { form, lines };
}
function quotationPreviewEdit(text: string, resolved: Record<string, unknown>, op: AssistantOperation, previousReply: string) {
  const acceptance = op.id === "quotation.acceptance.create";
  const contract = op.id === "quotation.contract.create";
  if (contract) {
    const shorthand = normalizeAssistantText(text).replace(/[.!]+$/, "").replace(/\s+(?:nhe|nha|giup minh|giup toi)$/, "");
    const address = text.trim().match(/^(?:đổi|doi|sửa|sua)\s+(?:địa chỉ|dia chi)\s+(?:sang|thành|thanh)\s+([^,;?!]+?)(?:[,;]\s*(?:các mục khác giữ nguyên|cac muc khac giu nguyen))?[.!]?$/iu);
    if (address) return { message: `Địa chỉ “${address[1]}” dùng cho khách hàng, bên bán hay công trình?` };
    const pendingAddress = previousReply.match(/^Địa chỉ “([^”]+)” dùng cho khách hàng, bên bán hay công trình\?$/u)?.[1];
    if (pendingAddress) {
      const key = ({ "khach hang": "customerAddress", "ben ban": "companyAddress", "cong trinh": "projectAddress" } as Record<string, string>)[shorthand.replace(/^dia chi /, "")];
      if (key) return { changes: { [key]: pendingAddress } };
    }
    const deposit = shorthand.match(/^(?:cho |lay )?(?:tien (?:dat )?)?coc\s+(?:la |con |len |xuong )?(.+)$/);
    const signingDate = shorthand.match(/^(?:doi|lui|chuyen)\s+(?:ngay|lich)\s+ky\s+(?:sang|den|ve)\s+(?:ngay\s+)?(\d{1,2}[/.-]\d{1,2}[/.-]\d{4}|hom nay)$/);
    if (deposit && contractDepositFromText(deposit[1]) !== undefined) text = `Đổi tiền cọc thành ${deposit[1]}`;
    if (signingDate) text = `Đổi ngày ký sang ${signingDate[1]}`;
    const signer = text.trim().match(/^cho\s+([\p{L}\p{M} .'-]{1,100}?)\s+k[ýy]\s+thay(?:\s+(?:nhé|nhe|nha))?[.!]?$/iu);
    if (signer && !/\b(?:ben ban|ben mua|khach hang)\b/.test(shorthand)) {
      return { message: `Bạn muốn “${signer[1].trim()}” ký thay bên khách hàng hay bên bán?` };
    }
    const namedSigner = previousReply.match(/^Bạn muốn “([^”]+)” ký thay bên khách hàng hay bên bán\?$/u)?.[1];
    if (namedSigner) {
      if (/^(?:ben )?(?:khach(?: hang)?|mua)$/.test(shorthand)) return { changes: { customerRepresentative: namedSigner } };
      if (/^(?:ben )?ban$/.test(shorthand)) return { changes: { companyRepresentative: namedSigner } };
    }
  }
  if (!/^(?:sua|doi|chinh|cap nhat)\s/.test(normalizeAssistantText(text)) || /[?？]/u.test(text)) return;
  if (/\b(?:a thoi|y (?:toi|minh) la|dung doi|khoan da|thay vi|neu|co duoc khong)\b/.test(normalizeAssistantText(text))) return;
  const changes: Record<string, unknown> = {};
  const aliases: Record<string, string[]> = acceptance ? {
    location: ["địa điểm"], result: ["kết quả"], notes: ["ghi chú"], handoverDetails: ["hồ sơ bàn giao"],
    paymentDueDays: ["hạn thanh toán"], contractId: ["hợp đồng"], templateId: ["mẫu"],
  } : contract ? {
    ...pendingAnswerFieldAliases, quoteId: ["dự toán", "dự toán nguồn"], templateId: ["mẫu"],
    depositAmount: ["đặt cọc", "tiền cọc"], deliveryTerms: ["tiến độ"],
  } : { customerName: ["tên khách", "khách hàng"], templateId: ["mẫu"] };
  const editable = op.fields.filter(f => f.key !== "targetBranch" && !f.options?.length &&
    ["text", "email", "date", "reference", "number"].includes(f.type));
  const labels = editable.flatMap(f => [f.label, ...(aliases[f.key] || [])]);
  if (acceptance) labels.push("số lượng", "khối lượng", "ghi chú", "thông tin nghiệm thu");
  const nextField = labels.flatMap(label => [label, normalizeAssistantText(label)])
    .map(label => label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  const separator = new RegExp(`(?:[,;]\\s*|\\s+(?:và|va)\\s+)(?=(?:(?:sửa|sua|đổi|doi|chỉnh|chinh|cập nhật|cap nhat)\\s+)?(?:${nextField})\\s+)`, "iu");
  const clauses = text.trim().replace(/[.!]$/, "").split(separator);
  for (const clause of clauses) {
    const request = clause.trim().replace(/^(?:sửa|sua|đổi|doi|chỉnh|chinh|cập nhật|cap nhat)\s+/iu, "");
    const assignment = Array.from(request.matchAll(/\s+(?:thành|thanh|sang|là|la)\s+/giu), separator => {
      const label = normalizeAssistantText(request.slice(0, separator.index));
      const field = editable.find(f =>
        [f.label, ...(aliases[f.key] || [])].some(name => normalizeAssistantText(name) === label));
      return { field, raw: request.slice(separator.index + separator[0].length).trim() };
    }).find(item => item.field && item.raw);
    if (assignment?.field) {
      const field = assignment.field;
      let value = assignment.raw;
      if (/(?:[,;]|\b(?:va|roi|nhung)\b)\s*(?:sua|doi|chinh|them|xoa|bo|tao|ky|xuat|xac nhan|cap nhat)\s/.test(normalizeAssistantText(value))) return;
      if (field.type === "date" && normalizeAssistantText(value) === "hom nay") value = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date());
      if (field.type === "date") value = value.replace(/^(?:ngày |ngay )?(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})$/iu,
        (_, d: string, m: string, y: string) => `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`);
      if (field.key === "paymentDueDays") value = value.replace(/\s+(?:ngày|ngay)$/iu, "");
      if (field.key === "depositAmount") {
        const amount = contractDepositFromText(value);
        if (amount === undefined) return;
        changes[field.key] = amount;
      } else if (field.type === "number") {
        if (!/^-?\d+(?:[.,]\d+)?$/.test(value)) return;
        changes[field.key] = Number(value.replace(",", "."));
      } else changes[field.key] = value;
      continue;
    }
    if (!acceptance) return;
    const edited = acceptanceLineEdit(request, { ...resolved, ...changes });
    if (!edited) return;
    if (edited.message) return { message: edited.message };
    changes.lines = JSON.stringify(edited.lines);
  }
  return { changes };
}
function quotationAcceptanceFinancialDetails(values: Record<string, unknown>) {
  const contract = parseStructuredAssistantValue(values.__assistantQuotationAcceptanceContract);
  if (!isAssistantRecord(contract)) return [];
  const currency = typeof contract.currency === "string" ? contract.currency : "";
  const formatAmount = (value: unknown) => typeof value === "number" && Number.isFinite(value)
    ? `${new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 }).format(value)}${currency ? ` ${currency}` : ""}`
    : "";
  const settlementAmount = formatAmount(contract.total);
  const amountPaid = formatAmount(typeof contract.depositAmount === "number" ? contract.depositAmount : 0);
  return [
    ...(settlementAmount ? [{ label: "Giá trị quyết toán theo hợp đồng", value: settlementAmount }] : []),
    ...(amountPaid ? [{ label: "Số tiền đã thanh toán theo hợp đồng", value: amountPaid }] : []),
  ];
}
function assistantChoiceOptions(op: AssistantOperation, field: AssistantField, values: string[]) {
  return values.map(value => ({ value, label: assistantOptionLabel(op, field, value) }));
}
function receiptProductSearchFromIntent(intent: string) {
  const namedModel = intent.match(/\b(?:iPhone\s+\d+(?:\s+Pro(?:\s+Max)?|\s+Plus|\s+Mini)?|(?:Samsung\s+)?Galaxy\s+Ultra|Redmi\s+Note\s+\d+|Huawei\s+Honor\s+\d+)\b/iu)?.[0]?.trim();
  if (namedModel) return namedModel;
  const productCue = intent.match(/(?:dòng(?:\s+máy)?|máy|sản phẩm|mặt hàng)\s+(.+?)(?=\s+(?:từ|vào|sang|theo|giá|số lượng|nhà cung cấp|kho nhập)|[?.!,;]|$)/iu)?.[1]?.trim();
  if (productCue && !/^(?:nào|nào khác|sản phẩm|dòng|máy)$/iu.test(productCue)) return productCue;
  const match = intent.trim().match(/^(?:(?:tạo\s+(?:(?:yêu cầu|phiếu)\s+)?nhập\s+kho)|(?:lập\s+phiếu\s+nhập\s+kho)|(?:nhập\s+(?:hàng|kho)))(?:\s+cho)?(?:\s+(?:sản phẩm|mặt hàng))?(?:\s+(.+))?$/iu);
  return match?.[1]?.replace(/\s+(?:số lượng|sl|giá nhập|đơn giá|kho nhập|nhà cung cấp)\b.*$/iu, "").trim() || "";
}
const INVENTORY_RESOURCE_FIELD_KINDS: Readonly<Record<string, string>> = {
  parentCode: "categories",
  baseUnitCode: "units",
  unitCode: "attributes",
};
export async function missingReferencePrompts(
  req: AuthenticatedRequest,
  op: AssistantOperation,
  workflow: AssistantWorkflow,
  values: Record<string, AssistantValue>,
  intent: string,
  skipped: Set<string>,
  suggestOptions: typeof suggestReferenceOptions = suggestReferenceOptions,
  unresolvedReferenceKeys: ReadonlySet<string> = new Set(),
) {
  const prompts: string[] = [];
  const textPrompts: string[] = [];
  const referenceSelections: AssistantReferenceSelection[] = [];
  const optionSelectionKeys = new Set<string>();
  const awaitingOptional: string[] = [];
  const awaitingLabels: Record<string, string> = {};
  if (op.module === "healthcare" && !values.targetBranch) {
    const branchField = op.fields.find(field => field.key === "targetBranch")!;
    let options: string[] = [];
    try { options = await suggestOptions(req, op, branchField, values); } catch { /* Keep unreadable branches out of suggestions. */ }
    const prompt = options.length ? "Bạn chọn chi nhánh y tế để tiếp tục nhé." : "Mình cần tên chi nhánh y tế để tiếp tục. Bạn kiểm tra quyền xem chi nhánh nếu chưa có lựa chọn nhé.";
    return { prompts: [prompt], textPrompts: options.length ? [] : [prompt], awaitingOptional, awaitingLabels,
      referenceSelections: options.length ? [{ key: branchField.key, label: branchField.label, required: true, multiple: false, options: options.map(value => ({ label: value, value })) }] : [] };
  }
  const missingRequiredDetailReference = op.method === "GET" && op.fields.some(field => {
    if (field.source !== "path" || !field.reference || values[field.key] !== undefined || unresolvedReferenceKeys.has(field.key)) return false;
    const configured = workflow.fields.find(candidate => candidate.key === field.key);
    return Boolean(field.required || field.systemRequired || configured?.required);
  });
  if (missingRequiredDetailReference && !["student.batch.detail", "payroll.run.complaints.list"].includes(op.id)) {
    const missingPathFields = op.fields.filter(field => {
      if (field.source !== "path" || !field.reference || values[field.key] !== undefined || unresolvedReferenceKeys.has(field.key)) return false;
      const configured = workflow.fields.find(candidate => candidate.key === field.key);
      return Boolean(field.required || field.systemRequired || configured?.required);
    });
    const identityPrompts = missingPathFields.map(field => `Mình cần ${field.label} để tra cứu. Bạn gửi giúp mình nhé.`);
    return {
      prompts: identityPrompts,
      textPrompts: identityPrompts,
      referenceSelections,
      awaitingOptional,
      awaitingLabels,
    };
  }
  const isCreate = op.method === "POST" && !op.readOnly;
  const isCatalogProductCreate = isCreate && op.path === "/inventory/catalog/products";
  const branchlessCommissionMutation = String(op.path || "").startsWith("/partners/commission-levels")
    && ["POST", "PATCH", "DELETE"].includes(op.method)
    && ["admin", "manager"].includes(String(req.user?.role || ""))
    && !String(req.user?.branchId || "").trim();
  const commissionBranchField = branchlessCommissionMutation
    ? op.fields.find(field => field.reference === "branch.list" && field.source === "query" && field.apiKey === "branchId")
    : undefined;
  if (commissionBranchField && values[commissionBranchField.key] === undefined) {
    let options: string[] = [];
    try { options = await suggestOptions(req, op, commissionBranchField, values); } catch { /* Do not expose branches outside the caller's permission scope. */ }
    return {
      prompts: [options.length
        ? `Bạn chọn giúp mình ${commissionBranchField.label}: ${options.join("; ")}.`
        : `Mình chưa tìm thấy lựa chọn khả dụng cho ${commissionBranchField.label}. Bạn kiểm tra lại giúp mình nhé.`],
      textPrompts: options.length ? [] : [`Mình chưa tìm thấy lựa chọn khả dụng cho ${commissionBranchField.label}. Bạn kiểm tra lại giúp mình nhé.`],
      referenceSelections: options.length ? [{ key: commissionBranchField.key, label: commissionBranchField.label, required: true, multiple: false, options: assistantChoiceOptions(op, commissionBranchField, options) }] : [],
      awaitingOptional: [],
      awaitingLabels: {},
    };
  }
  const conditionApplies = (field: AssistantField) => {
    const condition = field.requiredWhen;
    if (!condition) return false;
    const candidate = values[condition.field];
    if (condition.present) return candidate !== undefined && candidate !== null && String(candidate).trim() !== "";
    if (condition.equals === undefined) return false;
    return (Array.isArray(condition.equals) ? condition.equals : [condition.equals]).some(value => value === candidate);
  };
  for (const field of op.fields) {
    if (!isAssistantFieldApplicable(workflow, field)) continue;
    if (op.id === "quotation.contract.create" && field.key !== "quoteId" && isBlank(values.quoteId)) continue;
    if (op.id === "retail.coupon.create" && field.apiKey === "customerId" && values.targetType !== "specific_customer") continue;
    if (op.path === "/inventory/catalog/resources/:kind") {
      const applicableKind = INVENTORY_RESOURCE_FIELD_KINDS[field.apiKey || field.key];
      const resourceKind = op.fixedPathValues?.kind ?? values.path_kind;
      if (applicableKind && resourceKind !== applicableKind) continue;
    }
    if (isCatalogProductCreate && field.apiKey === "baseUnitCode" && values[field.key] === undefined) continue;
    if (!field.reference || (values[field.key] !== undefined && !unresolvedReferenceKeys.has(field.key)) || skipped.has(field.key)) continue;
    if (field.referenceParentKey && isBlank(values[field.referenceParentKey])) continue;
    if (field.alternativeField && !isBlank(values[field.alternativeField]) && isBlank(values[field.key])) continue;
    const configured = workflow.fields.find(item => item.key === field.key);
    const replacementTemplate = op.module === "quotation" && op.id.endsWith(".clone") && field.key === "templateId";
    if (replacementTemplate && !unresolvedReferenceKeys.has(field.key) && !configured?.required) continue;
    const required = Boolean(replacementTemplate || field.systemRequired || configured?.required || conditionApplies(field));
    const healthcareRelationships: Record<string, RegExp> = {
      doctorId: /\bbac si\b/, roomId: /\bphong(?: kham)?\b/, serviceId: /\bdich vu\b/,
      assigneeId: /\b(?:nhan vien|nguoi phu trach|dieu duong|giao cho|phan cong)\b/,
    };
    const relationRequested = op.module === "healthcare" && ["PATCH", "PUT"].includes(op.method) && field.source === "body"
      ? Boolean(healthcareRelationships[field.apiKey || field.key]?.test(normalizeAssistantText(intent)))
      : relationMentioned(intent, field);
    const mustResolve = required || relationChangeRequested(intent, field);
    const shouldPrompt = required || isCreate || (["PATCH", "PUT"].includes(op.method) && relationRequested);
    if (!shouldPrompt) continue;
    let options: string[] = [];
    let lookupFailed = false;
    const referenceValues = unresolvedReferenceKeys.has(field.key) && values[field.key] !== undefined
      ? { ...values, [referenceSearchKey(field.key)]: String(values[field.key]) }
      : values;
    try { options = await suggestOptions(req, op, field, referenceValues); } catch (error) { if(op.id === "inventory.transfer.create") console.log("transfer reference error",field.key,error); lookupFailed = true; /* permission or endpoint failures do not expose another scope */ }
    if (!mustResolve && options.length === 0) continue;
    if (!mustResolve) { awaitingOptional.push(field.key); awaitingLabels[field.key] = field.label; }
    const skipHint = mustResolve ? ""
      : op.path === "/inventory/catalog/resources/:kind" && field.apiKey === "parentCode"
        ? " Nếu muốn tạo mục gốc, bạn có thể nói “bỏ qua thư mục cha”."
        : ` Nếu chưa muốn chọn, bạn có thể nói “bỏ qua ${field.label.toLocaleLowerCase("vi")}”.`;
    const prompt = options.length
      ? op.module === "student"
        ? `Bạn chọn giúp mình ${field.label} trong danh sách bên dưới.${skipHint}`
        : `Bạn chọn giúp mình ${field.label}: ${options.join("; ")}.${skipHint}`
      : unavailableReferencePrompt(op, field, field.label, skipHint, lookupFailed);
    prompts.push(prompt);
    if (options.length) referenceSelections.push({ key: field.key, label: field.label, required: mustResolve, multiple: false, options: assistantChoiceOptions(op, field, options) });
    else textPrompts.push(prompt);
  }

  for (const field of op.fields) {
    if (!isAssistantFieldApplicable(workflow, field)) continue;
    const currentValue = values[field.key];
    const currentOptionIsValid = currentValue !== undefined && field.options?.some(option => String(option) === String(currentValue));
    const hasInvalidProvidedOption = currentValue !== undefined && !isBlank(currentValue);
    if (!field.options?.length || field.reference || currentOptionIsValid || skipped.has(field.key)) continue;
    const configured = workflow.fields.find(item => item.key === field.key);
    const required = Boolean(field.systemRequired || configured?.required || conditionApplies(field));
    if (!required && !hasInvalidProvidedOption) continue;
    referenceSelections.push({ key: field.key, label: field.label, required: true, multiple: false, options: assistantChoiceOptions(op, field, field.options) });
    optionSelectionKeys.add(field.key);
    prompts.push(`${field.label}: cần chọn một giá trị trong danh sách.`);
  }

  const isLaborPartnerPolicyCreate = op.method === "POST" && op.path === "/worker-management/partners/policies";
  const readPolicyEnabled = (key: "official" | "seasonal") => {
    const value = parseStructuredAssistantValue(values[key]);
    return isAssistantRecord(value) && typeof value.enabled === "boolean" ? value.enabled : undefined;
  };
  const shouldSelectLaborPolicyType = isLaborPartnerPolicyCreate
    && readPolicyEnabled("official") === undefined
    && readPolicyEnabled("seasonal") === undefined;
  if (shouldSelectLaborPolicyType) {
    referenceSelections.push({
      key: "laborPolicyTypes",
      label: "Loại lao động áp dụng",
      required: true,
      multiple: false,
      options: [
        { value: "official", label: "Lao động chính thức" },
        { value: "seasonal", label: "Lao động thời vụ" },
      ],
    });
    prompts.push("Chọn một loại lao động áp dụng cho chính sách.");
  }

  if (usesProductSelection(op.id) && isBlank(values.items) && isBlank(values.sourceRequirements)) {
    if (values.__assistantQuotationMode === "manual") {
      const referenceField: AssistantField = { key: "items", label: op.id === "quotation.estimate.direct" ? "Sản phẩm dự toán" : "Sản phẩm khách hàng cần báo giá", type: "reference", reference: "quotation.catalog.list" };
      let options: string[] = [];
      let lookupFailed = false;
      try { options = await suggestOptions(req, op, referenceField, values); } catch { lookupFailed = true; }
      if (!options.length && op.id === "quotation.estimate.direct") {
        const message = lookupFailed
          ? "Mình chưa tải được bảng giá. Bạn nhắn “tải lại sản phẩm” để thử lại nhé."
          : "Chưa có sản phẩm còn hiệu lực trong bảng giá. Bạn có thể gửi tệp hoặc thêm sản phẩm vào bảng giá rồi nhắn “tải lại sản phẩm”.";
        prompts.push(message);
        textPrompts.push(message);
      }
      if (options.length) {
        prompts.push(`Bạn chọn giúp mình ${referenceField.label} từ bảng giá: ${options.join("; ")}. Có thể chọn một hoặc nhiều sản phẩm.`);
        referenceSelections.push({ quotationProducts: true, hideProductQuantity: op.id === "quotation.customer-quote.create", key: "items", label: referenceField.label, required: true, multiple: true, options: assistantChoiceOptions(op, referenceField, options) });
      }
    } else if (values.__assistantQuotationMode !== "ai" && values.__assistantQuotationMode !== "file") {
      referenceSelections.push({
        key: "customerQuoteMode",
        label: op.id === "quotation.estimate.direct" ? "Cách chọn sản phẩm dự toán" : "Cách chọn sản phẩm báo giá",
        required: true,
        multiple: false,
        options: [
          { value: "manual", label: "Tự chọn sản phẩm từ bảng giá", aliases: ["tự chọn", "tự chọn sản phẩm", "chọn sản phẩm từ bảng giá", "sản phẩm từ bảng giá"] },
          { value: "ai", label: "Để AI gợi ý sản phẩm theo yêu cầu", aliases: ["AI gợi ý", "AI gợi ý sản phẩm", "để AI gợi ý", "gợi ý sản phẩm theo yêu cầu"] },
          { value: "file", label: "Gửi tệp để AI đọc sản phẩm", aliases: ["gửi file", "gửi tệp", "đọc file"] },
        ],
      });
      prompts.push("Chọn sản phẩm từ bảng giá, để AI gợi ý hoặc gửi tệp để AI đọc sản phẩm.");
    }
  }

  const nestedReferenceKey = (rootKey: string, path: string) => `${rootKey}${path}`;
  for (const field of op.fields) {
    if (!field.structure) continue;
    let data: unknown;
    if (values[field.key] === undefined && field.structure.type !== "array" && !["POST", "PATCH", "PUT"].includes(op.method)) continue;
    if (values[field.key] !== undefined) {
      if (typeof values[field.key] !== "string") continue;
      try { data = JSON.parse(String(values[field.key])); } catch { continue; }
    }
    if (op.id === "inventory.receipt.create" && field.key === "items" && (!Array.isArray(data) || data.length === 0)) data = [{}];
    const visit = async (
      shape: AssistantDataShape,
      node: unknown,
      path: string,
      displayPath: string[],
      currentObject?: Record<string, unknown>,
    ): Promise<void> => {
      const condition = shape.requiredWhen;
      const conditionValue = condition ? currentObject?.[condition.field] : undefined;
      const shapeConditionApplies = condition?.present
        ? conditionValue !== undefined && conditionValue !== null && !(typeof conditionValue === "string" && !conditionValue.trim())
        : condition?.equals !== undefined && (Array.isArray(condition.equals) ? condition.equals : [condition.equals]).some(value => value === conditionValue);
      const nodeIsBlank = node === undefined || node === null || (typeof node === "string" && !node.trim());
      if (condition && !shape.required && !shapeConditionApplies && nodeIsBlank) return;
      if (shape.reference) {
        const key = nestedReferenceKey(field.key, path);
        const unresolved = unresolvedReferenceKeys.has(key);
        if (node !== undefined && node !== null && String(node).trim() && !unresolved) return;
        if (usesProductSelection(op.id) && field.key === "items" && path.endsWith(".catalogItemId") && currentObject?.externalName) return;
        if (isCatalogProductCreate && field.key === "variant" && path === ".unitCode") return;
        if (skipped.has(key)) return;
        const parentValue = shape.referenceParentKey
          ? currentObject?.[shape.referenceParentKey] ?? values[shape.referenceParentKey]
          : undefined;
        const required = Boolean(shape.required || shapeConditionApplies);
        const referenceField: AssistantField = {
          key,
          label: shape.label || path.split(".").at(-1) || "Thông tin liên quan",
          type: "reference",
          reference: shape.reference,
          ...(shape.referenceValueKey ? { referenceValueKey: shape.referenceValueKey } : {}),
          ...(shape.referenceParentKey ? { referenceParentKey: shape.referenceParentKey } : {}),
          ...(shape.referenceContext ? { referenceContext: shape.referenceContext } : {}),
        };
        const relationRequested = relationMentioned(intent, referenceField);
        const mustResolve = required || relationChangeRequested(intent, referenceField);
        const isBulkOptionalNestedUnmentioned = (op.id === "student.bulk.create" || op.id === "student.bulk.preview")
          && !required
          && !unresolved
          && nodeIsBlank
          && (!relationRequested || (Array.isArray(data) && data.length > 1));
        const shouldPrompt = !isBulkOptionalNestedUnmentioned && (required || isCreate || (["PATCH", "PUT"].includes(op.method) && relationRequested));
        if (!shouldPrompt) return;
        if (shape.referenceParentKey && !shape.referenceParentOptional && (parentValue === undefined || parentValue === null || parentValue === "")) return;
        const label = [field.label, ...displayPath, shape.label || path.split(".").at(-1) || "Thông tin liên quan"].filter(Boolean).join(" · ");
        referenceField.label = label;
        let options: string[] = [];
        let lookupFailed = false;
        const receiptProductSearch = op.id === "inventory.receipt.create" && field.key === "items" && path.endsWith(".productId")
          ? receiptProductSearchFromIntent(intent)
          : "";
        try { options = await suggestOptions(req, op, referenceField, {
          ...values,
          ...(currentObject || {}),
          ...(unresolved && node !== undefined && node !== null && String(node).trim() ? { [referenceSearchKey(key)]: String(node) } : {}),
          ...(receiptProductSearch ? { [`__assistantReferenceSearch_${key}`]: receiptProductSearch } : {}),
          ...(shape.referenceParentKey && parentValue !== undefined ? { [shape.referenceParentKey]: parentValue as AssistantValue } : {}),
        } as Record<string, AssistantValue>); }
        catch { lookupFailed = true; /* permission or endpoint failures do not expose another scope */ }
        if (!mustResolve && options.length === 0) return;
        if (!mustResolve) { awaitingOptional.push(key); awaitingLabels[key] = label; }
        const skipHint = mustResolve ? "" : ` Nếu chưa muốn chọn, bạn có thể nói “bỏ qua ${shape.label || "trường liên kết"}”.`;
        const prompt = options.length
          ? op.module === "student"
            ? `Bạn chọn giúp mình ${label} trong danh sách bên dưới.${skipHint}`
            : `Bạn chọn giúp mình ${label}: ${options.join("; ")}.${skipHint}`
          : unavailableReferencePrompt(op, referenceField, label, skipHint, lookupFailed);
        prompts.push(prompt);
        if (options.length) referenceSelections.push({ key, label, required: mustResolve, multiple: false, options: assistantChoiceOptions(op, referenceField, options) });
        else textPrompts.push(prompt);
        return;
      }
      if (shape.type === "array" && shape.items?.options?.length && (!Array.isArray(node) || node.length === 0)) {
        const key = nestedReferenceKey(field.key, path);
        if (skipped.has(key)) return;
        const label = [field.label, ...displayPath, shape.label || field.label].filter(Boolean).join(" · ");
        const optionField: AssistantField = { key, label, type: "text", options: shape.items.options.map(String) };
        const required = Boolean(shape.required || shapeConditionApplies);
        const relationRequested = relationMentioned(intent, optionField);
        const mustResolve = required || relationChangeRequested(intent, optionField);
        const shouldPrompt = required || isCreate || (["PATCH", "PUT"].includes(op.method) && relationRequested);
        if (!shouldPrompt) return;
        if (!mustResolve) { awaitingOptional.push(key); awaitingLabels[key] = label; }
        const skipHint = mustResolve ? "" : ` Nếu chưa muốn chọn, bạn có thể nói “bỏ qua ${label.toLocaleLowerCase("vi")}”.`;
        referenceSelections.push({ key, label, required: mustResolve, multiple: true, options: assistantChoiceOptions(op, optionField, optionField.options || []) });
        optionSelectionKeys.add(key);
        prompts.push(`${label}: chọn một hoặc nhiều mục trong danh sách bên dưới.${skipHint}`);
        return;
      }
      if (shape.options?.length) {
        const currentOptionIsValid = node !== undefined && node !== null && shape.options.some(option => String(option) === String(node));
        const hasInvalidProvidedOption = node !== undefined && node !== null && String(node).trim() !== "";
        if (currentOptionIsValid) return;
        if (!shape.required && !shapeConditionApplies && !hasInvalidProvidedOption) return;
        const key = nestedReferenceKey(field.key, path);
        if (skipped.has(key)) return;
        const label = [field.label, ...displayPath].filter(Boolean).join(" · ");
        const optionField: AssistantField = { key, label, type: "text", options: shape.options.map(String) };
        referenceSelections.push({
          key,
          label,
          required: true,
          multiple: false,
          options: assistantChoiceOptions(op, optionField, optionField.options || []),
        });
        optionSelectionKeys.add(key);
        prompts.push(`${label}: cần chọn một giá trị trong danh sách.`);
        return;
      }
      if (shape.type === "array") {
        if (op.id === "student.learning-roadmap.create" && field.key === "steps" && (!Array.isArray(node) || node.length === 0)) {
          const key = "roadmapStepCount";
          if (skipped.has(key)) return;
          const label = "Số chặng của lộ trình";
          const options = Array.from({ length: 30 }, (_, index) => ({ value: String(index + 1), label: `${index + 1} chặng` }));
          referenceSelections.push({ key, label, required: true, multiple: false, options });
          optionSelectionKeys.add(key);
          prompts.push("Bạn chọn số chặng cho lộ trình trong danh sách bên dưới nhé. Sau đó mình sẽ hiện khóa học để bạn chọn riêng cho từng chặng.");
          return;
        }
        if ((!Array.isArray(node) || node.length === 0) && shape.items?.reference) {
          const itemShape = shape.items;
          const normalizedPath = path.replace(/^\./, "");
          const key = normalizedPath ? nestedReferenceKey(field.key, `.${normalizedPath}`) : field.key;
          if (skipped.has(key) || skipped.has(`${key}[]`)) return;
          const referenceField: AssistantField = {
            key,
            label: itemShape.label || field.label,
            type: "reference",
            reference: itemShape.reference,
            ...(itemShape.referenceValueKey ? { referenceValueKey: itemShape.referenceValueKey } : {}),
            ...(itemShape.referenceParentKey ? { referenceParentKey: itemShape.referenceParentKey } : {}),
            ...(itemShape.referenceContext ? { referenceContext: itemShape.referenceContext } : {}),
          };
          const configured = workflow.fields.find(candidate => candidate.key === field.key);
          // An item is required only inside a supplied array; it does not make
          // an omitted optional relationship mandatory on a partial update.
          const required = Boolean(field.systemRequired || field.required || configured?.required || shape.required || conditionApplies(field));
          const relationRequested = relationMentioned(intent, referenceField);
          const mustResolve = required || relationChangeRequested(intent, referenceField);
          const shouldPrompt = required || isCreate || (["PATCH", "PUT"].includes(op.method) && relationRequested);
          if (!shouldPrompt) return;
          const parentValue = itemShape.referenceParentKey
            ? currentObject?.[itemShape.referenceParentKey] ?? values[itemShape.referenceParentKey]
            : undefined;
          if (itemShape.referenceParentKey && !itemShape.referenceParentOptional
            && (parentValue === undefined || parentValue === null || parentValue === "")) return;
          const context = displayPath.length ? ` (${displayPath.join(" · ").toLocaleLowerCase("vi")} trong ${field.label})` : "";
          const label = `${itemShape.label}${context}`;
          referenceField.label = label;
          let options: string[] = [];
          let lookupFailed = false;
          try { options = await suggestOptions(req, op, referenceField, {
            ...values,
            ...(currentObject || {}),
            ...(itemShape.referenceParentKey && parentValue !== undefined ? { [itemShape.referenceParentKey]: parentValue as AssistantValue } : {}),
          } as Record<string, AssistantValue>); }
          catch { lookupFailed = true; /* do not expose records outside the granted scope */ }
          if (!mustResolve && options.length === 0) return;
          if (!mustResolve) { awaitingOptional.push(key); awaitingLabels[key] = label; }
          const skipHint = mustResolve ? "" : ` Nếu chưa muốn chọn, bạn có thể nói “bỏ qua ${itemShape.label || field.label}”.`;
          const prompt = options.length
            ? op.module === "student"
              ? `Bạn chọn giúp mình ${label} trong danh sách bên dưới.${skipHint}`
              : `Bạn chọn giúp mình ${itemShape.label}: ${options.join("; ")}${context}. Có thể chọn một hoặc nhiều tên.${skipHint}`
            : unavailableReferencePrompt(op, referenceField, label, skipHint, lookupFailed);
          prompts.push(prompt);
          if (options.length) referenceSelections.push({ key, label, required: mustResolve, multiple: true, options: assistantChoiceOptions(op, referenceField, options) });
          else textPrompts.push(prompt);
          return;
        }
        if (!Array.isArray(node)) return;
        for (let index = 0; index < node.length; index++) {
          const itemLabel = op.id === "student.learning-roadmap.create" && field.key === "steps" ? `Chặng ${index + 1}` : `Mục ${index + 1}`;
          await visit(shape.items || { type: "unknown" }, node[index], `${path}[${index + 1}]`, [...displayPath, itemLabel], currentObject);
        }
        return;
      }
      if (shape.type !== "object") return;
      if (node !== undefined && node !== null && (typeof node !== "object" || Array.isArray(node))) return;
      const record = (node || {}) as Record<string, unknown>;
      for (const [key, childShape] of Object.entries(shape.keys || {})) {
        const childPath = `${path}.${key}`;
        if (shouldSelectLaborPolicyType && ["official.enabled", "seasonal.enabled"].includes(`${field.key}${childPath}`)) continue;
        const childDisplay = [...displayPath, childShape.label || key];
        if (childShape.reference) await visit(childShape, record[key], childPath, displayPath, record);
        else if (childShape.type === "object" || childShape.type === "array" || childShape.options?.length) await visit(childShape, record[key], childPath, childDisplay, record);
      }
    };
    await visit(field.structure, data, "", [], undefined);
  }
  return { prompts, textPrompts, referenceSelections, awaitingOptional, awaitingLabels, optionSelectionKeys };
}
export function skippedReferenceTargets(text: string, operation: AssistantOperation, awaitingKeys: string[], awaitingLabels: Record<string, string> = {}) {
  if (!awaitingKeys.length || !isSkippingReference(text)) return [];
  const normalized = normalizeAssistantText(text);
  const matched = awaitingKeys.filter(key => {
    const field = operation.fields.find(item => item.key === key);
    const stopWords = new Set(["ten", "ma", "hoac", "va", "cua", "cho", "ho", "mot", "cac", "ban", "ghi"]);
    const tokens = [key, field?.apiKey || "", awaitingLabels[key] || field?.label || ""]
      .flatMap(value => normalizeAssistantText(value).split(/[^a-z0-9]+/))
      .filter(token => token.length >= 3 && !stopWords.has(token));
    return tokens.some(token => normalized.includes(token));
  });
  return matched.length ? matched : awaitingKeys;
}
function populatedNestedReferenceKeys(operation: AssistantOperation, values: Record<string, unknown>) {
  const populated = new Set<string>();
  const visit = (shape: AssistantDataShape, node: unknown, path: string): void => {
    if (shape.reference) {
      if (node !== undefined && node !== null && String(node).trim()) populated.add(`${path}`);
      return;
    }
    if (shape.type === "array" && Array.isArray(node)) {
      node.forEach((item, index) => visit(shape.items || { type: "unknown" }, item, `${path}[${index + 1}]`));
      return;
    }
    if (shape.type === "object" && node && typeof node === "object" && !Array.isArray(node)) {
      for (const [key, childShape] of Object.entries(shape.keys || {})) visit(childShape, (node as Record<string, unknown>)[key], `${path}.${key}`);
    }
  };
  for (const field of operation.fields) {
    if (!field.structure || typeof values[field.key] !== "string") continue;
    try { visit(field.structure, JSON.parse(String(values[field.key])), field.key); } catch { /* malformed structures are reported by normal validation */ }
  }
  return populated;
}
function applyReferenceSelection(provided: Record<string, unknown>, operation: AssistantOperation, selection: AssistantReferenceSelection, values: string[]) {
  if (operation.id === "student.learning-roadmap.create" && selection.key === "roadmapStepCount") {
    const count = Number(values[0]);
    if (values.length !== 1 || !Number.isInteger(count) || count < 1 || count > 30) {
      throw new AssistantError("Bạn chọn số chặng từ 1 đến 30 giúp mình nhé.");
    }
    provided.steps = JSON.stringify(Array.from({ length: count }, (_, index) => ({ id: `step-${index + 1}`, order: index + 1 })));
    return;
  }
  if (operation.method === "POST" && operation.path === "/worker-management/partners/policies" && selection.key === "laborPolicyTypes") {
    const allowedTypes = new Set(["official", "seasonal"]);
    if (values.length !== 1 || values.some(value => !allowedTypes.has(value))) throw new AssistantError("Bạn cần chọn đúng một loại lao động: chính thức hoặc thời vụ.");
    const selectedType = values[0];
    for (const type of ["official", "seasonal"] as const) {
      const parsed = parseStructuredAssistantValue(provided[type]);
      const current = isAssistantRecord(parsed) ? parsed : {};
      provided[type] = JSON.stringify({ ...current, enabled: selectedType === type });
    }
    return;
  }
  if (usesProductSelection(operation.id) && selection.key === "customerQuoteMode") {
    if (values.length !== 1 || !["manual", "ai", "file"].includes(values[0])) throw new AssistantError("Bạn chọn một cách lấy sản phẩm từ bảng giá, gợi ý AI hoặc tệp đính kèm.");
    provided.__assistantQuotationMode = values[0];
    return;
  }
  const field = operation.fields.find(candidate => selection.key === candidate.key
    || selection.key.startsWith(`${candidate.key}.`) || selection.key.startsWith(`${candidate.key}[`));
  if (!field) throw new AssistantError("Một lựa chọn không còn thuộc thao tác đang chờ. Bạn tải lại lựa chọn giúp mình nhé.");
  if (selection.key === field.key) {
    if ((usesProductSelection(operation.id) && field.key === "items") || (operation.id === "quotation.quote.update" && field.key === "additions")) provided[field.key] = JSON.stringify(values.map(catalogItemId => ({ catalogItemId })));
    else if (field.structure?.type === "array" && (field.structure.items?.reference || field.structure.items?.options)) provided[field.key] = JSON.stringify(values);
    else if (field.structure?.reference) provided[field.key] = values[0];
    else if (!field.structure) provided[field.key] = values[0];
    else throw new AssistantError(`Mình chưa thể áp dụng lựa chọn cho ${selection.label}.`);
    return;
  }
  let root: any = field.structure?.type === "array" ? [] : {};
  if (typeof provided[field.key] === "string" && String(provided[field.key]).trim()) {
    try { root = JSON.parse(String(provided[field.key])); }
    catch { throw new AssistantError(`Thông tin ${field.label} không còn đúng định dạng. Bạn gửi lại yêu cầu giúp mình nhé.`); }
  }
  const suffix = selection.key.slice(field.key.length);
  const tokens = [...suffix.matchAll(/(?:^|\.)([^.[\]]+)|\[(\d+)\]/g)].map(match => match[1] ?? { index: Number(match[2]) });
  if (!tokens.length) throw new AssistantError(`Mình chưa thể áp dụng lựa chọn cho ${selection.label}.`);
  let valueShape: AssistantDataShape | undefined = field.structure;
  for (const token of tokens) valueShape = typeof token === "object" ? valueShape?.items : valueShape?.keys?.[token];
  const selectedValue = (value: string): AssistantValue => valueShape?.type === "number" && Number.isFinite(Number(value))
    ? Number(value)
    : valueShape?.type === "boolean" && (value === "true" || value === "false")
      ? value === "true"
      : value;
  const mappedValues = values.map(selectedValue);
  let node = root;
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index];
    const isLast = index === tokens.length - 1;
    if (typeof token === "object") {
      if (!Array.isArray(node)) throw new AssistantError(`Thông tin ${selection.label} không còn đúng cấu trúc.`);
      const arrayIndex = Math.max(0, token.index - 1);
      if (isLast) node[arrayIndex] = selection.multiple ? mappedValues : mappedValues[0];
      else {
        if (node[arrayIndex] === undefined) node[arrayIndex] = typeof tokens[index + 1] === "object" ? [] : {};
        node = node[arrayIndex];
      }
    } else {
      if (!node || typeof node !== "object" || Array.isArray(node)) throw new AssistantError(`Thông tin ${selection.label} không còn đúng cấu trúc.`);
      if (isLast) node[token] = selection.multiple ? mappedValues : mappedValues[0];
      else {
        if (node[token] === undefined) node[token] = typeof tokens[index + 1] === "object" ? [] : {};
        node = node[token];
      }
    }
  }
  provided[field.key] = JSON.stringify(root);
}
function applyReferenceSelections(
  pending: PendingAction,
  operation: AssistantOperation,
  selections: Record<string, string[]>,
  skipKeys: string[],
  allowPartial = false,
) {
  const groups = new Map((pending.referenceSelections || []).map(group => [group.key, group]));
  const selectedKeys = Object.keys(selections);
  if (selectedKeys.some(key => !groups.has(key)) || skipKeys.some(key => !groups.has(key))) {
    throw new AssistantError("Một lựa chọn đã hết hạn. Bạn chọn lại trong danh sách hiện tại giúp mình nhé.");
  }
  const skipSet = new Set(skipKeys);
  const provided = { ...pending.provided };
  for (const group of groups.values()) {
    const values = selections[group.key] || [];
    const skipped = skipSet.has(group.key);
    if (values.length && skipped) throw new AssistantError(`Bạn chỉ cần chọn hoặc bỏ qua ${group.label}, không chọn cả hai.`);
    if (allowPartial && !values.length && !skipped) continue;
    if (group.required && !values.length) throw new AssistantError(`Bạn chọn giúp mình ${group.label} để tiếp tục.`);
    if (!group.required && !values.length && !skipped) throw new AssistantError(`Bạn chọn một mục hoặc bỏ qua ${group.label} giúp mình nhé.`);
    if (!group.multiple && values.length > 1) throw new AssistantError(`Bạn chỉ chọn một mục cho ${group.label} nhé.`);
    if (values.some(value => !group.options.some(option => option.value === value))) throw new AssistantError(`Một lựa chọn cho ${group.label} không còn trong danh sách. Bạn chọn lại giúp mình nhé.`);
    if (values.length) applyReferenceSelection(provided, operation, group, values);
  }
  return { provided, skipped: skipKeys };
}
function referenceSelectionSummary(pending: PendingAction | null, selections?: Record<string, string[]>, skipKeys: string[] = []) {
  if (!selections) return "";
  const groups = new Map((pending?.referenceSelections || []).map(group => [group.key, group]));
  const chosen = Object.entries(selections).flatMap(([key, values]) => {
    const group = groups.get(key);
    return group && values.length ? [`${group.label}: ${values.map(value => group.options.find(option => option.value === value)?.label || value).join(", ")}`] : [];
  });
  const skipped = skipKeys.map(key => groups.get(key)?.label).filter((label): label is string => Boolean(label));
  return [chosen.length ? `Mình chọn ${chosen.join("; ")}.` : "Mình tiếp tục mà không chọn thêm mục nào.", skipped.length ? `Đã bỏ qua: ${skipped.join(", ")}.` : ""].filter(Boolean).join("\n");
}
const pendingPartnerReference = (pending?: PendingAction | null) => {
  if (!pending || operationById(pending.actionId)?.path !== "/partners/:id") return "";
  const reference = pending.provided.path_id ?? pending.provided.id;
  return typeof reference === "string" ? reference.trim() : "";
};
const contextualPendingPartnerReference = (intent: string, pending?: PendingAction | null) => {
  const reference = pendingPartnerReference(pending);
  const normalized = normalizePartnerIntent(intent);
  return reference && (!/\bcho doi tac\b/.test(normalized) || /\bdoi tac (?:nay|do)\b/.test(normalized)) ? reference : "";
};
const isPartnerBankUpdateIntent = (value: string) => {
  const intent = normalizePartnerIntent(value);
  return /\bdoi tac\b/.test(intent)
    && /\b(?:chuyen khoan|tai khoan(?: ngan hang)?|ngan hang|bank account|bank details)\b/.test(intent)
    && /\b(?:them|cap nhat|sua|bo sung|doi|thay doi|cau hinh)\b/.test(intent);
};
const isCommissionLevelCreationIntent = (value: string, hasPartnerContext = false) => {
  const intent = normalizePartnerIntent(value);
  if (hasPartnerContext && /\bhoa hong\b/.test(intent) && !/\bcap bac\b/.test(intent)) return false;
  return /\b(?:them|tao|bo sung|lap)\b.{0,40}\b(?:cau hinh|cap bac|muc)\b.{0,24}\bhoa hong\b/.test(intent)
    && !/\bcho doi tac\b/.test(intent);
};
const isPartnerCommissionUpdateIntent = (value: string, hasPartnerContext = false) => {
  const intent = normalizePartnerIntent(value);
  return /\bhoa hong\b/.test(intent)
    && !/\b(?:lao dong|cong nhan|worker|labor)\b/.test(intent)
    && (/\bcho doi tac\b/.test(intent) || hasPartnerContext)
    && !/\bcap bac\b/.test(intent);
};
const isPartnerDetailsIntent = (value: string) => {
  const intent = normalizePartnerIntent(value);
  return /\bdoi tac\b/.test(intent)
    && /\b(?:thong tin|tai khoan|chuyen khoan|ho so)\b/.test(intent)
    && !/\b(?:them|cap nhat|sua|xoa|tao|cau hinh|ghi nhan|thay doi|doi\s+(?:thong tin|tai khoan))\b/.test(intent);
};

// Resolve late files on the next authenticated session read, including after a reconnect.
async function deliverPendingQuotationFiles(req: AuthenticatedRequest, session: {
  _id: unknown; conversationId: string; branchId?: string; messages: any[]; lastReply?: any;
}) {
  const scope = { ...actorScope(req), branchId: session.branchId || "", conversationId: session.conversationId };
  for (const [index, message] of session.messages.entries()) {
    const requestId = message.pendingFileRequest;
    if (!message.filePending || !requestId) continue;
    const key = { ...scope, requestId };
    const turn = await AssistantTurnModel.findOne(key).lean();
    const pending = turn?.payload?.pendingExport;
    if (!turn || !pending) continue;
    try {
      const result = await readPendingQuotationFile(req, pending.targetBranch, pending.jobId);
      if (result.status === "running") continue;
      let files: AssistantReply["files"];
      if (result.status === "completed") {
        const attachment = result.attachment;
        const title = operationById(turn.actionId || "")?.title || "Tài liệu báo giá";
        const doc = await AssistantDocumentModel.findOneAndUpdate(key, { $setOnInsert: {
          ...key, documentId: randomUUID(), version: 1, title, content: { title },
          files: [{ ...attachment, id: randomUUID(), size: attachment.bytes.length }],
        } }, { upsert: true, new: true }).lean();
        const file = doc?.files[0];
        if (!file) continue;
        files = [{ documentId: doc.documentId, conversationId: session.conversationId, version: doc.version,
          id: file.id, fileName: file.fileName, size: file.size, mimeType: file.mimeType, format: attachment.format }];
      }
      const note = files ? "File đã được tạo theo mẫu và đính kèm bên dưới." : "Chưa thể đính kèm file. Hãy yêu cầu tạo lại file từ chứng từ đã lưu.";
      const content = message.content.includes(pendingQuotationFileNote)
        ? message.content.replace(pendingQuotationFileNote, note) : message.content + "\n\n" + note;
      const updated = { ...message, content, filePending: false, ...(files && { files }) };
      delete updated.pendingFileRequest;
      const reply = { ...turn.result, reply: content, filePending: false, ...(files && { files }) };
      const last = index === session.messages.length - 1;
      const saved = await AssistantSessionModel.updateOne({ ...scope, _id: session._id, busy: false,
        [`messages.${index}.pendingFileRequest`]: requestId, messages: { $size: session.messages.length } },
        { $set: { [`messages.${index}`]: updated, ...(last && { lastReply: reply }) } });
      if (!saved.matchedCount) continue;
      session.messages[index] = updated;
      if (last) session.lastReply = reply;
      await AssistantTurnModel.updateOne({ _id: turn._id }, { $set: { result: reply } });
    } catch {
      // A temporary network or authentication failure can be retried on the next read.
    }
  }
}

export async function conversationState(req: AuthenticatedRequest, conversationId: string) {
  const scope = { ...conversationReadScope(req), conversationId };
  const session = await AssistantSessionModel.findOne(scope).lean();
  if (session && !session.busy && session.messages.some(message => message.filePending)) {
    await deliverPendingQuotationFiles(req, session);
  }
  const turn = await AssistantTurnModel.findOne(scope).sort({ createdAt: -1 }).lean();
  const operation = operationById((session?.pending as PendingAction | undefined)?.actionId || turn?.actionId || "");
  return { messages: session?.messages.map(({ pendingFileRequest, ...message }) => message) || [], lastReply: sanitizeReplyPreview(session?.lastReply as AssistantReply | null, operation, session?.mode === "qa" ? "qa" : "work") || null, busy: Boolean(session?.busy), mode: session?.mode === "qa" ? "qa" : "work", requestId: turn && ["processing", "executing"].includes(turn.status) ? turn.requestId : undefined };
}

export async function conversationMemory(req: AuthenticatedRequest, conversationId: string) {
  const session = await AssistantSessionModel.findOne({ ...conversationReadScope(req), conversationId })
    .select("sessionMemory sessionMemoryMessageCount sessionMemoryVersion messageCount busy updatedAt").lean();
  if (!session) return { summary: "", summaryMessageCount: 0, version: 0, messageCount: 0, busy: false, updatedAt: null };
  return {
    summary: typeof session.sessionMemory === "string" ? session.sessionMemory : "",
    summaryMessageCount: Number(session.sessionMemoryMessageCount) || 0,
    version: Number(session.sessionMemoryVersion) || 0,
    messageCount: Number(session.messageCount) || 0,
    busy: Boolean(session.busy),
    updatedAt: session.updatedAt,
  };
}

export async function saveConversationMemory(req: AuthenticatedRequest, conversationId: string, rawSummary: unknown, expectedVersion?: number) {
  if (typeof rawSummary !== "string") throw new AssistantError("Nội dung ngữ cảnh phiên không hợp lệ.", 400);
  const summary = rawSummary.replace(/\s+/g, " ").trim();
  if (summary.length > SESSION_MEMORY_LIMIT) throw new AssistantError(`Ngữ cảnh phiên tối đa ${SESSION_MEMORY_LIMIT} ký tự.`, 400);
  if (containsSensitiveMemoryContent(summary)) throw new AssistantError("Không lưu mật khẩu, dữ liệu nhạy cảm hoặc thông tin xác thực trong ngữ cảnh phiên.", 400);
  const scope = { ...conversationReadScope(req), conversationId };
  const session = await AssistantSessionModel.findOne(scope).select("_id messageCount sessionMemoryVersion").lean();
  const currentVersion = Number(session?.sessionMemoryVersion) || 0;
  if (expectedVersion !== undefined && expectedVersion !== currentVersion) throw new AssistantError("Ngữ cảnh phiên đã được cập nhật ở nơi khác. Tải lại rồi thử lưu lại.", 409);
  let updated: any;
  try {
    const updateFilter: any = { ...(session ? { _id: session._id } : scope), busy: false, ...sessionMemoryVersionFilter(currentVersion) };
    const updateValues: any = {
      $set: { sessionMemory: summary, sessionMemoryMessageCount: Number(session?.messageCount) || 0 },
      $inc: { sessionMemoryVersion: 1 },
      ...(!session ? { $setOnInsert: { ...scopeOf(req), conversationId, messages: [], messageCount: 0, busy: false } } : {}),
    };
    const updateOptions: any = { returnDocument: "after", upsert: !session, setDefaultsOnInsert: true };
    updated = await AssistantSessionModel.findOneAndUpdate(updateFilter, updateValues, updateOptions)
      .select("sessionMemory sessionMemoryMessageCount sessionMemoryVersion messageCount updatedAt").lean();
  } catch (error) {
    if ((error as { code?: number }).code === 11000) throw new AssistantError("Phiên vừa được tạo hoặc cập nhật. Tải lại rồi thử lưu lại.", 409);
    throw error;
  }
  if (!updated) throw new AssistantError("Phiên đang xử lý. Hãy thử lưu lại sau khi trợ lý trả lời.", 409);
  return {
    summary: updated.sessionMemory || "",
    summaryMessageCount: Number(updated.sessionMemoryMessageCount) || 0,
    version: Number(updated.sessionMemoryVersion) || 0,
    messageCount: Number(updated.messageCount) || 0,
    updatedAt: updated.updatedAt,
  };
}

export async function clearConversationMemory(req: AuthenticatedRequest, conversationId: string) {
  return saveConversationMemory(req, conversationId, "");
}

export async function deleteConversation(req: AuthenticatedRequest, conversationId: string): Promise<{ deleted: boolean }> {
  const scope = { ...conversationReadScope(req), conversationId };
  const session = await AssistantSessionModel.findOneAndUpdate(
    { ...scope, busy: false }, { $set: { busy: true } }, { returnDocument: "after" },
  ).lean();
  if (!session) {
    const existing = await AssistantSessionModel.findOne(scope).select("_id").lean();
    if (!existing) return { deleted: false };
    throw new AssistantError("Phiên đang xử lý. Hãy thử xóa lại sau khi trợ lý trả lời.", 409);
  }
  try {
    await AssistantDocumentModel.deleteMany({
      userId: session.userId, companyCode: session.companyCode,
      branchId: session.branchId || "", conversationId: session.conversationId,
    });
    await AssistantTurnModel.deleteMany({
      userId: session.userId,
      companyCode: session.companyCode,
      branchId: session.branchId || "",
      conversationId: session.conversationId,
    });
    await AssistantSessionModel.deleteOne({ _id: session._id, busy: true });
    return { deleted: true };
  } catch (error) {
    await AssistantSessionModel.updateOne({ _id: session._id, busy: true }, { $set: { busy: false } }).catch(() => undefined);
    throw error;
  }
}

const conversationText = (value: unknown, maxLength: number) => {
  const text = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  return text.length > maxLength ? `${text.slice(0, maxLength - 1)}…` : text;
};

export async function listConversations(req: AuthenticatedRequest, options: { limit: number; before?: Date; beforeId?: string; search?: string }) {
  await ensureAssistantIndexes();
  const filter: any = { ...conversationReadScope(req) };
  const search = options.search?.trim();
  if (search) {
    const escapedSearch = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    filter.messages = { $elemMatch: { content: { $regex: escapedSearch, $options: "i" } } };
  }
  if (options.before && options.beforeId) {
    filter.$or = [
      { updatedAt: { $lt: options.before } },
      { updatedAt: options.before, _id: { $lt: options.beforeId } },
    ];
  }
  const rows = await AssistantSessionModel.find(filter)
    .select("_id conversationId mode messages messageCount updatedAt")
    .sort({ updatedAt: -1, _id: -1 })
    .limit(options.limit + 1)
    .lean();
  const hasMore = rows.length > options.limit;
  const page = rows.slice(0, options.limit);
  const last = page[page.length - 1];
  return {
    items: page.map(session => {
      const messages = Array.isArray(session.messages) ? session.messages : [];
      const firstUser = messages.find(message => message?.role === "user");
      const lastMessage = messages[messages.length - 1];
      return {
        conversationId: session.conversationId,
        mode: session.mode === "qa" ? "qa" : "work",
        title: conversationText(firstUser?.content, 100) || "Cuộc trò chuyện mới",
        preview: conversationText(lastMessage?.content, 180),
        messageCount: session.messageCount || messages.length,
        updatedAt: session.updatedAt,
      };
    }),
    nextCursor: hasMore && last ? { before: new Date(last.updatedAt).toISOString(), beforeId: String(last._id) } : null,
  };
}

/** Read the persisted outcome for one request without replaying the turn. */
export async function assistantTurnStatus(req: AuthenticatedRequest, requestId: string): Promise<AssistantReply> {
  const scope = scopeOf(req);
  const turn = await AssistantTurnModel.findOne({ ...scope, requestId }).lean();
  if (!turn) throw new AssistantError("KhÃ´ng tÃ¬m tháº¥y yÃªu cáº§u.", 404);

  if (turn.result) {
    const result = turn.result as AssistantReply;
    let operation = operationById(turn.actionId || "");
    const session = await AssistantSessionModel.findOne({ ...scope, conversationId: turn.conversationId }).select("pending mode").lean();
    if (!operation && result.action) {
      const pending = session?.pending as PendingAction | undefined;
      if (pending?.id === result.action.id) operation = operationById(pending.actionId);
    }
    return sanitizeReplyPreview(result, operation, session?.mode === "qa" ? "qa" : "work") || result;
  }

  return Date.now() - new Date(turn.updatedAt).getTime() > ASSISTANT_TURN_RECOVERY_WINDOW_MS
    ? uncertainReply()
    : { ...processingReply(), ...(turn.legalStage ? { legalStage: turn.legalStage as AssistantReply["legalStage"] } : {}) };
}

export interface TurnExecutionControl { background?: boolean; cancelled?: () => Promise<boolean>; signal?: AbortSignal; readV2?: import("./read-v2-contract").ClientReadTurnV2; }
class QuotationScopeError extends AssistantError {}

export async function processTurn(req: AuthenticatedRequest, input: TurnInput, control: TurnExecutionControl = {}): Promise<AssistantReply> {
  if (input.legalMode && (input.mode !== "qa" || input.assistantScope === "quotation" || !input.text?.trim() || input.regenerate
    || input.attachment || input.conversationUpload || input.conversationUploads?.length || input.deepResearch || input.decision
    || input.referenceSelections || input.trainingContent || input.acceptanceLines)) {
    throw new AssistantError("Chế độ pháp luật chỉ nhận câu hỏi văn bản. Hãy gửi câu hỏi mới hoặc tắt chế độ này.", 400);
  }
  if (input.regenerate) return regenerateAssistantAnswer(req, input, control);
  input = { ...input };
  const budget = new ExecutionBudget(control.background);
  const scope = scopeOf(req);
  const assistantMode = input.assistantScope === "quotation" ? "work" : input.mode || "work";
  const interpretRequest: typeof interpretAssistantRequest = async (...args) => {
    const [text, workflows, draft, messages, instructions, memories, memory, , expanded, clarification] = args;
    const splitAllowed = !draft && !input.attachment && !input.conversationUpload && !input.conversationUploads?.length;
    const copies = splitAllowed ? perCustomerCopies(text) : [];
    if (input.assistantScope !== "quotation" && !copies.length && !quotationIntent(text).actionId?.endsWith(".clone")) return interpretAssistantRequest(...args);
    const scoped = input.assistantScope === "quotation";
    if (scoped && outsideQuotationModule(text)) throw new QuotationScopeError(quotationScopeNotice);
    const [current, ...later] = scoped && splitAllowed ? quotationSteps(text) : copies.length ? copies : [text];
    if (later.some(request => outsideQuotationModule(request))) throw new QuotationScopeError(quotationScopeNotice);
    const plan = scoped ? await interpretAssistantRequest(current, workflows.filter(workflow => workflow.module === "quotation"),
      draft, messages, [instructions, quotationDocumentContext].filter(Boolean).join("\n"), memories, memory,
      ["quotation"], expanded, clarification, "quotation") : await interpretAssistantRequest(current, workflows, draft, messages, instructions, memories, memory, args[7], expanded, clarification, args[10]);
    const copyAction = quotationIntent(current).actionId;
    if (!draft && copyAction?.endsWith(".clone") && plan.actionId && !plan.cancel &&
      ["quotation.quote.update", "quotation.quote.delete", "quotation.customer-quote.create", "quotation.estimate.direct"].includes(plan.actionId)) {
      const clone = workflows.find(item => item.actionId === copyAction && item.enabled);
      if (!clone) throw new AssistantError("Bạn chưa có quyền nhân bản chứng từ này.", 403);
      plan.actionId = copyAction;
      plan.values = Object.fromEntries(Object.entries(plan.values).filter(([key]) => clone.fields.some(field => field.key === key)));
    }
    if (plan.actionId?.endsWith(".clone") && plan.actionId.startsWith("quotation.")) {
      plan.values = cloneModifiers(current, plan.values);
    }
    if (!scoped && !copies.length) return plan;
    const actions = [plan.actionId, ...(plan.queryPlan ?? []).map(query => query.actionId),
      ...(plan.suggestedActionIds ?? []), ...(plan.businessDiscovery?.actionIds ?? [])];
    if (plan.intentType === "unsupported" || plan.memoryProposal
      || actions.some(id => id && operationById(id)?.module !== "quotation")
      || plan.clarificationModules?.some(module => module !== "quotation")
      || plan.remainingRequests?.some(request => outsideQuotationModule(request))) throw new QuotationScopeError(quotationScopeNotice);
    if (later.length && plan.actionId && !plan.cancel) {
      const queue = [...(plan.remainingRequests ?? []), ...later];
      if (queue.length > 40) throw new AssistantError("Có quá nhiều thao tác trong một tin nhắn. Bạn chia thành hai nhóm giúp mình nhé.");
      return { ...plan, currentRequest: plan.currentRequest || current, remainingRequests: queue };
    }
    return plan;
  };
  await ensureAssistantIndexes();
  const projectInstructions = input.assistantScope === "quotation"
    ? "Hội thoại này dành cho Báo giá. Chỉ chọn general_question cho câu hỏi thuộc Báo giá. Nếu có yêu cầu tra cứu, hướng dẫn hoặc thao tác thuộc phân hệ khác, kể cả khi ghép với yêu cầu Báo giá, trả unsupported, không trích giá trị hay lập kế hoạch."
    : input.projectId ? await projectInstructionsForConversation(req, input.projectId, input.conversationId, input.text || "") : "";
  const fileDigestInput = input.conversationUpload ? {
    fileName: input.conversationUpload.fileName,
    digest: createHash("sha256").update(input.conversationUpload.buffer).digest("hex"),
  } : null;
  const conversationImageDigests = input.conversationUploads?.map(file => ({
    fileName: file.fileName,
    digest: Buffer.isBuffer(file.buffer) ? createHash("sha256").update(file.buffer).digest("hex") : "invalid",
  }));
  const digest = createHash("sha256").update(JSON.stringify({ conversationId: input.conversationId, projectId: input.projectId || "", moduleContext: input.moduleContext || null, assistantScope: input.assistantScope || null, mode: assistantMode, chatModel: input.chatModel || DEFAULT_ASSISTANT_CHAT_MODEL, research: assistantMode === "qa", deepResearch: Boolean(input.deepResearch), legalMode: input.legalMode, text: input.text || "", ...(input.previewId ? { previewId: input.previewId } : {}), attachment: input.attachment || null, conversationFile: fileDigestInput, ...(conversationImageDigests?.length ? { conversationImages: conversationImageDigests } : {}), referenceSelections: input.referenceSelections || null, skipReferenceKeys: input.skipReferenceKeys || null, workflowSelection: input.workflowSelection || null, trainingContent: input.trainingContent || null, acceptanceLines: input.acceptanceLines || null, ...(input.quotationRevision ? { quotationRevision: input.quotationRevision } : {}), ...(input.estimateRevision ? { estimateRevision: input.estimateRevision } : {}), decision: input.decision ? { id: input.decision.id, confirmed: input.decision.confirmed } : null })).digest("hex");
  const requestFilter = { ...scope, requestId: input.requestId };
  let turn: any;
  try { turn = await AssistantTurnModel.create({ ...requestFilter, conversationId: input.conversationId, digest }); }
  catch (error) {
    if ((error as { code?: number }).code !== 11000) throw error;
    const existing = await AssistantTurnModel.findOne(requestFilter).lean();
    if (!existing || existing.digest !== digest) throw new AssistantError("Mã yêu cầu đã được dùng cho nội dung khác.", 409);
    if (existing.result) {
      const cached = existing.result as AssistantReply;
      let operation = operationById(existing.actionId || "");
      if (!operation && cached.action) {
        // Older collecting turns kept their operation only in the pending action.
        const stored = await AssistantSessionModel.findOne({ ...scope, conversationId: input.conversationId }).select("pending").lean();
        const pendingAction = stored?.pending as PendingAction | undefined;
        if (pendingAction?.id === cached.action.id) operation = operationById(pendingAction.actionId);
      }
      return sanitizeReplyPreview(cached, operation, assistantMode)!;
    }
    return Date.now() - new Date(existing.updatedAt).getTime() > ASSISTANT_TURN_RECOVERY_WINDOW_MS ? uncertainReply() : processingReply();
  }
  const sessionFilter = { ...scope, conversationId: input.conversationId };
  try { await AssistantSessionModel.updateOne(sessionFilter, { $setOnInsert: { ...sessionFilter, mode: assistantMode } }, { upsert: true }); }
  catch (error) { if ((error as { code?: number }).code !== 11000) throw error; }
  const session = await AssistantSessionModel.findOneAndUpdate({ ...sessionFilter, busy: false }, { $set: { busy: true, activeRequestId: input.requestId } }, { returnDocument: "after" });
  if (!session) {
    const reply: AssistantReply = { status: "failed", reply: "Mình đang xử lý một yêu cầu khác trong cuộc trò chuyện này. Bạn chờ kết quả rồi gửi yêu cầu tiếp theo nhé." };
    await AssistantTurnModel.updateOne({ _id: turn._id }, { $set: { status: "completed", result: reply } });
    return reply;
  }
  let pending = assistantMode === "qa" ? null : restorePendingActionId(session.pending as PendingAction | null);
  const discardedOutOfScopePending = input.assistantScope === "quotation" && Boolean(pending && operationById(pending.actionId)?.module !== "quotation");
  if (discardedOutOfScopePending) pending = null;
  let remainingRequests: string[] = assistantMode === "work" && Array.isArray(session.remainingRequests) ? session.remainingRequests.filter((item: unknown): item is string => typeof item === "string") : [];
  if (discardedOutOfScopePending) remainingRequests = [];
  const storedWorkflowSelection = assistantMode === "work" && !pending && remainingRequests.length
    && session.lastReply?.workflowSelection?.kind === "action" ? session.lastReply.workflowSelection : undefined;
  let activeWorkflowSelection = storedWorkflowSelection;
  if (input.assistantScope === "quotation" && storedWorkflowSelection) {
    const quotationOptions = storedWorkflowSelection.options.filter(option => operationById(option.value)?.module === "quotation");
    if (quotationOptions.length) activeWorkflowSelection = { ...storedWorkflowSelection, options: quotationOptions };
    else {
      activeWorkflowSelection = undefined;
      remainingRequests = [];
    }
  }
  const submittedWorkflowOption = input.workflowSelection && activeWorkflowSelection?.id === input.workflowSelection.id
    ? activeWorkflowSelection.options.find(option => option.value === input.workflowSelection!.value)
    : undefined;
  const pendingChoiceGroups = pending?.referenceSelections?.length
    ? pending.referenceSelections
    : activeWorkflowSelection ? [workflowSelectionReferenceGroup(activeWorkflowSelection)] : [];
  const pendingChoiceExplanationRequested = Boolean(input.text)
    && isPendingChoiceExplanationRequest(input.text!, pendingChoiceGroups);
  const pendingChoiceQuestion = pendingChoiceExplanationRequested && isQuestionLikeAssistantReply(input.text || "");
  const previousReplyExplanationRequested = Boolean(input.text && typeof session.lastReply?.reply === "string")
    && isAssistantReplyExplanationRequest(input.text!);
  const goalScope = JSON.stringify([scope.userId, scope.companyCode, scope.branchId]);
  const goalOrchestrationEnabled = assistantMode === "work" && assistantGoalOrchestrationEnabled();
  let goalContext = goalOrchestrationEnabled ? restoreAssistantGoalContext((session as any).goalContext, goalScope) : undefined;
  if (goalOrchestrationEnabled && !goalContext && input.text && remainingRequests.length) goalContext = startAssistantGoalContext(goalScope, input.text);
  let forceGoalConfirmation = Boolean(pending?.goalConfirmation || activeWorkflowSelection);
  let replacedGoal = false;
  let pendingMemoryProposal = input.assistantScope === "quotation" ? "" : session.pendingMemoryProposal || "";
  let stepRequestId = input.requestId;
  const steps: Array<{ requestId: string; actionId: string; status: string }> = [];
  let pendingDocumentRequest = input.assistantScope === "quotation" ? "" : session.pendingDocumentRequest || "";
  if (pending) pending.preview = sanitizeActionPreview(pending.preview, operationById(pending.actionId));
  let hasDispatched = false;
  let completion: AssistantCompletion | undefined;
  let pendingExport: { jobId: string; targetBranch: string } | undefined;
  let readResultSynthesized = false;
  let reply: AssistantReply;
  let needsIntentClarification = false;
  let availableWorkflows: AssistantWorkflow[] = [];
  let manualGuidanceContext: { text: string; module?: string } | null = null;
  let fallbackOperation: AssistantOperation | undefined;
  let fallbackModule: string | undefined;
  let fallbackReason: FallbackReason = "technical";
  let responseRules = "";
  let hasQuotationScopeGuidance = false;
  const quotationScopeReply = (): AssistantReply => {
    hasQuotationScopeGuidance = true;
    needsIntentClarification = true;
    const hasDraft = Boolean(pending || activeWorkflowSelection);
    return {
      status: pending?.resolved && session.lastReply?.status === "confirmation" ? "confirmation" : hasDraft ? "collecting" : "unsupported",
      reply: quotationScopeNotice,
      ...(pending ? { action: pending.preview, referenceSelections: pending.referenceSelections, inputForm: session.lastReply?.inputForm, quotationAcceptanceForm: session.lastReply?.quotationAcceptanceForm } : {}),
      ...(activeWorkflowSelection ? { workflowSelection: activeWorkflowSelection } : {}),
    };
  };
  const observeCompletedGoalStep = () => {
    if (!goalOrchestrationEnabled || !goalContext || !completion || reply.status !== "completed") return;
    const operation = completion.operation;
    goalContext = observeAssistantGoal(goalContext, {
      id: operation.id,
      title: operation.title,
      readOnly: operation.method === "GET" || Boolean(operation.readOnly),
    }, reply);
  };
  const shouldUseGoalContext = () => goalOrchestrationEnabled && Boolean(goalContext)
    && Boolean(remainingRequests.length || pending?.goalConfirmation || activeWorkflowSelection);
  const unsupportedReply = (text: string, module?: string): AssistantReply => {
    if (input.assistantScope === "quotation" && module && module !== "quotation") return quotationScopeReply();
    needsIntentClarification = true;
    fallbackModule = module;
    if (fallbackReason !== "permission") fallbackReason = "unsupported";
    const guide = fallbackReason === "permission"
      ? "Tài khoản hiện chưa có quyền cho thao tác này hoặc phân hệ chưa được bật. Chưa thực hiện thay đổi dữ liệu."
      : "Mình hiểu bạn muốn thực hiện yêu cầu này. Hiện trợ lý chưa thể làm việc đó trong khung chat, nên chưa có dữ liệu nào được thay đổi.";
    return { status: "unsupported", reply: `${guide}${pending ? "\n\nYêu cầu trước vẫn được giữ." : ""}` };
  };
  const sessionMemory = input.assistantScope === "quotation" ? "" : typeof session.sessionMemory === "string" ? session.sessionMemory : "";
  const reportConversation: CompositeReportConversationTurn[] = session.messages.flatMap((message: any) =>
    (message?.role === "user" || message?.role === "assistant") && typeof message?.content === "string"
      ? [{ role: message.role, content: message.content }]
      : [],
  );
  const trainingContentSummary = input.trainingContent
    ? `Đã gửi biểu mẫu với ${input.trainingContent.lessons.length} bài giảng và ${input.trainingContent.quizzes.length} câu hỏi trắc nghiệm.`
    : "";
  const revisionSummary = input.estimateRevision
    ? "Cập nhật bản xem trước với " + input.estimateRevision.rows.length + " dòng sản phẩm."
    : input.quotationRevision?.lines ? "Cập nhật khối lượng nghiệm thu."
    : input.quotationRevision ? "Cập nhật thông tin trong bản xem trước." : "";
  const acceptanceLinesSummary = input.acceptanceLines
    ? `Đã nhập khối lượng nghiệm thu cho ${input.acceptanceLines.lines.length} dòng hợp đồng.`
    : "";
  const uploadedFileSummary = input.conversationUploads?.length
    ? `Đã đính kèm ${input.conversationUploads.length} ảnh: ${input.conversationUploads.map(file => file.fileName).join(", ")}.`
    : input.conversationUpload ? `Đã đính kèm tệp ${input.conversationUpload.fileName}.` : "";
  let conversationFile: AssistantConversationFileContext | undefined;
  const userContent = [input.text || referenceSelectionSummary(pending, input.referenceSelections, input.skipReferenceKeys) || (submittedWorkflowOption ? `M\u00ecnh ch\u1ecdn: ${submittedWorkflowOption.label}.` : input.workflowSelection ? "M\u00ecnh g\u1eedi l\u1ef1a ch\u1ecdn thao t\u00e1c." : "") || trainingContentSummary || acceptanceLinesSummary || revisionSummary || (input.decision?.confirmed ? "Xác nhận thực hiện thao tác đã xem trước." : "Hủy thao tác đã xem trước."), input.attachment ? `Đã đính kèm ${input.attachment.fileName} (${input.attachment.rows.length} dòng).` : "", uploadedFileSummary].filter(Boolean).join("\n");
  const memoryCommand = input.text ? parseExplicitMemoryCommand(input.text) : null;
  const forgetMemoryCommand = input.text ? parseExplicitMemoryForgetCommand(input.text) : null;
  const historyContent = forgetMemoryCommand
    ? "Người dùng đã yêu cầu quên một ghi nhớ cá nhân."
    : memoryCommand && containsSensitiveMemoryContent(memoryCommand)
      ? "Yêu cầu ghi nhớ bị từ chối vì chứa thông tin nhạy cảm."
      : userContent;
  const history = [...session.messages, { role: "user", content: historyContent, createdAt: new Date().toISOString(), ...(input.attachmentRefs?.length ? { attachmentRefs: input.attachmentRefs } : {}) }];

  const execute = async (op: AssistantOperation, workflow: AssistantWorkflow, values: Record<string, AssistantValue>, password?: string, reportConstraintText = input.text || pending?.intent || "", forceRawRead = false): Promise<AssistantReply> => {
    if (input.assistantScope === "quotation" && op.module !== "quotation") return quotationScopeReply();
    fallbackOperation = op;
    const dispatch = async (resolved: Record<string, AssistantValue>, lookup?: () => Promise<any>) => {
      if (await control.cancelled?.()) throw new PlanCancelledError("Đã dừng theo yêu cầu. Các bước đã hoàn tất được giữ nguyên.");
      const missingConstraint = missingReportConstraint(reportConstraintText, op, resolved);
      if (missingConstraint) throw new AssistantError(missingConstraint);
      const readOnly = op.method === "GET" || Boolean(op.readOnly);
      const fingerprint = budget.beforeCall(op.id, resolved, readOnly);
      steps.push({ requestId: stepRequestId, actionId: op.id, status: "executing" });
      await AssistantTurnModel.updateOne({ _id: turn._id }, { $set: { steps } });
      const perform = () => lookup ? lookup() : callOperation(req, op, resolved, password, stepRequestId);
      const result = getAiUsageContext()
        ? await billAiCall("assistant_operation", op.id, perform)
        : await perform();
      if (readOnly) budget.afterRead(fingerprint, op.assistantFileFormat
        ? { fileName: result?.__assistantFile?.fileName, size: result?.__assistantFile?.bytes?.length, format: result?.__assistantFile?.format }
        : result);
      const defaultedKeys = [...(pending?.defaultedKeys || [])];
      // Defaults applied by business APIs also stay out of the creation reply.
      if (op.method === "POST" && !op.readOnly) {
        for (const field of workflow.fields) {
          if (!field.required && !field.systemRequired && field.source !== "path" && field.source !== "query"
            && resolved[field.key] === undefined) defaultedKeys.push(field.key);
        }
      }
      completion = { operation: op, workflow, values: resolved, result, defaultedKeys };
      let retryFollowUp = ["quotation.customer-quote.create", "quotation.customer-quote.clone", "quotation.estimate.clone", "quotation.contract.create", "quotation.quote.update"].includes(op.id) && result?.__assistantExportStatus === "failed"
        ? quotationFileRetryFollowUp(result?._id || result?.id, resolved.targetBranch, op.id === "quotation.contract.create" ? "quotation.contract.export" : "quotation.quote.export-retry")
        : ["quotation.quote.export-retry", "quotation.contract.export"].includes(op.id)
          ? quotationFileRetryFollowUp(resolved.path_id, resolved.targetBranch, op.id)
          : null;
      if (!retryFollowUp && ["quotation.quote.update", "quotation.contract.update"].includes(op.id)) {
        const retainedRetryFollowUp = await createdQuotationFileRetryFollowUp(req, input.conversationId);
        if (retainedRetryFollowUp?.actionId === (op.id === "quotation.contract.update" ? "quotation.contract.export" : "quotation.quote.export-retry")
          && retainedRetryFollowUp.values.path_id === resolved.path_id && retainedRetryFollowUp.values.targetBranch === resolved.targetBranch) retryFollowUp = retainedRetryFollowUp;
      }
      if (retryFollowUp) completion.retryFollowUp = retryFollowUp;
      steps[steps.length - 1].status = "completed";
      await AssistantTurnModel.updateOne({ _id: turn._id }, { $set: { steps } });
      return result;
    };
    if (Date.now() >= budget.deadline) throw new PlanStoppedError("Đã hết thời gian xử lý trước khi thực thi. Phần việc còn lại được giữ.");
    await assertOperation(req, op.id);
    if (op.id === "employee.create" && (!password || password.length < 6 || password.length > 128)) throw new AssistantError("Vui lòng nhập mật khẩu khởi tạo (6–128 ký tự) trong ô bảo mật của bản xem trước.");
    const latest = await currentWorkflow(req, op.id);
    if (latest.version !== workflow.version) throw new AssistantError("Quy tắc xử lý vừa thay đổi. Vui lòng gửi lại nội dung để kiểm tra theo quy tắc mới.", 409);
    if (op.method !== "GET" && !op.readOnly && !input.decision?.confirmed && (await getSettings(req)).alwaysConfirm) return { status: "confirmation", reply: "Cài đặt yêu cầu xác nhận trước khi thay đổi dữ liệu. Vui lòng kiểm tra bản xem trước.", action: pending!.preview };
    const hiddenFields = new Set(op.systemBodyFields || []);
    const validationValues = Object.fromEntries(Object.entries(values).filter(([key]) =>
      op.fields.some(field => field.key === key) && !key.startsWith("__assistant")
      && !hiddenFields.has(key)
      && !(op.id.startsWith("recruitment.") && key === "version")
    ));
    if (["payroll.period.inputs.bulk", "payroll.period.line-overrides.bulk"].includes(op.id) && typeof validationValues.rows === "string") {
      try {
        const rows = JSON.parse(validationValues.rows);
        if (Array.isArray(rows)) validationValues.rows = JSON.stringify(rows.map((row: any) => {
          const { expectedVersion: _expectedVersion, ...visible } = row;
          return visible;
        }));
      } catch { /* collectValues reports malformed JSON through the workflow's own validation */ }
    }
    const requestIntent = pending?.intent || input.text || "";
    const finalValidation = collectValues(workflowForRequest(op, latest, requestIntent), validationValues);
    const missingWorkHours = missingCustomWorkHoursLabels(op, validationValues);
    finalValidation.missing.push(...missingWorkHours.filter(label => !finalValidation.missing.includes(label)));
    if (finalValidation.missing.length || finalValidation.errors.length) throw new AssistantError([...(finalValidation.missing.length ? [`Cần bổ sung: ${finalValidation.missing.join(", ")}.`] : []), ...finalValidation.errors].join("\n"));
    // Resolve again immediately before writing, including after a confirmation wait.
    const pinnedOperations = op.id.startsWith("recruitment.")
      || ["payroll.period.inputs.bulk", "payroll.period.line-overrides.bulk", "inventory.count.item.update", "inventory.count.approve"].includes(op.id);
    const checked = await resolveReferences(req, operationForRequest(op, requestIntent), input.decision?.confirmed && pinnedOperations ? { ...values, __assistantPinnedVersion: true } : values);
    if (checked.errors.length) throw new AssistantError(checked.errors.join("\n"));
    if (input.decision?.confirmed && op.id.startsWith("retail.order.")) {
      const changed = ["expectedVersion", "expectedGrandTotal", "posSessionId", "terminalId", "cashSessionId"]
        .some(key => values[key] !== checked.values[key]);
      if (changed) throw new AssistantError("Thông tin đơn hàng hoặc ca POS đã thay đổi sau bản xem trước. Mình chưa thực hiện. Bạn gửi lại yêu cầu để kiểm tra và xác nhận thông tin mới nhé.", 409);
    }
    if (op.partialUpdate && input.decision?.confirmed && values.__assistantExistingRecord !== checked.values.__assistantExistingRecord) {
      throw new AssistantError("Cấu hình đã thay đổi sau khi bạn xem bản xem trước. Mình chưa lưu. Bạn gửi lại yêu cầu để kiểm tra bản mới nhé.", 409);
    }
    if (op.analysis && checked.values.analysis !== undefined) {
      if (isBusinessExcelRequest(requestIntent)) {
        const plan = validateListAnalysis(checked.values.analysis, op.analysis);
        const result = await collectAnalysisPages(op.analysis, checked.values, dispatch);
        const table = renderListAnalysis(op.analysis, result.data, plan, result.analysisComplete === true, op.title);
        const referralFrom = typeof checked.values.referralFrom === "string" ? formatAssistantTemporalValue(checked.values.referralFrom) : "";
        const referralTo = typeof checked.values.referralTo === "string" ? formatAssistantTemporalValue(checked.values.referralTo) : "";
        const scopeNote = referralFrom && referralTo
          ? "Dữ liệu lượt học viên và học phí giới thiệu từ " + referralFrom + " đến " + referralTo + "; các khoản hoa hồng và thanh toán giữ phạm vi theo dữ liệu nghiệp vụ."
          : "Dữ liệu đã lọc theo điều kiện người dùng yêu cầu trong phạm vi được cấp quyền.";
        return saveBusinessWorkbook(req, {
          conversationId: input.conversationId,
          requestId: input.requestId,
          title: op.title,
          tables: [table],
          scopeNote,
        });
      }
      const plan = validateListAnalysis(checked.values.analysis, op.analysis);
      const result = await collectAnalysisPages(op.analysis, checked.values, dispatch);
      const period = String(checked.values.query_periodAnchor || "");
      const match = period.match(/^(\d{4})-(\d{2})/);
      const hasCreatedPeriod = typeof checked.values.createdFrom === "string" && typeof checked.values.createdTo === "string";
      const rangeValues = op.id === "partner.analysis"
        ? hasCreatedPeriod ? [checked.values.createdFrom, checked.values.createdTo] : [checked.values.referralFrom, checked.values.referralTo]
        : [checked.values.from, checked.values.to];
      const range = rangeValues.map(value => typeof value === "string" ? formatAssistantTemporalValue(value) || "" : "");
      const summary = `${op.title}${match ? ` tháng ${match[2]}/${match[1]}` : range.every(Boolean) ? ` từ ${range[0]} đến ${range[1]}` : op.analysis.scopeLabel ? ` (${op.analysis.scopeLabel})` : ""}`;
      pending = null;
      return { status: "completed", reply: renderListAnalysis(op.analysis, result.data, plan, result.analysisComplete === true, summary), link: op.link };
    }
    // Quotation document exports have their own job/download lifecycle. Only
    // list lookups may become generic workbooks, never export-job responses.
    if (isBusinessExcelRequest(requestIntent) && !op.assistantFileFormat && op.id !== "inventory.export.capability" && (op.module !== "quotation" || op.id.endsWith(".list"))) {
      return exportBusinessList(req, op, checked.values, dispatch, {
        conversationId: input.conversationId, requestId: input.requestId, requestText: requestIntent,
      });
    }
    if (input.decision?.confirmed && op.id === "student.bulk.delete") {
      const expectedImpact = pending?.confirmationDetails?.studentDeleteImpact || [];
      const currentImpact = await previewStudentDeletion(req, checked.values);
      if (!expectedImpact.length || JSON.stringify(expectedImpact) !== JSON.stringify(currentImpact)) {
        throw new AssistantError("Dữ liệu liên quan đã thay đổi kể từ lúc xem trước. Chưa xóa học viên. Hãy gửi lại yêu cầu để xem trước thông tin mới.", 409);
      }
    }
    if (input.decision?.confirmed && op.id === "hr.workflow.update") {
      let previewSnapshot: string;
      let currentSnapshot: string;
      try {
        previewSnapshot = JSON.stringify(JSON.parse(String(values.__assistantExistingRecord || "")));
        currentSnapshot = JSON.stringify(JSON.parse(String(checked.values.__assistantExistingRecord || "")));
      } catch { throw new AssistantError("Không đọc được phiên bản quy trình trong bản xem trước. Chưa lưu thay đổi.", 409); }
      if (!previewSnapshot || previewSnapshot !== currentSnapshot) {
        throw new AssistantError("Quy trình đã thay đổi sau khi bạn xem bản xem trước. Mình chưa lưu. Hãy gửi lại yêu cầu để kiểm tra thông tin mới.", 409);
      }
    }
    if (input.decision?.confirmed && op.confirmationDetails) {
      for (const key of Object.keys(op.confirmationDetails)) {
        const expectedDetails = pending?.confirmationDetails?.[key] || [];
        const currentDetails = checked.confirmationDetails?.[key] || [];
        if (JSON.stringify(expectedDetails) !== JSON.stringify(currentDetails)) {
          throw new AssistantError("Thông tin người nhận hoặc nội dung đã thay đổi kể từ bản xem trước. Chưa thực hiện. Vui lòng kiểm tra và xác nhận lại.", 409);
        }
      }
    }
    if (["PATCH", "PUT"].includes(op.method) && !hasUpdatePayload(op, pending?.provided || validationValues)) throw new AssistantError(updateDetailsQuestion(op, input.text || pending?.intent || "", checked.values));
    await AssistantTurnModel.updateOne({ _id: turn._id }, { $set: { status: "executing", actionId: op.id, workflowVersion: workflow.version, payload: checked.values } });
    hasDispatched ||= !op.readOnly && (op.method !== "GET" || op.module === "quotation");
    if (op.id === "legal.document.answer") {
      const result = await dispatch(checked.values);
      pending = null;
      return legalAnswerReply(result, input.text || String(checked.values.query ?? ""));
    }
    if (op.module === "quotation") {
      const result = await dispatch(checked.values);
      pending = null;
      const resultLink = quotationResultLink(op, result);
      if (result?.__assistantExportJobId) pendingExport = { jobId: result.__assistantExportJobId, targetBranch: String(checked.values.targetBranch || req.user?.branchId || "") };
      const attachment = result?.__assistantQuotationFile;
      if (attachment) {
        const documentId = randomUUID();
        const file = { id: randomUUID(), ...attachment, size: attachment.bytes.length };
        await AssistantDocumentModel.create({ ...scopeOf(req), conversationId: input.conversationId, requestId: input.requestId,
          documentId, version: 1, title: op.title, content: { title: op.title }, files: [file] });
        const { bytes: _bytes, ...metadata } = file;
        return { status: "completed", reply: friendlyResult(op, result), files: [{ ...metadata, documentId, conversationId: input.conversationId, version: 1 }], link: resultLink };
      }
      return { status: "completed", reply: friendlyResult(op, result), link: resultLink };
    }
    if (op.assistantFileFormat) {
      const result = await dispatch(checked.values);
      pending = null;
      const attachment = result?.__assistantFile;
      if (!attachment || attachment.format !== op.assistantFileFormat || !Buffer.isBuffer(attachment.bytes)) {
        throw new AssistantError(`Chưa tạo được tệp ${op.assistantFileFormat.toUpperCase()}. Hãy kiểm tra quyền xuất tệp và khoảng ngày.`, 502);
      }
      const documentId = randomUUID();
      const file = { id: randomUUID(), ...attachment, size: attachment.bytes.length };
      await AssistantDocumentModel.create({ ...scopeOf(req), conversationId: input.conversationId, requestId: input.requestId,
        documentId, version: 1, title: op.title, content: { title: op.title }, files: [file] });
      const { bytes: _bytes, ...metadata } = file;
      if (completion?.operation.id === op.id) completion = { ...completion, result: { data: { fileName: attachment.fileName, format: attachment.format } } };
      readResultSynthesized = true;
      const fileKind = attachment.format === "pdf" ? "PDF hóa đơn" : "Excel báo cáo";
      return { status: "completed", reply: `Đã tạo tệp ${fileKind} ${attachment.fileName}. Bạn có thể tải tệp bên dưới.`,
        files: [{ ...metadata, documentId, conversationId: input.conversationId, version: 1 }], link: op.link };
    }
    if (op.module === "healthcare") {
      const result = await dispatch(checked.values);
      pending = null;
      if (op.id === "healthcare.import.template") {
        const documentId = randomUUID();
        const file = { id: randomUUID(), fileName: result.filename, format: "xlsx" as const,
          mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", size: result.__assistantWorkbook.length, bytes: result.__assistantWorkbook };
        await AssistantDocumentModel.create({ ...scopeOf(req), conversationId: input.conversationId, requestId: input.requestId,
          documentId, version: 1, title: op.title, content: { title: op.title }, files: [file] });
        const { bytes: _bytes, ...metadata } = file;
        return { status: "completed", reply: "Mẫu Excel y tế đã sẵn sàng. Bạn có thể tải tệp bên dưới.",
          files: [{ ...metadata, documentId, conversationId: input.conversationId, version: 1 }], link: op.link };
      }
      if (["healthcare.import.preview", "healthcare.import.commit", "healthcare.import.retry"].includes(op.id) && ["queued", "running"].includes(result.status)) {
        return { status: "completed", reply: `Đã xếp hàng ${op.id === "healthcare.import.preview" ? "kiểm tra" : "xử lý"} tệp ${result.filename || "Excel y tế"}. Dữ liệu đang được xử lý. Bạn có thể yêu cầu xem tiến độ đợt nhập để kiểm tra kết quả.`, link: op.link };
      }
      const rendered = op.id === "healthcare.overview" || op.id === "healthcare.visit.report"
        ? result : await decorateHealthcareResult(req, op, result, checked.values);
      return { status: "completed", reply: friendlyResult(op, rendered), link: op.link };
    }
    if (op.method === "GET" && op.id === "worker.list" && !forceRawRead) {
      const search = String(checked.values.query_search || checked.values.search || "");
      const rows = await dispatch(checked.values, () => lookupRecords(req, op.id, search, checked.values));
      pending = null;
      return { status: "completed", reply: friendlyResult(op, rows), link: op.link };
    }
    if (op.method === "GET" && op.id === "employee.detail") {
      const search = String(checked.values.search || "").trim();
      const rows = await dispatch(checked.values, () => lookupRecords(req, op.id, search, checked.values));
      const query = normalizeAssistantText(search);
      const matches = rows.filter(row => [row.displayName, row.email, row.phone]
        .some(value => typeof value === "string" && normalizeAssistantText(value).includes(query)));
      const exact = matches.filter(row => [row.displayName, row.email, row.phone]
        .some(value => typeof value === "string" && normalizeAssistantText(value) === query));
      const selected = exact.length ? exact : matches;
      if (selected.length > 1) {
        return { status: "collecting", reply: friendlyResult(op, selected), action: pending?.preview, link: op.link };
      }
      pending = null;
      return { status: "completed", reply: friendlyResult(op, selected), link: op.link };
    }
    if (op.id === "inventory.stock-log.list" && checked.values.reportType === "previous-month-issue-counts") {
      const result = await dispatch(checked.values);
      const root = result && typeof result === "object" ? result as Record<string, any> : {};
      const data = root.data && typeof root.data === "object" && !Array.isArray(root.data) ? root.data as Record<string, any> : {};
      const rows = Array.isArray(result) ? result
        : Array.isArray(root.data) ? root.data
          : Array.isArray(data.items) ? data.items
            : Array.isArray(data.records) ? data.records : [];
      const rawTotal = data.total ?? root.total ?? data.pagination?.total ?? root.pagination?.total;
      const total = typeof rawTotal === "number" || (typeof rawTotal === "string" && rawTotal.trim()) ? Number(rawTotal) : NaN;
      const limit = Number(checked.values.limit ?? 1000);
      const complete = Number.isSafeInteger(total) && total >= 0
        ? total <= rows.length
        : rows.length < limit;
      const range = { from: String(checked.values.createdFrom || ""), to: String(checked.values.createdTo || "") };
      const records = derivePreviousMonthIssueRows(rows, complete, range);
      readResultSynthesized = true;
      pending = null;
      return { status: "completed", reply: friendlyResult(op, records), link: op.link };
    }
    if (op.method === "GET" && (op.adapter === "contract" || op.rawResponse)) {
      const result = await dispatch(checked.values);
      if ([
        "retail.report.top-products", "retail.report.daily-extremes", "retail.report.category-brand-summary",
        "retail.order.top-value", "retail.order.top-customers", "retail.order.top-customers.completed", "retail.order.discount-anomalies",
        "retail.report.margin-watch", "retail.report.business-overview", "retail.report.top-products-return-status", "retail.report.employee-cancelled-cash-variance",
        "retail.shift.variance-report", "retail.shift.latest-close-report", "retail.after-sale.customer-return-summary",
        "retail.after-sale.return-product-analysis", "retail.after-sale.warranty-audit", "retail.order.installment-balances",
        "retail.order.debt-ranking", "retail.order.warranty-match", "retail.order.invoice-debt-exceptions",
        "retail.customer.purchase-warranty-summary", "retail.customer.profile-summary", "retail.partner.supplier-dealer-directory",
        "retail.finance.cashbook.expense-report", "retail.finance.cashbook.latest-close", "retail.warranty.status-counts",
        "student.assignment.missing-submissions", "student.debt.report", "student.notification.audience.counts", "student.suspension.report", "student.batch.roadmap.lookup", "partner.payout.report", "worker.report.overview",
      ].includes(op.id)) {
        readResultSynthesized = true;
        pending = null;
        return { status: "completed", reply: friendlyResult(op, result?.data ?? result), link: op.link };
      }
      if (["leave.balances.list", "leave.balances.minimum", "timekeeping.records.monthly.under-threshold"].includes(op.id)) {
        const records = projectRecords(op, result, req, checked.values);
        pending = null;
        return { status: "completed", reply: friendlyResult(op, records[0] || {}), link: op.link };
      }
      if (["partner.list", "partner.payout.history.list"].includes(op.id) || (op.method === "GET" && op.path === "/retail/partners/product-commissions")) {
        const records = projectRecords(op, result, req, checked.values);
        pending = null;
        return { status: "completed", reply: friendlyResult(op, records), link: op.link };
      }
      if (["task.kpi.monthly", "hr.leave.applications.list", "hr.calendar.events.list"].includes(op.id)) {
        const records = projectRecords(op, result, req, checked.values);
        pending = null;
        return { status: "completed", reply: friendlyResult(op, op.id === "hr.calendar.events.list" ? records : records[0] || {}), link: op.link };
      }
      if (op.id === "worker.attendance.list") {
        const sourceRows = Array.isArray(result?.data) ? result.data : [];
        const [workers, projects] = await Promise.all([
          lookupRecords(req, "worker.list"),
          lookupRecords(req, "worker.project.list"),
        ]);
        const workerNames = new Map(workers.map(worker => [String(worker.id || ""), String(worker.fullName || "")]));
        const projectNames = new Map(projects.map(project => [String(project.id || ""), String(project.name || project.code || "")]));
        const rows = sourceRows.map((record: any) => {
          const workerId = String(record?.workerId?._id || record?.workerId || "");
          const projectId = String(record?.projectId?._id || record?.projectId || "");
          const checkInAt = record?.checkIn?.time;
          const checkOutAt = record?.checkOut?.time;
          return {
            workerName: workerNames.get(workerId) || "",
            projectName: projectNames.get(projectId) || "",
            date: record?.date,
            ...(checkInAt ? { checkInAt: checkInAt instanceof Date ? checkInAt.toISOString() : String(checkInAt) } : {}),
            ...(checkOutAt ? { checkOutAt: checkOutAt instanceof Date ? checkOutAt.toISOString() : String(checkOutAt) } : {}),
            status: record?.status,
            workedMinutes: record?.workedMinutes,
            note: record?.note,
          };
        });
        pending = null;
        return { status: "completed", reply: friendlyResult(op, rows), link: op.link };
      }
      if (op.id === "worker.labor.contract.detail" || op.id === "worker.labor.contract.history") {
        const decorated = await addWorkerNamesToContractResult(req, result?.data ?? result);
        pending = null;
        return { status: "completed", reply: friendlyResult(op, decorated), link: op.link };
      }
      pending = null;
      return { status: "completed", reply: friendlyResult(op, result?.data ?? result), link: op.link };
    }
    if (op.method === "GET" && !forceRawRead) {
      const rows = await dispatch(checked.values, () => lookupRecords(req, op.id, String(values.search || ""), values));
      pending = null;
      return { status: "completed", reply: friendlyResult(op, rows), link: op.link };
    }
    const result = await dispatch(checked.values);
    if (op.adapter === "contract" || op.rawResponse) {
      if (op.id === "worker.partner.kpi.set" && result?.data && typeof result.data === "object" && !Array.isArray(result.data)) {
        const partnerLabel = pending?.preview.values.find(item => /đối tác lao động/i.test(item.label))?.value;
        const partnerName = typeof partnerLabel === "string" ? partnerLabel.split(" — ")[0].trim() : undefined;
        pending = null;
        return { status: "completed", reply: friendlyResult(op, { ...result.data, ...(partnerName ? { partnerName } : {}) }), link: op.link };
      }
      const created = result?.data ?? result;
      if (op.id.startsWith("omni-inbox.leads.link-") && created && typeof created === "object" && !Array.isArray(created)) {
        const targetField = op.fields.find(field => field.key === "targetRecordId");
        const targetLabel = targetField && pending?.preview.values.find(item => item.label === targetField.label)?.value;
        const targetRecordName = typeof targetLabel === "string" ? targetLabel.split(" — ", 1)[0].trim() : "";
        pending = null;
        return { status: "completed", reply: friendlyResult(op, { ...created, ...(targetRecordName ? { targetRecordName } : {}) }), link: op.link };
      }
      pending = null;
      if (["worker.labor.contract.create", "worker.labor.contract.update", "worker.labor.contract.renew"].includes(op.id)) {
        const decorated = await addWorkerNamesToContractResult(req, created);
        return { status: "completed", reply: friendlyResult(op, decorated), link: op.link };
      }
      if (op.id === "worker.attendance.update") {
        const names = await workerProjectDisplayNames(req, created?.workerId, created?.projectId);
        const checkInAt = created?.checkIn?.time;
        const checkOutAt = created?.checkOut?.time;
        return { status: "completed", reply: friendlyResult(op, {
          ...created,
          ...names,
          ...(checkInAt ? { checkInAt: checkInAt instanceof Date ? checkInAt.toISOString() : String(checkInAt) } : {}),
          ...(checkOutAt ? { checkOutAt: checkOutAt instanceof Date ? checkOutAt.toISOString() : String(checkOutAt) } : {}),
        }), link: op.link };
      }
      if (op.id === "worker.attendance.mark") {
        const names = await workerProjectDisplayNames(req, checked.values.workerId, checked.values.projectId);
        return { status: "completed", reply: friendlyResult(op, {
          ...created,
          ...names,
        }), link: op.link };
      }
      return { status: "completed", reply: friendlyResult(op, created), link: op.link };
    }
    const records = projectRecords(op, result, req, checked.values);
    const deletedEmployeeName = op.id === "employee.delete"
      ? pending?.preview?.values?.find((item: { label?: string }) => item.label === op.fields.find(field => field.key === "id")?.label)?.value
      : undefined;
    pending = null;
    return { status: "completed", reply: friendlyResult(op, records[0] || {})
      + (op.id === "employee.create" ? "\n\nHồ sơ cũng đã có tài khoản đăng nhập với vai trò nhân viên." : "")
      + (op.id === "employee.delete" && typeof deletedEmployeeName === "string" && deletedEmployeeName.trim()
        ? `\n\nĐã xóa tài khoản của ${deletedEmployeeName.trim()}.` : ""), link: op.link };
  };

  const prepare = async (actionId: string, provided: Record<string, unknown>, forceConfirmation = false, intent = input.text || "", selectedReferenceKeys: string[] = [], forceRawRead = false, requestReason?: string, skippedSelectionKeys: string[] = []): Promise<AssistantReply> => {
    if (input.assistantScope === "quotation" && operationById(actionId)?.module !== "quotation") {
      return quotationScopeReply();
    }
    if (isBusinessExcelRequest(intent) && operationById(actionId)?.method !== "GET") {
      throw new AssistantError("Bạn cho mình biết danh sách và bộ lọc cần xuất Excel nhé. Chưa thực hiện thay đổi dữ liệu nào.", 422);
    }
    if ((input.attachment || input.conversationUpload || input.conversationUploads?.length) && operationById(actionId)?.method !== "GET") forceConfirmation = true;
    if (input.attachment) {
      const targetOp = operationById(actionId);
      if (targetOp?.method === "POST" && targetOp.path === "/students") {
        const previewOp = ASSISTANT_OPERATIONS.find(candidate => candidate.method === "POST" && candidate.path === "/students/bulk-preview");
        const bulkOp = ASSISTANT_OPERATIONS.find(candidate => candidate.method === "POST" && candidate.path === "/students/bulk");
        actionId = /\b(?:kiem tra|xem truoc|preview)\b/.test(normalizeAssistantText(intent)) && previewOp ? previewOp.id : (bulkOp?.id || "student.bulk.create");
      } else if (targetOp?.id === "worker.create" || (targetOp?.method === "POST" && targetOp.path === "/worker-management/workers")) {
        const bulkOp = ASSISTANT_OPERATIONS.find(candidate => candidate.method === "POST" && candidate.path === "/worker-management/workers/bulk");
        actionId = bulkOp?.id || "worker.bulk.create";
      } else if (targetOp?.method === "POST" && targetOp.path === "/partners") {
        const bulkOp = ASSISTANT_OPERATIONS.find(candidate => candidate.method === "POST" && candidate.path === "/partners/bulk");
        actionId = bulkOp?.id || "partner.bulk.create";
      } else if (targetOp?.id === "quotation.catalog.create") {
        actionId = "quotation.catalog.import";
      } else if (["healthcare.patient.create", "healthcare.visit.create"].includes(targetOp?.id || "")) {
        actionId = "healthcare.import.preview";
        provided.path_kind = targetOp?.id === "healthcare.visit.create" ? "visits" : "patients";
      } else if (targetOp?.id === "payroll.period.input.update") {
        actionId = "payroll.period.inputs.bulk";
      }
    }
    const requestedOperation = operationById(actionId);
    if (requestedOperation?.method === "PATCH" && requestedOperation.path === "/partners/:id") {
      const normalizedIntent = normalizePartnerIntent(intent);
      if (/(?:thong tin (?:chuyen khoan|tai khoan)|chuyen khoan|bank account|bank details)/.test(normalizedIntent)) actionId = "partner.bank-details.update";
      else if (/(?:cau hinh hoa hong|hoa hong|commission)/.test(normalizedIntent)) actionId = "partner.commission.update";
    }
    fallbackOperation = operationById(actionId);
    const op = await assertOperation(req, actionId);
    const workflow = await currentWorkflow(req, actionId);
    if (quotationDocumentCreates.has(actionId) && input.text && !input.previewId && !input.decision) {
      const labeled = extractPendingLabeledAnswers(workflow, {}, input.text, true);
      for (const [key, value] of Object.entries(labeled || {})) {
        if (isBlank(provided[key])) provided = { ...provided, [key]: value };
      }
    }
    provided = normalizeAcceptanceValues(op, provided, input.text || "");
    let requestWorkflow = workflowForRequest(op, workflow, intent);
    let requestOperation = operationForRequest(op, intent);
    const previousPending = pending?.actionId === actionId && pending.intent === intent ? pending : undefined;
    forceConfirmation ||= Boolean(previousPending?.confirmationDetails?.attachmentReview);
    const explicitReferenceKeys = new Set(pending?.actionId === actionId ? pending.explicitReferenceKeys || [] : []);
    for (const key of selectedReferenceKeys) explicitReferenceKeys.add(key);
    const contextualValues = normalizeStructuredAssistantValues(op, provided, previousPending?.provided);
    if (op.id === "student.batch.update") {
      const searchKey = referenceSearchKey("path_id");
      const classSearch = String(contextualValues.path_id ?? contextualValues[searchKey] ?? "").trim();
      if (!explicitReferenceKeys.has("path_id")) {
        // Keep requested edits while asking the user to select the target class.
        // The path label is only a search term until an explicit reference is chosen.
        delete contextualValues.path_id;
        if (classSearch) contextualValues[searchKey] = classSearch;
      } else {
        delete contextualValues[searchKey];
      }
    }
    if (op.id === "training.create") {
      const skippedContent = trainingContentSkipFields(input.text || "");
      const bareSkip = /^(?:bo qua|khong can(?: nua)?|chua co|chua can|khong them)(?: ca hai| het)?[.!? ]*$/.test(normalizeAssistantText(input.text || ""));
      for (const key of skippedContent) {
        if (!bareSkip || isBlank(contextualValues[key])) contextualValues[key] = "[]";
      }
    }
    const creatorName = String(req.user?.displayName || req.user?.email || "iGen Academy");
    const trainingInstructorIsDefault = op.id === "training.create"
      && isBlank(contextualValues.instructor);
    if (trainingInstructorIsDefault) contextualValues.instructor = creatorName;
    if (previousPending?.awaitingPathReferenceKeys?.length === 1 && input.text?.trim() && !selectedReferenceKeys.length) {
      const key = previousPending.awaitingPathReferenceKeys[0];
      if (isBlank(contextualValues[key])) contextualValues[key] = input.text.trim();
    }
    let attachmentSummary = previousPending?.attachmentSummary;
    let ignoredAttachmentColumns: string[] = [];
    if (input.attachment) {
      try {
        const mapped = op.id === "healthcare.import.preview" ? healthcareAttachment(input.attachment) : mapAssistantTableAttachment(op, input.attachment);
        ignoredAttachmentColumns = "ignoredColumns" in mapped ? mapped.ignoredColumns || [] : [];
        if (!mapped.rowCount) return { status: "unsupported", reply: `Tệp ${input.attachment.fileName} chưa có dòng dữ liệu để nhập. Chưa có dữ liệu nào thay đổi.` };
        contextualValues[mapped.fieldKey] = JSON.stringify(mapped.rows);
        if (op.id === "healthcare.import.preview") contextualValues.filename = input.attachment.fileName;
        attachmentSummary = { fieldKey: mapped.fieldKey, fileName: input.attachment.fileName, rowCount: mapped.rowCount };
      } catch (error) {
        return { status: "unsupported", reply: `${(error as Error).message} Chưa có dữ liệu nào thay đổi.` };
      }
    }
    const skippedReferenceKeys = new Set(previousPending?.skippedReferenceKeys || []);
    for (const key of skippedSelectionKeys) {
      skippedReferenceKeys.add(key);
      if (op.fields.some(field => field.key === key)) delete contextualValues[key];
    }
    if (input.skipReferenceKeys?.length) {
      const groups = new Map((previousPending?.referenceSelections || []).map(group => [group.key, group]));
      for (const key of input.skipReferenceKeys) {
        const group = groups.get(key);
        if (!group || group.required || input.referenceSelections?.[key]?.length) throw new AssistantError("Lựa chọn bỏ qua không còn hợp lệ cho thao tác này. Bạn chọn lại giúp mình nhé.");
        skippedReferenceKeys.add(key);
        if (op.fields.some(field => field.key === key)) delete contextualValues[key];
      }
    }
    for (const key of skippedReferenceTargets(input.text || "", op, previousPending?.awaitingReferenceKeys || [], previousPending?.awaitingReferenceLabels)) {
      skippedReferenceKeys.add(key);
      delete contextualValues[key];
    }
    for (const field of op.fields) if (contextualValues[field.key] !== undefined && String(contextualValues[field.key]).trim()) skippedReferenceKeys.delete(field.key);
    const selectedBranchField = op.fields.find(field => field.source === "query"
      && (field.apiKey === "branchId" || op.module === "inventory" && field.apiKey === "targetBranch"));
    const requestBranchHeader = req.headers?.["x-branch-id"] || req.headers?.["X-Branch-Id"];
    const activeInventoryBranch = op.module === "inventory"
      ? req.user?.branchId || (typeof requestBranchHeader === "string" ? requestBranchHeader : "")
      : req.user?.branchId || "";
    if (op.id !== "employee.count" && activeInventoryBranch && selectedBranchField && contextualValues[selectedBranchField.key] === undefined) {
      contextualValues[selectedBranchField.key] = activeInventoryBranch;
    }
    const selectedValues = inferCustomerQuoteMode(
      op,
      inferCustomWorkHoursMode(op, inferTaskDeadline(op, contextualValues, intent), intent, input.text || intent),
      input.text || "",
      previousPending?.provided?.__assistantQuotationMode,
      previousPending?.provided,
    );
    if (fixedResourceTypeForRequest(op, intent)) delete selectedValues.type;
    if (op.id === "retail.coupon.create" && selectedValues.targetType === "all_customers") delete selectedValues.customerId;
    const kpiPeriodWasDefaulted = op.id === "worker.partner.kpi.set"
      && previousPending?.defaultedKeys?.includes("periodAnchor") === true
      && String(previousPending.provided.periodAnchor || "") === String(selectedValues.periodAnchor || "");
    const kpiPeriodDefaulted = op.id === "worker.partner.kpi.set"
      && (isBlank(selectedValues.periodAnchor) || kpiPeriodWasDefaulted);
    if (op.id === "worker.partner.kpi.set" && isBlank(selectedValues.periodAnchor)) {
      selectedValues.periodAnchor = `${new Date().toISOString().slice(0, 7)}-01`;
    }
    requireExplicitReceiptItemSelections(op, selectedValues, explicitReferenceKeys);
    if (op.analysis && op.fields.some(field => field.key === "query_periodAnchor") && isBlank(selectedValues.query_periodAnchor)) {
      const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit" }).formatToParts(new Date());
      selectedValues.query_periodAnchor = `${parts.find(part => part.type === "year")!.value}-${parts.find(part => part.type === "month")!.value}-01`;
    }
    let inheritedUpdateFields: string[] = [];
    // The retail API treats manualOrderDiscount as the canonical discount input.
    // An explicit edit using its older alias must win over the saved value.
    if (op.id === "retail.order.draft.update" && selectedValues.orderDiscount !== undefined && selectedValues.manualOrderDiscount === undefined) {
      selectedValues.manualOrderDiscount = selectedValues.orderDiscount;
    }
    const preflightSelectingPartialTarget = op.partialUpdate && op.fields.some(field => field.source === "path" && isBlank(selectedValues[field.key]));
    const preflightWorkflow = preflightSelectingPartialTarget
      ? { ...requestWorkflow, fields: requestWorkflow.fields.filter(field => field.source === "path" || field.source === "query") }
      : requestWorkflow;
    const preflightValues = Object.fromEntries(Object.entries(selectedValues).filter(([key]) =>
      !key.startsWith("__assistant") && (!preflightSelectingPartialTarget || preflightWorkflow.fields.some(field => field.key === key))));
    const preflight = collectValues(preflightWorkflow, preflightValues);
    const preflightHasMissingNonReference = preflight.missing.some(label =>
      !preflightWorkflow.fields.some(field => field.reference && field.label === label));
    const shapeHasRequiredReference = (shape: NonNullable<AssistantField["structure"]>): boolean => Boolean(
      (shape.reference && shape.required)
      || (shape.items && shapeHasRequiredReference(shape.items))
      || Object.values(shape.keys || {}).some(shapeHasRequiredReference),
    );
    const structuredValue = (value: unknown) => {
      if (typeof value !== "string") return value;
      try { return JSON.parse(value); } catch { return value; }
    };
    const shapeHasMissingRequiredReference = (shape: NonNullable<AssistantField["structure"]>, rawValue: unknown): boolean => {
      const value = structuredValue(rawValue);
      if (shape.reference && shape.required && isBlank(value)) return true;
      if (shape.items) {
        if (Array.isArray(value)) return value.length === 0
          ? shapeHasRequiredReference(shape.items)
          : value.some(item => shapeHasMissingRequiredReference(shape.items!, item));
        if (isBlank(value)) return shapeHasRequiredReference(shape.items);
      }
      if (shape.keys) {
        if (isBlank(value)) return Object.values(shape.keys).some(shapeHasRequiredReference);
        if (typeof value === "object" && value !== null && !Array.isArray(value)) {
          return Object.entries(shape.keys).some(([key, child]) => shapeHasMissingRequiredReference(child, (value as Record<string, unknown>)[key]));
        }
      }
      return false;
    };
    const shapeHasSuppliedReference = (shape: NonNullable<AssistantField["structure"]>, rawValue: unknown): boolean => {
      const value = structuredValue(rawValue);
      if (shape.reference && !isBlank(value)) return true;
      if (shape.items && Array.isArray(value) && value.some(item => shapeHasSuppliedReference(shape.items!, item))) return true;
      if (shape.keys && typeof value === "object" && value !== null && !Array.isArray(value)
        && Object.entries(shape.keys).some(([key, child]) => shapeHasSuppliedReference(child, (value as Record<string, unknown>)[key]))) return true;
      return false;
    };
    const requiredReferenceNeedsChoice = op.fields.some(field => {
      if (usesProductSelection(op.id) && field.key === "items") {
        return selectedValues.__assistantQuotationMode === "manual"
          && Boolean(field.structure && shapeHasMissingRequiredReference(field.structure, selectedValues[field.key]));
      }
      return Boolean((field.reference && (field.required || field.systemRequired) && isBlank(selectedValues[field.key]))
        || (field.structure && shapeHasMissingRequiredReference(field.structure, selectedValues[field.key])));
    });
    const hasSuppliedReference = op.fields.some(field => field.reference
      && !isBlank(provided[field.key]) && !isBlank(selectedValues[field.key]))
      || op.fields.some(field => field.structure && shapeHasSuppliedReference(field.structure, selectedValues[field.key]));
    const hasSpecificWorkflowEdit = op.id === "hr.workflow.update" && !isBlank(selectedValues.workflowAction);
    const updateNeedsDetails = ["PATCH", "PUT"].includes(op.method)
      && !hasUpdatePayload(op, selectedValues)
      && !hasSpecificWorkflowEdit;
    // Resolve references after core details are clear, except when an explicit
    // or required reference is needed to clarify the request. An empty update
    // must first specify what should change. Required values still block dispatch.
    const choosingAdditions = op.id === "quotation.quote.update" && updateNeedsDetails
      && /\bthem\b/.test(normalizeAssistantText(intent)) && !/\bngoai bang gia\b/.test(normalizeAssistantText(intent));
    const canResolveReferences = (!updateNeedsDetails || choosingAdditions)
      && (!preflightHasMissingNonReference || requiredReferenceNeedsChoice || hasSuppliedReference);
    if (canResolveReferences) {
      Object.assign(selectedValues, await resolveNamedReferenceSelectors(req, op, selectedValues));
    }
    const requestedPartialChanges = op.partialUpdate ? structuredClone(selectedValues) : undefined;
    const selectingPartialTarget = op.partialUpdate && op.fields.some(field => field.source === "path" && isBlank(selectedValues[field.key]));
    if (selectingPartialTarget) {
      // Select the record first. Its existing configuration supplies untouched required fields.
      requestWorkflow = { ...requestWorkflow, fields: requestWorkflow.fields.filter(field => field.source === "path" || field.source === "query") };
      requestOperation = { ...requestOperation, fields: requestOperation.fields.filter(field => field.source === "path" || field.source === "query") };
    }
    if (canResolveReferences && op.partialUpdate && hasUpdatePayload(op, selectedValues)
      && op.fields.filter(field => field.source === "path").every(field => !isBlank(selectedValues[field.key]))) {
      const existingReference = await resolveReferences(req, { ...op, fields: op.fields.filter(field => field.source === "path" || field.source === "query") }, selectedValues as Record<string, AssistantValue>);
      if (existingReference.errors.length) throw new AssistantError(existingReference.errors.join("\n"));
      let existing: Record<string, unknown>;
      try { existing = JSON.parse(String(existingReference.values.__assistantExistingRecord || "")); }
      catch { throw new AssistantError("Chưa đọc được cấu hình hiện tại để giữ nguyên các phần không thay đổi."); }
      const hydrated = hydratePartialUpdate(op, existing, selectedValues as Record<string, AssistantValue>);
      Object.assign(selectedValues, hydrated.values);
      inheritedUpdateFields = hydrated.inherited;
    }
    for (const key of populatedNestedReferenceKeys(op, selectedValues)) skippedReferenceKeys.delete(key);
    const publicValues = Object.fromEntries(Object.entries(selectedValues).filter(([key]) => !key.startsWith("__assistant") && (!selectingPartialTarget || requestWorkflow.fields.some(field => field.key === key))));
    let collected = collectValues(requestWorkflow, publicValues);
    collected.defaulted.push(...inheritedUpdateFields.filter(key => !collected.defaulted.includes(key)));
    if (kpiPeriodDefaulted && !collected.defaulted.includes("periodAnchor")) collected.defaulted.push("periodAnchor");
    const missingWorkHours = missingCustomWorkHoursLabels(op, collected.values);
    collected.missing.push(...missingWorkHours.filter(label => !collected.missing.includes(label)));
    if (trainingInstructorIsDefault && !collected.defaulted.includes("instructor")) collected.defaulted.push("instructor");
    const id = randomUUID();
    const referenceInput = {
      ...collected.values,
      ...(op.module === "quotation" && (selectedValues.__assistantDeferExport === true || /\b(?:chua|khoan|dung|khong)\s+(?:can\s+)?(?:xuat|tao)\s+(?:file|tep)\b/.test(normalizeAssistantText([intent, input.text].join(" ")))) ? { __assistantDeferExport: true } : {}),
      ...(typeof selectedValues.__assistantQuotationSuggested === "string" ? { __assistantQuotationSuggested: selectedValues.__assistantQuotationSuggested } : {}),
    };
    const references: Awaited<ReturnType<typeof resolveReferences>> = canResolveReferences
      ? await resolveReferences(req, requestOperation, referenceInput)
      : {
        values: referenceInput,
        labels: {},
        errors: [],
        unresolvedReferenceKeys: [],
        unresolvedReferenceErrors: {},
        confirmationDetails: {},
      };
    if (op.id === "quotation.acceptance.create" && input.text && !input.acceptanceLines) {
      const form = quotationAcceptanceFormFromValues({ ...references.values, lines: selectedValues.lines });
      if (form) {
        const rows = form.lines.map(line => ({ lineIndex: line.lineIndex, acceptedQuantity: line.acceptedQuantity, acceptedDetails: line.acceptedDetails }));
        let changed = false;
        const rowErrors: string[] = [];
        for (const match of input.text.matchAll(acceptanceReceivedRow)) {
          const name = normalizeAssistantText(match[1]);
          const quantity = Number(match[2].replace(",", "."));
          const found = form.lines.filter(line => [line.name, line.sku].some(label => label && normalizeAssistantText(label) === name));
          if (found.length !== 1 || quantity > found[0].contractQuantity) {
            rowErrors.push("Bạn kiểm tra lại tên hoặc mã SKU và số lượng của dòng " + match[1] + ".");
            continue;
          }
          rows[found[0].lineIndex].acceptedQuantity = quantity;
          changed = true;
        }
        if (changed) {
          references.values.lines = selectedValues.lines = JSON.stringify(rows);
          collected = collectValues(requestWorkflow, { ...publicValues, lines: selectedValues.lines });
          if (rows.every(row => row.acceptedQuantity === 0)) rowErrors.push("Cần ít nhất một sản phẩm có số lượng nghiệm thu lớn hơn 0.");
        }
        if (rowErrors.length) {
          const label = workflow.fields.find(field => field.key === "lines")!.label;
          collected.errors.push(...rowErrors.map(error => `${label}: ${error}`));
        }
      }
    }
    if (op.id === "quotation.contract.create" && references.labels.quoteId) {
      // Re-read inherited contacts on each turn. Only user edits belong in pending.provided.
      const contacts = Object.fromEntries(Object.entries(references.values).filter(([key]) => key.startsWith("customer")));
      collected = collectValues(requestWorkflow, { ...contacts, ...publicValues });
    }
    if (op.id === "quotation.contract.sign" && references.values.signedDate && isBlank(publicValues.signedDate)) {
      collected = collectValues(requestWorkflow, { ...publicValues, signedDate: references.values.signedDate });
    }
    const summarizedValue = (field: AssistantField, value: AssistantValue) => {
      const resolvedLabel = references.labels[field.key];
      if (attachmentSummary?.fieldKey === field.key) {
        const fileSummary = `${attachmentSummary.rowCount} dòng từ ${attachmentSummary.fileName}`;
        return resolvedLabel ? `${resolvedLabel} · ${fileSummary}` : fileSummary;
      }
      const optionLabel = field.options?.some(option => String(option) === String(value)) ? assistantOptionLabel(op, field, String(value)) : "";
      const displayValue = resolvedLabel || optionLabel || value;
      return safeAssistantPreviewFieldValue(field, value, assistantPreviewValue(op, field.key, displayValue));
    };
    const previewValues = workflow.fields.filter(f => collected.values[f.key] !== undefined
      && !(op.id === "quotation.acceptance.create" && f.key === "lines"))
      .map(f => ({ label: f.label, value: summarizedValue(f, collected.values[f.key]), defaulted: collected.defaulted.includes(f.key) }));
    if (op.path === "/inventory/catalog/products") {
      const suppliedVariant = collected.values.variant;
      let hasSku = false;
      if (typeof suppliedVariant === "string") {
        try { hasSku = Boolean(JSON.parse(suppliedVariant)?.sku); } catch { /* structured validation reports malformed input below */ }
      }
      if (!hasSku) previewValues.push({ label: "SKU đầu tiên", value: "Mã tự sinh. Tên và đơn vị theo sản phẩm. Chế độ kho theo thể loại. Thông số tùy chọn để trống", defaulted: true });
    }
    const preview: NonNullable<AssistantReply["action"]> = { id, requiresPassword: op.id === "employee.create", title: workflow.title, values: previewValues };
    if (usesProductSelection(op.id) && typeof references.values.__assistantEstimateLines === "string" && !references.errors.length) {
      if (op.id === "quotation.customer-quote.create") preview.customerQuote = true;
      preview.estimateLines = JSON.parse(references.values.__assistantEstimateLines);
    }
    if (op.id === "access.role-permissions.save" && typeof references.labels.permissions === "string") {
      try {
        const selectedNames = JSON.parse(references.labels.permissions);
        if (Array.isArray(selectedNames)) references.labels.permissions = selectedNames.map(value => String(value)).join("; ") || "Không cấp quyền nào";
      } catch { /* structured validation will keep malformed values from reaching the route */ }
    }
    const confirmationDetails = references.confirmationDetails || {};
    const retainedReason = requestReason || previousPending?.confirmationDetails?.requestReason?.[0]?.value;
    if (typeof retainedReason === "string" && retainedReason.trim()) {
      confirmationDetails.requestReason = [{ label: "Lý do", value: retainedReason.trim() }];
    }
    if (attachmentSummary) {
      confirmationDetails.attachmentRows = assistantTablePreview(op, attachmentSummary.fieldKey, references.values[attachmentSummary.fieldKey]);
      const previousIgnored = previousPending?.confirmationDetails?.ignoredAttachmentColumns;
      if (ignoredAttachmentColumns.length) confirmationDetails.ignoredAttachmentColumns = [{ label: "Cột chưa nhập", value: ignoredAttachmentColumns.join(", ") }];
      else if (previousIgnored) confirmationDetails.ignoredAttachmentColumns = previousIgnored;
    }
    if ((input.attachment || input.conversationUpload || input.conversationUploads?.length || previousPending?.confirmationDetails?.attachmentReview) && op.method !== "GET" && !op.readOnly) {
      confirmationDetails.attachmentReview = [{ label: "Dữ liệu từ tệp", value: "Bạn kiểm tra nội dung đã đọc từ tệp trước khi xác nhận nhé." }];
    }
    const acceptanceFinancialDetails = op.id === "quotation.acceptance.create"
      ? quotationAcceptanceFinancialDetails(references.values)
      : [];
    if (acceptanceFinancialDetails.length) confirmationDetails.acceptanceContractFinancials = acceptanceFinancialDetails;
    if (collected.missing.length && acceptanceFinancialDetails.length) preview.values.push(...acceptanceFinancialDetails.map(detail => ({ ...detail, defaulted: false })));
    // Keep partial structured input available to reference prompting if a
    // nested reference lookup fails. Missing required scalar siblings are
    // tracked separately by collectValues, so valid selected references can
    // still be resolved and retained across turns.
    const promptValues: Record<string, AssistantValue> = {
      ...references.values,
      ...(typeof selectedValues.__assistantQuotationMode === "string" ? { __assistantQuotationMode: selectedValues.__assistantQuotationMode } : {}),
    };
    const unresolvedReferenceKeys = new Set(references.unresolvedReferenceKeys || []);
    const failedPathReferenceKeys = op.fields
      .filter(field => field.source === "path" && field.reference && unresolvedReferenceKeys.has(field.key))
      .map(field => field.key);
    for (const key of failedPathReferenceKeys) {
      const failedValue = selectedValues[key];
      if (typeof failedValue === "string" && failedValue.trim()) promptValues[referenceSearchKey(key)] = failedValue;
      delete promptValues[key];
    }
    for (const field of op.fields) {
      if (field.type !== "json" || promptValues[field.key] !== undefined || typeof selectedValues[field.key] !== "string") continue;
      if (collected.errors.some(error => error.startsWith(`${field.label}:`))) {
        promptValues[field.key] = String(selectedValues[field.key]);
      }
    }
    const askBatchEditDetails = op.id === "student.batch.update"
      && explicitReferenceKeys.has("path_id")
      && !hasUpdatePayload(op, references.values);
    const relationshipPrompts = await missingReferencePrompts(
      req,
      requestOperation,
      requestWorkflow,
      promptValues,
      askBatchEditDetails ? "" : intent,
      skippedReferenceKeys,
      canResolveReferences ? undefined : async () => [],
      unresolvedReferenceKeys,
    );
    if (choosingAdditions && references.values.__assistantQuotationRecord && !references.errors.length) {
      const source = parseStructuredAssistantValue(references.values.__assistantQuotationRecord) as { kind?: string };
      const field: AssistantField = { key: "additions", label: "Sản phẩm cần thêm", type: "reference", reference: "quotation.catalog.list" };
      const options = await suggestReferenceOptions(req, op, field, references.values);
      if (options.length) {
        relationshipPrompts.prompts.push(field.label);
        relationshipPrompts.referenceSelections.push({ key: field.key, label: field.label, quotationProducts: true,
          hideProductQuantity: source.kind === "customer", required: true, multiple: true, options: assistantChoiceOptions(op, field, options) });
      }
    }
    const selectionLabels = new Set(relationshipPrompts.referenceSelections.map(selection => selection.label));
    if (relationshipPrompts.referenceSelections.some(selection => selection.key === "laborPolicyTypes")) {
      for (const key of ["official", "seasonal"]) {
        const field = op.fields.find(candidate => candidate.key === key);
        const enabled = field?.structure?.keys?.enabled;
        if (field && enabled) selectionLabels.add(`${field.label} · ${enabled.label || "enabled"}`);
      }
    }
    const recoveredReferenceKeys = new Set(relationshipPrompts.referenceSelections
      .filter(selection => unresolvedReferenceKeys.has(selection.key))
      .map(selection => selection.key));
    const recoveredReferenceErrors = new Set([...recoveredReferenceKeys]
      .map(key => references.unresolvedReferenceErrors?.[key])
      .filter((error): error is string => Boolean(error)));
    const visibleReferenceErrors = references.errors.filter(error => !recoveredReferenceErrors.has(error));
    const visibleCollectedErrors = collected.errors.filter(error => !relationshipPrompts.referenceSelections.some(selection => {
      if (!relationshipPrompts.optionSelectionKeys.has(selection.key)) return false;
      return error.startsWith(`${selection.label}:`) || error.startsWith(`${selection.label} ·`);
    }));
    if (op.id === "student.bulk.delete" && !collected.missing.length && !visibleCollectedErrors.length
      && !visibleReferenceErrors.length && !relationshipPrompts.prompts.length) {
      confirmationDetails.studentDeleteImpact = await previewStudentDeletion(req, references.values);
    }
    const receiptQuestion = inventoryReceiptFollowUpQuestion(op, collected.missing, relationshipPrompts.referenceSelections, relationshipPrompts.textPrompts);
    const trainingContentQuestion = trainingContentFollowUpQuestion(op, collected.missing);
    const customWorkHoursQuestion = customWorkHoursFollowUpQuestion(op, missingWorkHours);
    const customerQuoteQuestion = customerQuoteFollowUpQuestion(op, selectedValues, relationshipPrompts.referenceSelections);
    const trainingContentLabels = new Set(op.id === "training.create"
      ? ["lessons", "quizzes"].map(key => op.fields.find(field => field.key === key)?.label).filter((label): label is string => Boolean(label))
      : []);
    const trainingContentNeedsForm = op.id === "training.create" && (
      [...trainingContentLabels].some(label => collected.missing.includes(label))
      || collected.errors.some(error => [...trainingContentLabels].some(label => error.startsWith(`${label}:`))
        || /^(?:Bài giảng|Câu hỏi trắc nghiệm) · Mục \d+:/u.test(error))
    );
    const acceptanceLinesLabel = op.fields.find(field => field.key === "lines")?.label || "";
    const acceptanceForm = op.id === "quotation.acceptance.create"
      ? quotationAcceptanceFormFromValues(references.values)
      : undefined;
    const acceptanceLinesNeedForm = Boolean(acceptanceForm && (
      collected.missing.some(label => acceptanceLinesLabel && label.startsWith(acceptanceLinesLabel))
      || collected.errors.some(error => acceptanceLinesLabel && error.startsWith(`${acceptanceLinesLabel}:`))
    ));
    const receiptScalarLabels = op.id === "inventory.receipt.create"
      ? new Set(collected.missing.filter(label => /^items · Mục \d+ · (?:quantity|unitCost)$/u.test(label)))
      : new Set<string>();
    const customWorkHoursLabels = new Set(missingWorkHours);
    const missingWithoutReferenceLabels = collected.missing.filter(label => label !== customerQuoteMissingProductLabel && !(op.id === "quotation.estimate.direct" && label === "Sản phẩm dự toán") && !(acceptanceLinesNeedForm && label.startsWith(acceptanceLinesLabel)) && !trainingContentLabels.has(label) && !receiptScalarLabels.has(label) && !customWorkHoursLabels.has(label) && !selectionLabels.has(label) && !op.fields.some(field => field.reference && field.label === label && selectedValues[field.key] === undefined));
    pending = {
      id,
      actionId,
      provided: {
        ...(referenceInput.__assistantDeferExport ? { __assistantDeferExport: true } : {}),
        ...(typeof selectedValues.__assistantQuotationBudgetRequest === "string" ? { __assistantQuotationBudgetRequest: selectedValues.__assistantQuotationBudgetRequest } : {}),
        ...Object.fromEntries(Object.entries(requestedPartialChanges || selectedValues).filter(([key]) => (key === "__assistantQuotationMode" || op.fields.some(field => field.key === key)) && !unresolvedReferenceKeys.has(key) && !collected.defaulted.includes(key))),
        ...(typeof references.values.__assistantQuotationSuggested === "string" && !unresolvedReferenceKeys.has("sourceRequirements")
          ? { __assistantQuotationSuggested: references.values.__assistantQuotationSuggested }
          : {}),
      },
      intent,
      explicitReferenceKeys: [...explicitReferenceKeys],
      workflowVersion: workflow.version,
      preview,
      ...(attachmentSummary ? { attachmentSummary } : {}),
      confirmationDetails,
      awaitingReferenceKeys: relationshipPrompts.awaitingOptional,
      awaitingReferenceLabels: relationshipPrompts.awaitingLabels,
      awaitingPathReferenceKeys: failedPathReferenceKeys,
      skippedReferenceKeys: [...skippedReferenceKeys],
      referenceSelections: relationshipPrompts.referenceSelections,
      defaultedKeys: [...collected.defaulted],
      ...(forceGoalConfirmation && op.method !== "GET" && !op.readOnly ? { goalConfirmation: true } : {}),
    };
    if (collected.missing.length || collected.errors.length || references.errors.length || relationshipPrompts.prompts.length) {
      const lines = [
        ...(op.id === "payroll.reconciliation.schedule.update" && !collected.values.recurrence
          ? ["Lịch phát hành tự động hiện lặp hằng tháng, chưa hỗ trợ hẹn một lần vào ngày/tháng cụ thể. Bạn chọn Hằng tháng nếu muốn lặp vào ngày và giờ đã nêu nhé."] : []),
        ...(missingWithoutReferenceLabels.length ? [`Bạn bổ sung giúp mình các thông tin sau nhé:\n${missingWithoutReferenceLabels.map(label => `- ${label}`).join("\n")}`] : []),
        ...(updateNeedsDetails && !choosingAdditions ? [updateDetailsQuestion(op, intent, selectedValues)] : []),
        ...(customerQuoteQuestion ? [customerQuoteQuestion] : []),
        ...(receiptQuestion ? [receiptQuestion] : []),
        ...(customWorkHoursQuestion ? [customWorkHoursQuestion] : []),
        ...(trainingContentQuestion ? [trainingContentQuestion] : []),
        ...(acceptanceLinesNeedForm ? ["Bạn nhập khối lượng nghiệm thu cho từng sản phẩm trong bảng bên dưới nhé."] : []),
        ...(visibleCollectedErrors.length || visibleReferenceErrors.length ? [`Mình cần bạn kiểm tra lại một chút:\n${[...visibleCollectedErrors, ...visibleReferenceErrors].join("\n")}`] : []),
        ...(relationshipPrompts.textPrompts.length ? [relationshipPrompts.textPrompts.join("\n")] : []),
        ...(relationshipPrompts.referenceSelections.length && !customerQuoteQuestion
          ? [op.module === "student" ? "Bạn chọn thông tin trong danh sách bên dưới nhé." : "Mình đã tìm thấy lựa chọn phù hợp. Bạn chọn ngay bên dưới nhé."]
          : []),
      ];
      return { status: "collecting", reply: lines.join("\n"), action: preview,
        ...(usesProductSelection(op.id) ? { acceptsQuotationProducts: true } : {}),
        ...(relationshipPrompts.referenceSelections.length ? { referenceSelections: relationshipPrompts.referenceSelections } : {}),
        ...(trainingContentNeedsForm ? { trainingContentForm: trainingContentFormFromValues(selectedValues) } : {}),
        ...(acceptanceLinesNeedForm && acceptanceForm ? { quotationAcceptanceForm: acceptanceForm } : {}),
      };
    }
    if (["PATCH", "PUT"].includes(op.method) && !hasUpdatePayload(op, requestedPartialChanges || collected.values)) {
      if (op.path === "/inventory/catalog/variants/:id"
        && typeof references.values.path_id === "string"
        && typeof references.values.query_productId === "string") {
        pending.selectedProductVariant = {
          productId: references.values.query_productId,
          variantId: references.values.path_id,
        };
      }
      return { status: "collecting", reply: updateDetailsQuestion(op, intent, references.values), action: preview };
    }
    if (op.path === "/partners/:id" && /(?:thông tin (?:chuyển khoản|tài khoản)|chuyển khoản|cấu hình hoa hồng|hoa hồng|hoa hong|commission)/i.test(intent)) {
      const question = updateDetailsQuestion(op, intent, references.values);
      if (question !== "Bạn muốn mình cập nhật những thông tin nào?") return { status: "collecting", reply: question, action: preview };
    }
    pending.resolved = references.values;
    const editableFields = quotationPreviewFields(op, workflow, references.values, collected.defaulted);
    if (editableFields.length) preview.quotationFields = editableFields;
    preview.values = workflow.fields.filter(f => references.values[f.key] !== undefined
      && !(op.id === "quotation.acceptance.create" && f.key === "lines")).map(f => {
      const rawValue = references.values[f.key];
      const resolvedDisplayValue = attachmentSummary?.fieldKey === f.key
        ? [references.labels[f.key], `${attachmentSummary.rowCount} dòng từ ${attachmentSummary.fileName}`].filter(Boolean).join(" · ")
        : references.labels[f.key] || (f.options?.includes(String(rawValue)) ? assistantOptionLabel(op, f, String(rawValue)) : rawValue);
      const displayValue = assistantPreviewValue(op, f.key, resolvedDisplayValue);
      return { label: f.label, value: safeAssistantPreviewFieldValue(f, rawValue, displayValue), defaulted: collected.defaulted.includes(f.key) };
    });
    preview.values.push(...Object.values(confirmationDetails).flat().map(detail => ({ label: detail.label, value: hideInternalAssistantIds(detail.value), defaulted: false })));
    if (op.path === "/inventory/catalog/products") {
      const suppliedVariant = references.values.variant;
      let hasSku = false;
      if (typeof suppliedVariant === "string") {
        try { hasSku = Boolean(JSON.parse(suppliedVariant)?.sku); } catch { /* structured validation reports malformed input below */ }
      }
      if (!hasSku) preview.values.push({ label: "SKU đầu tiên", value: "Mã tự sinh. Tên và đơn vị theo sản phẩm. Chế độ kho theo thể loại. Thông số tùy chọn để trống", defaulted: true });
    }
    if (op.optionalPathFields?.includes("id") && references.labels.path_id) preview.values.push({ label: "Ca POS", value: references.labels.path_id, defaulted: false });
    if (((await getSettings(req)).alwaysConfirm && op.method !== "GET" && !op.readOnly) || workflow.requireConfirmation || forceConfirmation
      || forceGoalConfirmation && op.method !== "GET" && !op.readOnly || op.id === "employee.create") return { status: "confirmation", reply: op.id === "employee.create"
      ? "Thông tin nhân sự đã đủ rồi. Bạn nhập mật khẩu khởi tạo vào ô bảo mật trong bản xem trước nhé. Đừng gửi mật khẩu trong tin nhắn."
      : op.id === "access.role-permissions.save"
        ? "Thao tác này sẽ thay toàn bộ quyền của vai trò và áp dụng cho mọi tài khoản đang dùng vai trò đó. Bạn kiểm tra lại danh sách quyền trong bản xem trước rồi xác nhận giúp mình nhé."
        : op.id === "healthcare.patient.bulk-delete"
          ? "Thao tác này sẽ xóa các bệnh nhân đã chọn cùng toàn bộ lượt khám, lịch hẹn và công việc chăm sóc liên quan. Bạn kiểm tra từng hồ sơ và số dữ liệu sẽ xóa trong bản xem trước, rồi xác nhận để thực hiện nhé."
        : "Bạn kiểm tra thông tin bên dưới nhé. Nếu đã đúng, bạn xác nhận để mình thực hiện.", action: preview,
      ...(op.id === "quotation.acceptance.create" && acceptanceForm?.lines.every(line => typeof line.acceptedQuantity === "number")
        ? { quotationAcceptanceForm: acceptanceForm }
        : {}),
    };
    return execute(op, workflow, references.values, undefined, intent, forceRawRead);
  };

  try {
    if (input.workflowSelection && (!activeWorkflowSelection || !submittedWorkflowOption
      || input.workflowSelection.id !== activeWorkflowSelection.id)) {
      throw new AssistantError("Lựa chọn thao tác đã hết hiệu lực. Bạn gửi lại yêu cầu để mình hiển thị các lựa chọn mới nhé.", 409);
    }
    if (input.conversationUploads?.length) {
      if (assistantMode !== "qa" || input.attachment || input.conversationUpload) {
        throw new AssistantError("Chỉ có thể gửi nhiều ảnh trong chế độ Trò chuyện.", 400);
      }
      conversationFile = await readAssistantConversationImages({ files: input.conversationUploads, req });
    } else if (input.conversationUpload) {
      conversationFile = await readAssistantConversationFile({ buffer: input.conversationUpload.buffer, fileName: input.conversationUpload.fileName, req });
    }
    const settings = await getSettings(req);
    responseRules = settings.responseRules || "";
    const memories = input.assistantScope !== "quotation" && (assistantMode === "work" || assistantMode === "qa") && input.text && settings.memoryEnabled ? await assistantMemoryContext(req, input.text) : [];
    const memoryAnswer = normalizeAssistantText(input.text || "").trim().replace(/[.!?]+$/, "");
    let previewReply: Awaited<ReturnType<typeof interpretPreviewReply>> | undefined;
    let cloneRevision: ReturnType<typeof reviseClonePreview>;
    let documentEdit: ReturnType<typeof quotationPreviewEdit>;
    const legalChatQuestion = input.legalMode !== false && assistantMode === "qa" && input.text && input.assistantScope !== "quotation"
      && !input.attachment && !conversationFile && !input.decision && !input.referenceSelections && !input.trainingContent && !input.acceptanceLines
      ? legalQuestionValues(input.text, session.messages, session.lastReply?.link, session.pending?.actionId === "legal.document.answer", input.legalMode)
      : null;
    const outsideModule = input.assistantScope === "quotation" && input.text && outsideQuotationModule(input.text);
    if (input.previewId) {
      if (!input.text || !pending?.resolved || pending.id !== input.previewId ||
          session.lastReply?.status !== "confirmation" || session.lastReply.action?.id !== pending.id) {
        throw new AssistantError("Bản xem trước đã thay đổi. Bạn mở lại bản hiện tại để kiểm tra nhé.", 409);
      }
      if (!outsideModule) {
        budget.plan();
        const previewOperation = operationById(pending.actionId);
        if (previewOperation?.module === "quotation") {
          if (pending.actionId.endsWith(".clone")) {
            cloneRevision = reviseClonePreview(input.text, pending.provided, pending.resolved.__assistantQuotationRecord);
          }
          if (!cloneRevision) documentEdit = quotationPreviewEdit(input.text, pending.resolved, previewOperation, session.lastReply.reply);
        }
        previewReply = cloneRevision || documentEdit ? { intent: "edit" } : await interpretPreviewReply(input.text, pending.preview, session.lastReply.reply, session.messages, undefined, input.assistantScope);
        if (previewReply.intent === "confirm" || previewReply.intent === "cancel") {
          input.decision = { id: pending.id, confirmed: previewReply.intent === "confirm" };
        }
      }
    }
    const naturalWorkflowSelectionAnswer = activeWorkflowSelection && input.text && !input.workflowSelection
      ? resolvePendingReferenceSelectionAnswer(input.text, [workflowSelectionReferenceGroup(activeWorkflowSelection)])
      : null;
    const naturalWorkflowSelectionValue = naturalWorkflowSelectionAnswer?.ambiguousKeys.includes("workflowAction")
      ? undefined : naturalWorkflowSelectionAnswer?.selections.workflowAction?.length === 1
        ? naturalWorkflowSelectionAnswer.selections.workflowAction[0] : undefined;
    const selectedWorkflowActionId = submittedWorkflowOption?.value || naturalWorkflowSelectionValue;
    const pendingOptionAnswer = assistantMode === "work" && !input.referenceSelections && !input.skipReferenceKeys?.length
      && input.text && pending?.referenceSelections?.length
      && ["collecting", "failed"].includes(session.lastReply?.status || "")
      ? resolvePendingReferenceSelectionAnswer(input.text, pending.referenceSelections)
      : null;
    const retryCurrentFile = assistantMode === "work" && !activeWorkflowSelection && !input.attachment && !conversationFile
      && (!pending || (pending.actionId === "quotation.contract.export" && !pending.provided.path_id && !pending.resolved))
      && /^(?:tao|xuat|ket xuat) lai (?:file|tep)(?: hop dong)?(?: nay)?(?: di| nhe| giup (?:toi|minh))?[.!]*$/.test(normalizeAssistantText(input.text || ""))
      ? await createdQuotationFileRetryFollowUp(req, input.conversationId) : null;
    const signCreatedContract = assistantMode === "work" && (input.assistantScope === "quotation" || input.moduleContext === "quotation")
      && !input.attachment && !conversationFile && /^(?:giup (?:toi|minh) )?(?:(?:xac nhan|danh dau) (?:da )?)?ky hop dong (?:vua|moi) (?:tao|lap)(?: xong)?(?: di| nhe)?[.!]*$/.test(normalizeAssistantText(input.text || ""));
    const acceptCurrentContract = assistantMode === "work" && (input.assistantScope === "quotation" || input.moduleContext === "quotation")
      && !input.attachment && !conversationFile && /^(?:tao|lap) (?:bien ban )?nghiem thu (?:tu |cho )?hop dong (?:tren|nay|do|vua ky)(?: di| nhe)?[.!]*$/.test(normalizeAssistantText(input.text || ""));
    const choosingProducts = assistantMode === "work" && pending && !pending.resolved && usesProductSelection(pending.actionId)
      && input.text && !input.attachment && !conversationFile && !input.conversationUpload && !input.conversationUploads?.length;
    const manualAnswer = choosingProducts && !pending?.referenceSelections?.some(group => group.key === "items")
      ? manualProductAnswer(input.text!) : undefined;
    if (outsideModule || previewReply?.intent === "outside_quotation") {
      reply = quotationScopeReply();
    } else if (pending && choosingProducts && (manualAnswer || /^(?:tai lai|thu lai|lam moi)(?: danh sach)? (?:mau(?: du toan)?|san pham|bang gia)[.!]*$/.test(normalizeAssistantText(input.text!)))) {
      reply = await prepare(pending.actionId, { ...pending.provided, ...manualAnswer }, false, pending.intent);
    } else if (acceptCurrentContract) {
      const previous = await latestCompletedAction(req, input.conversationId);
      const source = previous?.actionId === "quotation.contract.create" ? await lastCreatedContract(req, input.conversationId)
        : previous?.actionId?.startsWith("quotation.contract.") ? previous.payload : undefined;
      const draft = pending?.actionId === "quotation.acceptance.create" ? pending.provided : {};
      const values = !draft.contractId && source && /^[a-f\d]{24}$/i.test(String(source.path_id)) && source.targetBranch
        && (!draft.targetBranch || draft.targetBranch === source.targetBranch)
        ? { ...draft, contractId: source.path_id, targetBranch: source.targetBranch } : draft;
      remainingRequests = [];
      activeWorkflowSelection = undefined;
      reply = await prepare("quotation.acceptance.create", values, true, input.text);
    } else if (signCreatedContract) {
      remainingRequests = [];
      activeWorkflowSelection = undefined;
      reply = await prepare("quotation.contract.sign", await lastCreatedContract(req, input.conversationId), true, input.text);
    } else if (retryCurrentFile?.actionId === "quotation.contract.export" && (!pending || !pending.provided.targetBranch || pending.provided.targetBranch === retryCurrentFile.values.targetBranch)) {
      reply = await prepare(retryCurrentFile.actionId, { ...pending?.provided, ...retryCurrentFile.values }, false, input.text);
    } else if (legalChatQuestion) {
      reply = await prepare("legal.document.answer", legalChatQuestion, false, input.text);
    } else if (assistantMode === "qa") {
      if (!input.text || input.decision || input.referenceSelections || input.trainingContent || input.acceptanceLines) {
        throw new AssistantError("Tab Trò chuyện cần có nội dung tin nhắn.");
      }
      const qaInput = {
        question: input.text,
        ...(conversationFile ? {
          documentContext: conversationFile.documentContext,
          ...(conversationFile.visualAttachments?.length ? { visualAttachments: conversationFile.visualAttachments } : {}),
        } : input.attachment ? { documentContext: {
          title: input.attachment.fileName,
          version: 1,
          content: { type: "uploaded-table", headers: input.attachment.headers, rows: input.attachment.rows },
        } } : {}),
        messages: session.messages as { role: "user" | "assistant"; content: string }[],
        instructions: [settings?.instructions || "", projectInstructions].filter(Boolean).join("\n\nChỉ dẫn của dự án:\n"),
        responseRules,
        memories,
        sessionMemory,
        explainPreviousAssistantReply: Boolean(session.lastReply?.reply && isAssistantReplyExplanationRequest(input.text)),
      };
      const answer = input.deepResearch
        ? await answerAssistantResearchQuestion(qaInput, "deep")
        : await answerAssistantChatTurn(qaInput);
      reply = { status: "completed", ...answer };
    } else if (pending && previewReply && ["unclear", "hold", "question"].includes(previewReply.intent)) {
      reply = { status: "confirmation", action: pending.preview, quotationAcceptanceForm: session.lastReply?.quotationAcceptanceForm, reply: previewReply.intent === "hold"
        ? "Mình giữ bản này. Khi muốn tiếp tục, bạn xác nhận nhé."
        : previewReply.answer || "Bạn muốn thực hiện theo bản đang hiển thị hay cần chỉnh chi tiết nào trước?" };
    } else if (pending && cloneRevision) {
      reply = "values" in cloneRevision
        ? await prepare(pending.actionId, cloneRevision.values, true, pending.intent)
        : { status: "confirmation", action: pending.preview, reply: cloneRevision.message };
    } else if (pending && documentEdit) {
      if (documentEdit.changes) {
        const revised = { ...pending.provided, ...documentEdit.changes };
        if (documentEdit.changes.contractId && documentEdit.changes.contractId !== pending.provided.contractId) delete revised.lines;
        reply = await prepare(pending.actionId, revised, true, pending.intent);
      } else reply = { status: "confirmation", action: pending.preview, quotationAcceptanceForm: session.lastReply?.quotationAcceptanceForm, reply: documentEdit.message };
    } else if (pending && input.text && previewReply?.intent === "edit") {
      const workflow = await currentWorkflow(req, pending.actionId);
      const quotationEdit = workflow.module === "quotation";
      const editInstructions = [settings.instructions, quotationEdit && "Đọc lời nhắn theo bản đang xem và câu hỏi gần nhất, kể cả viết tắt, thiếu dấu, chỉ nêu giá trị mới, đổi ý giữa câu hoặc gộp nhiều thay đổi. Giữ giá trị cuối cùng người dùng chọn rõ ràng cho mỗi mục. Với danh sách, bảo toàn mọi dòng còn lại. Nếu mục tiêu, dòng sản phẩm, bên ký hay giá trị còn mơ hồ, trả clarification hỏi cụ thể và values rỗng."].filter(Boolean).join("\n");
      const edit = await interpretRequest(input.text, [workflow], { actionId: pending.actionId, values: pending.provided, intent: pending.intent,
        ...(quotationEdit ? { previewFields: pending.preview.values.filter(field => !field.defaulted), question: session.lastReply?.reply,
          acceptanceLines: session.lastReply?.quotationAcceptanceForm?.lines } : {}) },
        session.messages as any, editInstructions, memories, sessionMemory, [workflow.module], false, true, input.moduleContext);
      if (!(quotationEdit && edit.clarification?.trim()) && edit.actionId === pending.actionId && Object.keys(edit.values || {}).length) {
        const revised = quotationEdit && pending.actionId.endsWith(".clone")
          ? mergeCloneChanges(pending.provided, cloneModifiers(input.text, edit.values))
          : { ...pending.provided, ...edit.values };
        if (pending.actionId === "quotation.acceptance.create" && edit.values.contractId && edit.values.contractId !== pending.provided.contractId) delete revised.lines;
        reply = await prepare(pending.actionId, revised, true, pending.intent);
      } else reply = { status: "confirmation", action: pending.preview, quotationAcceptanceForm: session.lastReply?.quotationAcceptanceForm,
          reply: (quotationEdit && edit.clarification) || "Bạn muốn sửa mục nào và đổi thành giá trị gì?" };
    } else if ((pendingChoiceExplanationRequested || previousReplyExplanationRequested) && !input.decision && !input.referenceSelections
      && !input.workflowSelection && !input.skipReferenceKeys?.length && !input.trainingContent && !input.acceptanceLines
      && (pendingChoiceQuestion || !Object.keys(pendingOptionAnswer?.selections || {}).length)
      && (pendingChoiceQuestion || !naturalWorkflowSelectionValue)) {
      const pendingChoiceContext = (pendingChoiceExplanationRequested ? pendingChoiceGroups : []).map(group => ({
        label: group.label,
        required: group.required,
        multiple: group.multiple,
        options: group.options.map(option => option.label),
      }));
      let explanation: string;
      try {
        explanation = await answerAssistantChatMessage({
          question: input.text || "",
          messages: session.messages as { role: "user" | "assistant"; content: string }[],
          instructions: [settings?.instructions || "", ...(input.assistantScope === "quotation" ? [quotationWorkflowInstructions, "Chỉ giải thích lựa chọn và câu trả lời trong phân hệ Báo giá."] : []), projectInstructions].filter(Boolean).join("\n"),
          responseRules,
          memories,
          sessionMemory,
          quotationOnly: input.assistantScope === "quotation",
          pendingChoiceContext,
          explainPreviousAssistantReply: previousReplyExplanationRequested,
        });
      } catch {
        explanation = pendingChoiceExplanationRequested
          ? "Mình chưa giải thích được rõ các phương án lúc này. Bạn nói rõ muốn hỏi phương án nào nhé."
          : "Mình chưa giải thích được câu trả lời trước lúc này. Bạn cho biết phần nào cần làm rõ nhé.";
      }
      if (input.assistantScope === "quotation" && explanation === quotationScopeNotice) throw new QuotationScopeError(quotationScopeNotice);
      needsIntentClarification = true;
      const interactionStillPending = Boolean(pending || activeWorkflowSelection);
      reply = {
        status: "collecting",
        reply: `${explanation}${interactionStillPending
          ? "\n\nYêu cầu trước vẫn được giữ. Bạn có thể tiếp tục bổ sung thông tin hoặc chọn phương án bên dưới khi sẵn sàng."
          : ""}`,
        ...(pending?.preview ? { action: pending.preview } : {}),
        ...(pending?.referenceSelections?.length ? { referenceSelections: pending.referenceSelections } : {}),
        ...(activeWorkflowSelection ? { workflowSelection: activeWorkflowSelection } : {}),
      };
      if (!interactionStillPending) reply.status = "completed";
    } else if (input.assistantScope !== "quotation" && (memoryCommand !== null || forgetMemoryCommand !== null)
      && !await canPersonalizeAssistant(req)) {
      pendingMemoryProposal = "";
      reply = { status: "completed", reply: personalizationMessage };
    } else if (input.assistantScope !== "quotation" && pendingMemoryProposal && !pending && /^(?:co|dong y|ghi nho|luu|vang|ok|khong|bo qua|huy)$/.test(memoryAnswer)) {
      if (/^(?:khong|bo qua|huy)$/.test(memoryAnswer)) {
        reply = { status: "completed", reply: "Mình không lưu cách gọi này." };
      } else if (!settings.memoryEnabled) {
        reply = { status: "completed", reply: "Ghi nhớ đang tắt nên mình chưa lưu cách gọi này." };
      } else {
        await saveAssistantMemory(req, pendingMemoryProposal, "explicit");
        reply = { status: "completed", reply: "Mình đã lưu cách gọi này vào ghi nhớ riêng của bạn." };
      }
      pendingMemoryProposal = "";
    } else if (input.assistantScope !== "quotation" && forgetMemoryCommand !== null) {
      pendingMemoryProposal = "";
      const deleted = await forgetAssistantMemoryByContent(req, forgetMemoryCommand);
      reply = {
        status: "completed",
        reply: deleted ? "Mình đã quên ghi nhớ đó khỏi tài khoản của bạn." : "Mình chưa tìm thấy ghi nhớ trùng khớp. Bạn có thể xem và xóa mục trong Cài đặt trợ lý > Ghi nhớ.",
      };
    } else if (input.assistantScope !== "quotation" && memoryCommand !== null) {
      if (!settings.memoryEnabled) {
        reply = { status: "completed", reply: "Ghi nhớ đang tắt. Bạn có thể bật lại trong Cài đặt trợ lý để AI dùng các ghi nhớ của tài khoản." };
      } else {
        const saved = await saveAssistantMemory(req, memoryCommand, "explicit");
        reply = { status: "completed", reply: `${saved.created ? "Mình đã ghi nhớ" : "Mình đã cập nhật ghi nhớ"} cho tài khoản của bạn: ${saved.item.content}. Bạn có thể xem, sửa hoặc xóa trong Cài đặt trợ lý > Ghi nhớ.` };
      }
    } else if (input.assistantScope !== "quotation" && assistantMode === "work" && !pending && !pendingDocumentRequest && !input.decision && !input.attachment && !conversationFile
      && input.text && legalQuestionValues(input.text, session.messages, session.lastReply?.link)) {
      reply = await prepare("legal.document.answer", legalQuestionValues(input.text, session.messages, session.lastReply?.link)!, false, input.text);
    } else if (input.decision) {
      if (!pending || pending.id !== input.decision.id || !pending.resolved) throw new AssistantError("Bản xem trước đã hết hiệu lực. Hãy gửi lại yêu cầu để kiểm tra.", 409);
      if (!input.decision.confirmed) { pending = null; reply = { status: "cancelled", reply: "Mình đã hủy thao tác theo yêu cầu. Dữ liệu chưa được thay đổi." }; }
      else {
        const workflow = await currentWorkflow(req, pending.actionId);
        fallbackOperation = operationById(pending.actionId);
        const operation = await assertOperation(req, pending.actionId);
        const confirmationValues = Object.fromEntries(Object.entries(pending.resolved)
          .filter(([key]) => operation.fields.some(field => field.key === key) && !operation.systemBodyFields?.includes(key)));
        // Versions are pinned by the server after the user-facing JSON has been
        // validated. They must remain in execution, but are not editable fields.
        if (["payroll.period.inputs.bulk", "payroll.period.line-overrides.bulk"].includes(operation.id) && typeof confirmationValues.rows === "string") {
          try {
            const rows = JSON.parse(confirmationValues.rows);
            if (Array.isArray(rows)) confirmationValues.rows = JSON.stringify(rows.map((row: any) => {
              const { expectedVersion: _expectedVersion, ...visible } = row;
              return visible;
            }));
          } catch { /* collectValues reports invalid JSON */ }
        }
        const confirmationValidation = collectValues(workflowForRequest(operation, workflow, pending.intent), confirmationValues);
        reply = workflow.version !== pending.workflowVersion
          ? await prepare(pending.actionId, pending.provided, true, pending.intent)
          : missingCustomWorkHoursLabels(operation, pending.resolved).length
            || confirmationValidation.missing.length
            || confirmationValidation.errors.length
            ? await prepare(pending.actionId, pending.provided, true, pending.intent)
          : pending.preview.requiresPassword && !input.decision.password
            ? { status: "confirmation", reply: "Bạn nhập lại mật khẩu khởi tạo trong ô bảo mật giúp mình nhé. Mật khẩu sẽ không được giữ lại nếu tải lại trang.", action: pending.preview }
          : await execute(operation, workflow, pending.resolved, input.decision.password);
      }
    } else if (input.referenceSelections || input.skipReferenceKeys?.length) {
      if (!pending || !pending.referenceSelections?.length) throw new AssistantError("Danh sách lựa chọn đã hết hiệu lực. Bạn gửi lại yêu cầu để mình tìm lựa chọn mới nhé.");
      const operation = await assertOperation(req, pending.actionId);
      const workflow = await currentWorkflow(req, pending.actionId);
      if (workflow.version !== pending.workflowVersion) {
        reply = await prepare(pending.actionId, pending.provided, false, pending.intent);
      } else {
        const selections = input.referenceSelections || {};
        const applied = applyReferenceSelections(pending, operation, selections, input.skipReferenceKeys || []);
        if (input.quotationProducts) {
          const rows = input.quotationProducts;
          const adding = operation.id === "quotation.quote.update";
          const key = adding ? "additions" : "items";
          const chosen = selections[key] || [];
          if ((!adding && !usesProductSelection(operation.id)) || !chosen.length || rows.length !== chosen.length || new Set(chosen).size !== chosen.length
            || rows.some((row, index) => row.value !== chosen[index] || !Number.isFinite(row.quantity) || row.quantity <= 0 || row.quantity > 1e6
              || (row.note !== undefined && (typeof row.note !== "string" || row.note.length > 500)))) {
            throw new AssistantError("Bạn kiểm tra lại sản phẩm, số lượng và ghi chú đã chọn nhé.");
          }
          applied.provided[key] = JSON.stringify(rows.map(({ value, quantity, note }) => ({ catalogItemId: value, quantity, ...(note?.trim() ? { note: note.trim() } : {}) })));
        }
        for (const key of applied.skipped) if (operation.fields.some(field => field.key === key)) delete applied.provided[key];
        reply = await prepare(pending.actionId, applied.provided, false, pending.intent, Object.keys(selections), false, undefined, applied.skipped);
      }
    } else if (pendingOptionAnswer && pending
      && (!Object.keys(pendingOptionAnswer.selections).length || pendingOptionAnswer.choiceOnly)) {
      const operation = await assertOperation(req, pending.actionId);
      const workflow = await currentWorkflow(req, pending.actionId);
      if (workflow.version !== pending.workflowVersion) {
        reply = await prepare(pending.actionId, pending.provided, false, pending.intent);
      } else if (pendingOptionAnswer.skipKeys.length) {
        const applied = applyReferenceSelections(pending, operation, pendingOptionAnswer.selections, pendingOptionAnswer.skipKeys, true);
        for (const key of applied.skipped) if (operation.fields.some(field => field.key === key)) delete applied.provided[key];
        const labeled = quotationDocumentCreates.has(pending.actionId)
          ? extractPendingLabeledAnswers(workflow, pending.provided as Record<string, AssistantValue>, input.text || "", true) : undefined;
        reply = await prepare(pending.actionId, { ...applied.provided, ...labeled }, false, pending.intent,
          Object.keys(pendingOptionAnswer.selections), false, undefined, applied.skipped);
      } else if (!Object.keys(pendingOptionAnswer.selections).length) {
        const unclearGroups = pending.referenceSelections.filter(group => pendingOptionAnswer.ambiguousKeys.includes(group.key));
        const labels = (unclearGroups.length ? unclearGroups : pending.referenceSelections).map(group => group.label);
        const template = unclearGroups.length === 1 && unclearGroups[0].key === "templateId" ? unclearGroups[0] : undefined;
        const labeledAnswers = extractPendingLabeledAnswers(workflow, pending.provided as Record<string, AssistantValue>, input.text || "", true);
        if (labeledAnswers) {
          reply = await prepare(pending.actionId, { ...pending.provided, ...labeledAnswers }, true, pending.intent);
        } else reply = {
          status: "collecting",
          reply: template?.options.length
            ? `Mình chưa tìm được đúng một mẫu khớp với lựa chọn của bạn. Các mẫu đang có gồm ${template.options.slice(0, 5).map(option => option.label).join(", ")}${template.options.length > 5 ? ", …" : ""}. Bạn muốn dùng mẫu nào?`
            : `Mình chưa xác định được lựa chọn cho ${labels.join(", ")}. Bạn chọn trong danh sách bên dưới hoặc gửi tên phương án cụ thể giúp mình nhé.`,
          action: pending.preview,
          referenceSelections: pending.referenceSelections,
        };
      } else {
        const applied = applyReferenceSelections(pending, operation, pendingOptionAnswer.selections, [], true);
        const labeledValues = extractPendingLabeledAnswers(workflow, pending.provided as Record<string, AssistantValue>, input.text || "", true);
        const provided = { ...applied.provided, ...(labeledValues || {}) };
        reply = await prepare(pending.actionId, provided, false, pending.intent, Object.keys(pendingOptionAnswer.selections));
      }
    } else if (input.quotationRevision) {
      const revision = input.quotationRevision;
      if (!pending?.resolved || !pending.actionId.startsWith("quotation.") || pending.id !== revision.previewId
        || session.lastReply?.status !== "confirmation") {
        throw new AssistantError("Hãy mở bản xem trước mới nhất để chỉnh sửa.", 409);
      }
      const revised: Record<string, unknown> = { ...pending.provided };
      if (revision.lines) {
        const form = quotationAcceptanceFormFromValues(pending.resolved);
        if (pending.actionId !== "quotation.acceptance.create" || !form || revision.lines.length !== form.lines.length
          || revision.lines.some((row, i) => row.lineIndex !== form.lines[i].lineIndex || !Number.isFinite(row.acceptedQuantity)
            || row.acceptedQuantity < 0 || row.acceptedQuantity > form.lines[i].contractQuantity)) {
          throw new AssistantError("Kiểm tra lại khối lượng từng dòng hợp đồng.");
        }
        revised.lines = JSON.stringify(revision.lines);
      } else {
        for (const [key, value] of Object.entries(revision.changes ?? {})) {
          const field = pending.preview.quotationFields?.find(f => f.key === key);
          if (!field || (value === null ? field.required : typeof value !== (field.type === "number" || field.type === "boolean" ? field.type : "string"))) {
            throw new AssistantError("Thông tin chỉnh sửa không hợp lệ.");
          }
          if (value === null) delete revised[key];
          else revised[key] = value;
        }
      }
      reply = await prepare(pending.actionId, revised, true, pending.intent);
    } else if (input.estimateRevision) {
      const revision = input.estimateRevision;
      if (!pending?.resolved || !usesProductSelection(pending.actionId) || pending.id !== revision.previewId
        || !pending.preview.estimateLines?.length || session.lastReply?.status !== "confirmation") {
        throw new AssistantError("Danh sách sản phẩm đã thay đổi. Hãy mở bản xem trước mới nhất.", 409);
      }
      const lines = pending.preview.estimateLines;
      const previous = pending.resolved.items ? JSON.parse(String(pending.resolved.items))
        : JSON.parse(String(pending.resolved.__assistantQuotationSuggested || "{}")).items;
      const items = revision.rows.map(row => {
        const original = row.position === undefined ? undefined : previous?.[row.position];
        if (row.position !== undefined && (!original?.catalogItemId || !lines[row.position] || lines[row.position].external)) {
          throw new AssistantError("Hãy kiểm tra lại dòng sản phẩm đã chọn.");
        }
        if (pending.preview.customerQuote && row.externalName) {
          if (!lines.some(line => line.external && line.name === row.externalName)) throw new AssistantError("Hãy chọn sản phẩm trong bảng giá.");
          return { externalName: row.externalName };
        }
        const price = row.unitPrice ?? original?.unitPrice;
        return {
          ...(row.externalName ? { externalName: row.externalName, unit: row.unit } : { catalogItemId: original?.catalogItemId || row.lookup }),
          quantity: pending.preview.customerQuote ? original?.quantity ?? 1 : row.quantity, ...(price !== undefined ? { unitPrice: price } : {}), ...(row.note?.trim() ? { note: row.note.trim() } : {}),
        };
      });
      const revised = { ...pending.provided, items: JSON.stringify(items) };
      reply = await prepare(pending.actionId, revised, true, pending.intent);
    } else if (input.acceptanceLines) {
      if (!pending || pending.actionId !== "quotation.acceptance.create") throw new AssistantError("Biểu mẫu khối lượng nghiệm thu đã hết hiệu lực. Gửi lại yêu cầu lập biên bản nghiệm thu giúp mình nhé.", 409);
      const provided = { ...pending.provided, lines: JSON.stringify(input.acceptanceLines.lines) };
      reply = await prepare(pending.actionId, provided, false, pending.intent);
    } else if (input.trainingContent) {
      if (!pending || pending.actionId !== "training.create") throw new AssistantError("Biểu mẫu bài giảng và câu hỏi đã hết hiệu lực. Bạn gửi lại yêu cầu tạo khóa đào tạo giúp mình nhé.", 409);
      const operation = await assertOperation(req, pending.actionId);
      const workflow = await currentWorkflow(req, pending.actionId);
      const provided = {
        ...pending.provided,
        lessons: JSON.stringify(input.trainingContent.lessons),
        quizzes: JSON.stringify(input.trainingContent.quizzes),
      };
      if (workflow.version !== pending.workflowVersion) {
        reply = await prepare(pending.actionId, provided, false, pending.intent);
      } else {
        reply = await prepare(operation.id, provided, false, pending.intent);
      }
    } else if (input.text && typeof session.lastReply?.reply === "string"
      && hasAssistantOptionalInformationPrompt(session.lastReply.reply)
      && /^(?:co|vang|dong y|duoc|ok|oke|khong|khong can|thoi|bo qua)(?: nhe| nha)?[.!?]?$/.test(normalizeAssistantText(input.text).trim())) {
      const declined = /^(?:khong|thoi|bo qua)/.test(normalizeAssistantText(input.text).trim());
      const followUp = declined ? null : await createdRecordFollowUp(req, input.conversationId);
      reply = declined ? { status: "completed", reply: "Được nhé, mình giữ nguyên thông tin vừa tạo." }
        : followUp && (input.assistantScope !== "quotation" || operationById(followUp.actionId)?.module === "quotation") ? await prepare(followUp.actionId, followUp.values, false, "Bổ sung thông tin vừa tạo")
        : followUp ? quotationScopeReply() : { status: "collecting", reply: "Được nhé. Bạn gửi giúp mình mục muốn bổ sung và nội dung cụ thể. Mình sẽ chuẩn bị bản cập nhật để bạn kiểm tra trước khi lưu." };
    } else if (activeWorkflowSelection && naturalWorkflowSelectionAnswer?.ambiguousKeys.includes("workflowAction")) {
      needsIntentClarification = true;
      reply = {
        status: "collecting",
        reply: "Mình chưa xác định được bạn muốn chọn thao tác nào. Bạn chọn một phương án bên dưới nhé.",
        workflowSelection: activeWorkflowSelection,
      };
    } else {
      availableWorkflows = await listWorkflows(req);
      let workflows = availableWorkflows.filter(w => w.enabled && (input.assistantScope !== "quotation" || w.module === "quotation"));
      const allowedWorkflowIds = activeWorkflowSelection?.options.map(option => option.value) || [];
      if (activeWorkflowSelection) {
        workflows = workflows.filter(workflow => allowedWorkflowIds.includes(workflow.actionId));
        if (selectedWorkflowActionId) {
          if (!workflows.some(workflow => workflow.actionId === selectedWorkflowActionId)) {
            throw new AssistantError("Thao tác đã chọn hiện không còn khả dụng. Bạn chọn một phương án khác bên dưới nhé.", 409);
          }
          workflows = workflows.filter(workflow => workflow.actionId === selectedWorkflowActionId);
        }
      }
      const missingInfoQuestion = input.assistantScope !== "quotation" && isMissingProfileInfoIntent(input.text || "");
      const laborPartnerUpdateRequest = input.assistantScope !== "quotation" && isLaborPartnerProfileUpdateIntent(input.text || "");
      const previousAction = missingInfoQuestion || laborPartnerUpdateRequest ? await latestCompletedAction(req, input.conversationId) : null;
      const hasLaborPartnerContext = Boolean(previousAction?.actionId && laborPartnerContextActionIds.has(previousAction.actionId));
      const mentionsAnotherPartnerType = /\b(?:doi tac|cong tac vien)\b/.test(normalizeAssistantText(input.text || ""));
      const laborPartnerProfileUpdate = laborPartnerUpdateRequest
        && (explicitlyMentionsLaborPartner(input.text || "") || (hasLaborPartnerContext && !mentionsAnotherPartnerType));
      const laborPartnerMissingInfo = isLaborPartnerMissingInfoIntent(input.text || "")
        || Boolean(missingInfoQuestion && hasLaborPartnerContext
          && !/\b(?:nguoi lao dong|ho so lao dong|nhan su|nhan vien)\b/.test(normalizeAssistantText(input.text || "")));
      const workerMissingInfo = input.assistantScope !== "quotation" && isWorkerMissingInfoIntent(input.text || "")
        || Boolean(missingInfoQuestion && previousAction?.actionId && workerCreateActionIds.has(previousAction.actionId) && !isLaborPartnerMissingInfoIntent(input.text || ""));
      const attachmentIntentHint = input.attachment
        ? `Tệp bảng đính kèm: ${input.attachment.fileName.replace(/\.[a-z0-9]+$/i, "").replace(/[_-]+/g, " ")}`
        : "";
      const resumesQueuedGoal = goalOrchestrationEnabled && !activeWorkflowSelection && !pending && remainingRequests.length > 0
        && Boolean(input.text && isAssistantGoalContinuation(input.text));
      const effectiveInputText = activeWorkflowSelection
        ? [remainingRequests[0], input.text?.trim()].filter(Boolean).join("\n")
        : resumesQueuedGoal ? remainingRequests[0]
        : input.text?.trim() || attachmentIntentHint;
      const knownModules = input.assistantScope === "quotation" ? ["quotation"] : [...new Set(availableWorkflows.map(workflow => workflow.module))];
      const canContinuePending = Boolean(pending && ["collecting", "failed"].includes(session.lastReply?.status || ""));
      const pendingWorkflow = canContinuePending
        ? workflows.find(workflow => workflow.enabled && workflow.actionId === pending!.actionId)
        : undefined;
      const pendingOptionSelectionKeys = pending && pendingWorkflow && pendingOptionAnswer && !pendingOptionAnswer.choiceOnly
        ? Object.keys(pendingOptionAnswer.selections)
        : [];
      const pendingOptionProvided = pending && pendingWorkflow && pendingOptionSelectionKeys.length
        ? applyReferenceSelections(pending, await assertOperation(req, pending.actionId), pendingOptionAnswer!.selections, [], true).provided
        : undefined;
      const pendingLabeledValues = pendingWorkflow && input.text
        ? extractPendingLabeledAnswers(pendingWorkflow, pending!.provided as Record<string, AssistantValue>, input.text, Boolean(pendingOptionSelectionKeys.length))
        : undefined;
      const pendingScalarValues = !pendingLabeledValues && pendingWorkflow && input.text
        ? extractPendingScalarAnswer(pendingWorkflow, pending!.provided as Record<string, AssistantValue>, input.text)
        : undefined;
      const pendingAnswerValues = pendingLabeledValues || pendingScalarValues;
      const normalizedAttachmentRequest = normalizeAssistantText(input.text || "");
      const explicitlyDeclinesAttachmentQuote = /\b(?:dung|khong|chua)\s+(?:(?:can|muon)\s+)?(?:tao|lap|them|len|soan)\b/.test(normalizedAttachmentRequest);
      const attachmentTarget = pending?.actionId || quotationIntent(input.text || "").actionId;
      const attachmentQuoteActionId = assistantMode === "work" && conversationFile && !explicitlyDeclinesAttachmentQuote
        && attachmentTarget && usesProductSelection(attachmentTarget) && (!pending || pending.provided?.__assistantQuotationMode === "file" || /^dinh kem\b/.test(normalizedAttachmentRequest))
        && workflows.some(workflow => workflow.enabled && workflow.actionId === attachmentTarget) ? attachmentTarget : undefined;
      let interpreted: Awaited<ReturnType<typeof interpretRequest>> | undefined = pending && pendingAnswerValues ? {
        actionId: pending.actionId,
        values: pendingAnswerValues,
        intentType: "workflow" as const,
        newRequest: false,
      } : attachmentQuoteActionId ? {
        actionId: attachmentQuoteActionId,
        values: {},
        intentType: "workflow" as const,
        newRequest: !pending,
      } : undefined;
      if (!interpreted) {
        budget.plan();
        interpreted = await interpretRequest(effectiveInputText, workflows, pending ? { actionId: pending.actionId, values: pending.provided, intent: pending.intent,
          ...(pending.actionId.startsWith("quotation.") ? { question: session.lastReply?.reply,
            choices: pending.referenceSelections?.map(group => ({ label: group.label, options: group.options.map(option => option.label) })) } : {}) } : null,
          session.messages as any, [settings?.instructions || "", projectInstructions, ...(input.assistantScope === "quotation" ? ["Hiểu cách nói tự nhiên, câu rút gọn, không dấu và việc đổi ý theo hồ sơ, câu hỏi và lựa chọn đang hiển thị. Giữ đủ điều kiện khi tra cứu hoặc thay đổi. Nếu có nhiều hồ sơ hoặc nhiều cách hiểu phù hợp, hỏi đúng chi tiết cần phân biệt."] : []), ...(shouldUseGoalContext() ? [assistantGoalInterpretationInstructions] : [])].filter(Boolean).join("\n"), memories, [sessionMemory, shouldUseGoalContext() ? assistantGoalModelContext(goalContext, remainingRequests, workflows) : "", remainingRequests.length ? `Các yêu cầu chưa hoàn tất (chỉ ngữ cảnh, không tự xác nhận): ${JSON.stringify(remainingRequests)}` : ""].filter(Boolean).join("\n"), knownModules, false, canContinuePending, input.moduleContext);
      }
      if (interpreted.resumeGoal && !pending && remainingRequests.length) {
        budget.plan();
        interpreted = await interpretRequest(remainingRequests[0], workflows, null, session.messages as any,
          [settings?.instructions || "", projectInstructions, ...(shouldUseGoalContext() ? [assistantGoalInterpretationInstructions] : [])].filter(Boolean).join("\n"),
          memories, [sessionMemory, shouldUseGoalContext() ? assistantGoalModelContext(goalContext, remainingRequests, workflows) : ""].filter(Boolean).join("\n"),
          knownModules, false, false, input.moduleContext);
        interpreted = { ...interpreted, newRequest: false };
      } else if (resumesQueuedGoal) {
        interpreted = { ...interpreted, newRequest: false };
      }
      const normalizedPendingSupplement = normalizeAssistantText(effectiveInputText);
      const looksLikeFieldAnswer = Boolean(effectiveInputText)
        && !isQuestionLikeAssistantReply(effectiveInputText)
        && !/\b(?:bao nhieu|o dau|tai sao|vi sao|cai nao|xem|tra cuu|thong ke|liet ke)\b/.test(normalizedPendingSupplement);
      const labeledPendingFieldAnswer = Boolean(pendingWorkflow && pending && input.text
        && isLabeledPendingFieldAnswer(pendingWorkflow, pending.provided as Record<string, AssistantValue>, input.text));
      if (!attachmentQuoteActionId && !pendingScalarValues && canContinuePending && pending && looksLikeFieldAnswer
        && (interpreted.actionId !== pending.actionId || !Object.keys(interpreted.values || {}).length || (labeledPendingFieldAnswer && interpreted.newRequest))
        && (!interpreted.newRequest || labeledPendingFieldAnswer) && !interpreted.cancel
        && interpreted.intentType !== "general_question" && interpreted.intentType !== "unsupported"
        && !interpreted.businessDiscovery) {
        if (pendingWorkflow) {
          budget.plan();
          const focusedContinuation = await interpretRequest(
            effectiveInputText,
            [pendingWorkflow],
            { actionId: pending.actionId, values: pending.provided, intent: pending.intent },
            session.messages as any,
            [settings?.instructions || "", projectInstructions, ...(shouldUseGoalContext() ? [assistantGoalInterpretationInstructions] : [])].filter(Boolean).join("\n"),
            memories,
            sessionMemory,
            knownModules,
            false,
            true,
            input.moduleContext,
          );
          if (focusedContinuation.actionId === pending.actionId && Object.keys(focusedContinuation.values || {}).length) {
            interpreted = { ...focusedContinuation, newRequest: false };
          } else if (labeledPendingFieldAnswer) {
            interpreted = { actionId: pending.actionId, values: {}, intentType: "workflow", newRequest: false };
          }
        }
      }
      const pendingOperationForImage = pending ? operationById(pending.actionId) : undefined;
      const imageContinuationActionId = pendingActionIdForImageContinuation({
        mode: assistantMode,
        hasVisualAttachments: Boolean(conversationFile?.visualAttachments?.length),
        pendingActionId: pending?.actionId,
        pendingStatus: session.lastReply?.status,
        pendingActionMethod: pendingOperationForImage?.method,
        pendingActionReadOnly: pendingOperationForImage?.readOnly,
        interpretedActionId: interpreted.actionId,
        interpretedNewRequest: interpreted.newRequest,
        interpretedCancelled: interpreted.cancel,
      });
      if (imageContinuationActionId) {
        interpreted = { ...interpreted, actionId: imageContinuationActionId, intentType: "workflow", newRequest: false };
      }
      if (activeWorkflowSelection && !interpreted.cancel) {
        if (selectedWorkflowActionId) {
          interpreted = { ...interpreted, actionId: selectedWorkflowActionId, intentType: "workflow", newRequest: false, remainingRequests: undefined };
        } else {
          if (interpreted.actionId && !allowedWorkflowIds.includes(interpreted.actionId)) {
            interpreted = { ...interpreted, actionId: null, intentType: "ambiguous", suggestedActionIds: allowedWorkflowIds };
          }
          interpreted = { ...interpreted, newRequest: false, remainingRequests: undefined };
        }
      }
      if (goalOrchestrationEnabled && interpreted.newRequest && !pending) {
        goalContext = startAssistantGoalContext(goalScope, input.text || effectiveInputText);
      }
      const correctsPendingReference = pending?.actionId === interpreted.actionId
        && Boolean(pending?.awaitingPathReferenceKeys?.length) && isReferenceCorrectionReply(input.text || "");
      replacedGoal = interpreted.newRequest === true && !correctsPendingReference;
      if (replacedGoal) {
        // Supersede the old preview before looking up or preparing the new action.
        // A failure in the new goal must never make the old confirmation valid again.
        pending = null;
        remainingRequests = [];
        forceGoalConfirmation = false;
        if (goalOrchestrationEnabled) goalContext = startAssistantGoalContext(goalScope, input.text || effectiveInputText);
      }
      if (interpreted.cancel) remainingRequests = [];
      if (interpreted.actionId || interpreted.newRequest) pendingMemoryProposal = "";
      if (interpreted.actionId && interpreted.remainingRequests && (!pending || interpreted.newRequest)) remainingRequests = interpreted.remainingRequests;
      if (remainingRequests.length && !pending) {
        forceGoalConfirmation = true;
        if (goalOrchestrationEnabled && !goalContext) goalContext = startAssistantGoalContext(goalScope, input.text || effectiveInputText);
      }
      const previousUserText = [...session.messages].reverse().find((message: any) => message?.role === "user" && typeof message.content === "string")?.content || "";
      const previousAssistantText = normalizeAssistantText(session.lastReply?.reply || "");
      const previousAssistantAskedForImage = /\b(?:gui|gui lai|dinh kem|tai len|chon)\b.{0,60}\b(?:anh|hinh|photo|image)\b/.test(previousAssistantText);
      const currentTurnOnlyResendsImage = Boolean(conversationFile?.visualAttachments?.length)
        && normalizeAssistantText(input.text || "") === normalizeAssistantText(`Đính kèm ${conversationFile.fileName}`);
      const quotationAttachmentAction = (text: string) => {
        const actionId = quotationIntent(text).actionId;
        return actionId
          && workflows.some(workflow => workflow.enabled && workflow.actionId === actionId)
          && operationById(actionId)?.assistantMetadata?.intent === "create"
          ? actionId
          : null;
      };
      const previousAttachmentActionCandidate = assistantMode === "work" && !pending && currentTurnOnlyResendsImage && previousAssistantAskedForImage
        ? directStudentRecordActionId(previousUserText, workflows) || directWorkerRecordActionId(previousUserText, workflows) || quotationAttachmentAction(previousUserText)
        : null;
      const previousRequestedAttachmentAction = operationById(previousAttachmentActionCandidate || "")?.assistantMetadata?.intent === "create"
        ? previousAttachmentActionCandidate
        : null;
      const currentRequestedAttachmentAction = assistantMode === "work" && Boolean(conversationFile?.visualAttachments?.length)
        ? quotationAttachmentAction(input.text || "")
        : null;
      const visualUploadCanResolveExplicitWrite = assistantMode === "work"
        && Boolean(conversationFile?.visualAttachments?.length)
        && (!interpreted.intentType || interpreted.intentType === "ambiguous" || Boolean(previousRequestedAttachmentAction) || Boolean(currentRequestedAttachmentAction));
      const explicitFileImportActionId = assistantMode === "work"
        && Boolean(input.attachment || conversationFile)
        && (!interpreted.intentType || interpreted.intentType === "ambiguous")
        ? directStudentRecordActionId(input.text || "", workflows)
          || directWorkerRecordActionId(input.text || "", workflows)
          || directPartnerRecordActionId(input.text || "", workflows)
        : null;
      if (!interpreted.actionId && !interpreted.cancel && !interpreted.businessDiscovery
        && (input.attachment && !interpreted.intentType || explicitFileImportActionId || visualUploadCanResolveExplicitWrite)) {
        // The filename is data, not an instruction to create or update a record.
        const combinedText = input.text || "";
        const fallbackActionId = previousRequestedAttachmentAction
          || currentRequestedAttachmentAction
          || explicitFileImportActionId
          || directStudentRecordActionId(combinedText, workflows)
          || directWorkerRecordActionId(combinedText, workflows);
        if (fallbackActionId) {
          interpreted.actionId = fallbackActionId;
          interpreted.intentType = "workflow";
        }
      }
      if (conversationFile && interpreted.actionId) {
        const selectedOperation = await assertOperation(req, interpreted.actionId);
        if (selectedOperation) {
          const attachmentRequestText = previousRequestedAttachmentAction
            ? [previousUserText, input.text || effectiveInputText].filter(Boolean).join("\n")
            : input.text || effectiveInputText;
          const attachmentValues = await extractAssistantAttachmentValues({
            requestText: attachmentRequestText,
            operation: selectedOperation,
            attachments: conversationFile.visualAttachments || [],
            ...(!conversationFile.visualAttachments?.length ? { documentContext: conversationFile.documentContext } : {}),
          });
          if (usesProductSelection(selectedOperation.id) && conversationFile.spreadsheetQuoteItems?.length) {
            if (conversationFile.spreadsheetQuoteItems.length > 100) throw new AssistantError("Một báo giá hỗ trợ tối đa 100 sản phẩm trong một lần.", 422);
            const direct = selectedOperation.id === "quotation.estimate.direct";
            const useCatalogPrices = /\b(?:dung|lay|theo) (?:gia |don gia )?(?:trong |tu |theo )?bang gia\b/.test(normalizeAssistantText(attachmentRequestText));
            attachmentValues.items = JSON.stringify(conversationFile.spreadsheetQuoteItems.map((item, index) => {
              const row = "Sản phẩm thứ " + (index + 1) + " (" + item.catalogItemId + ")";
              if (direct && item.invalidQuantity) throw new AssistantError(row + " cần số lượng lớn hơn 0 và không vượt quá 1.000.000. Hãy kiểm tra tệp.", 422);
              if (direct && item.invalidPrice && (item.external || !useCatalogPrices)) throw new AssistantError(row + " có đơn giá không hợp lệ. Hãy kiểm tra tệp.", 422);
              if (item.external && !direct) throw new AssistantError(row + " nằm ngoài bảng giá. Hãy chọn sản phẩm trong bảng giá để lập báo giá khách.", 422);
              return {
                ...(item.external ? { externalName: item.name || item.catalogItemId } : { catalogItemId: item.catalogItemId }),
                ...(direct && item.quantity !== undefined ? { quantity: item.quantity } : {}),
                ...(direct && item.unitPrice !== undefined && (item.external || !useCatalogPrices) ? { unitPrice: item.unitPrice } : {}),
                ...(item.note ? { note: item.note } : {}), ...(item.unit ? { unit: item.unit } : {}),
              };
            }));
          }
          for (const [key, value] of Object.entries(attachmentValues)) {
            if (key === "items" && usesProductSelection(selectedOperation.id) && conversationFile.spreadsheetQuoteItems?.length) {
              interpreted.values[key] = value;
            } else if (isBlank(interpreted.values[key])) interpreted.values[key] = value;
          }
        }
      }
      if (interpreted.actionId) {
        manualGuidanceContext = {
          text: input.text || effectiveInputText,
          module: operationById(interpreted.actionId)?.module,
        };
      }
      if (interpreted.cancel === true) {
        const hadPending = Boolean(pending || remainingRequests.length);
        pendingMemoryProposal = "";
        pending = null;
        reply = { status: "cancelled", reply: hadPending
          ? "Mình đã dừng yêu cầu đang chờ. Các bước đã hoàn tất không tự hoàn tác."
          : "Hiện không có thao tác nào đang chờ xác nhận. Các bước đã hoàn tất không tự hoàn tác. Bạn muốn hủy hoặc điều chỉnh bản ghi nào?" };
      }
      else if (input.assistantScope !== "quotation" && !interpreted.actionId && !pending && interpreted.memoryProposal && settings.memoryEnabled && !containsSensitiveMemoryContent(interpreted.memoryProposal)) {
        pendingMemoryProposal = interpreted.memoryProposal;
        needsIntentClarification = true;
        reply = { status: "collecting", reply: `Bạn có muốn mình ghi nhớ cách gọi này cho những lần sau không: “${pendingMemoryProposal}”?` };
      }
      else if (!interpreted.intentType && !interpreted.actionId && laborPartnerMissingInfo) {
        if (!workflows.some(workflow => workflow.actionId === "worker.partner.list")) {
          reply = unsupportedReply(input.text || "", operationById("worker.partner.list")?.module);
        } else {
          reply = await laborPartnerMissingInfoReply(req, input.text || "", previousAction);
        }
      }
      else if (!interpreted.intentType && !interpreted.actionId && laborPartnerProfileUpdate) {
        const operation = ASSISTANT_OPERATIONS.find(item => item.method === "PATCH" && item.path === "/worker-management/partners/:partnerId");
        const workflow = operation && workflows.find(candidate => candidate.actionId === operation.id);
        if (!operation || !workflow) {
          reply = unsupportedReply(input.text || "", operation?.module);
        } else {
          const pathField = operation.fields.find(field => field.source === "path" && field.apiKey === "partnerId");
          const contextualReference = hasLaborPartnerContext ? laborPartnerReferenceFromAction(previousAction) : "";
          const targetValues = interpreted.actionId === workflow.actionId
            ? interpreted.values
            : (await interpretRequest(input.text!, [workflow], contextualReference && pathField
              ? { actionId: workflow.actionId, values: { [pathField.key]: contextualReference } }
              : null, session.messages as any, settings?.instructions || "", memories, sessionMemory)).values;
          const continuing = pending?.actionId === workflow.actionId && !interpreted.newRequest;
          const provided = {
            ...(continuing ? pending!.provided : {}),
            ...(contextualReference && pathField ? { [pathField.key]: contextualReference } : {}),
            ...targetValues,
          };
          reply = await prepare(workflow.actionId, provided, false, continuing ? pending!.intent : input.text || "");
        }
      }
      else if (!interpreted.intentType && !interpreted.actionId && workerMissingInfo) {
        if (!workflows.some(workflow => workflow.actionId === "worker.list")) {
          reply = unsupportedReply(input.text || "", operationById("worker.list")?.module);
        } else {
          reply = await workerMissingInfoReply(req, input.conversationId, input.text || "");
        }
      }
      else if (!interpreted.intentType && !interpreted.actionId && (isPartnerDetailsIntent(input.text || "") || pending?.actionId === ASSISTANT_OPERATIONS.find(op => op.method === "GET" && op.path === "/partners/:id")?.id)) {
        const operation = ASSISTANT_OPERATIONS.find(op => op.method === "GET" && op.path === "/partners/:id");
        const workflow = operation && workflows.find(candidate => candidate.actionId === operation.id);
        if (!workflow) {
          reply = unsupportedReply(input.text || "", operation?.module);
        } else {
          const continuing = pending?.actionId === workflow.actionId && !interpreted.newRequest;
          const provided = { ...(continuing ? pending!.provided : {}), ...interpreted.values };
          const contextualReference = contextualPendingPartnerReference(input.text || "", pending);
          if (contextualReference && !provided.path_id) provided.path_id = contextualReference;
          reply = await prepare(workflow.actionId, provided, false, continuing ? pending!.intent : input.text || "");
        }
      }
      else if (!interpreted.intentType && !interpreted.actionId && (isEmployeeDetailsIntent(input.text || "") || pending?.actionId === "employee.detail")) {
        const actionId = "employee.detail";
        const workflow = workflows.find(candidate => candidate.actionId === actionId);
        if (!workflow) {
          reply = unsupportedReply(input.text || "", operationById(actionId)?.module);
        } else {
          const continuing = pending?.actionId === actionId && !interpreted.newRequest;
          const values = interpreted.actionId === actionId
            ? interpreted.values
            : continuing
              ? { search: input.text!.trim() }
              : (await interpretRequest(input.text!, [workflow], null, session.messages as any, settings?.instructions || "", memories, sessionMemory)).values;
          const provided = { ...(continuing ? pending!.provided : {}), ...values };
          reply = await prepare(actionId, provided, false, continuing ? pending!.intent : input.text || "");
        }
      }
      else if (!interpreted.intentType && !interpreted.actionId && (isPartnerBankUpdateIntent(input.text || ""))) {
        const actionId = "partner.bank-details.update";
        const workflow = workflows.find(candidate => candidate.actionId === actionId);
        if (!workflow) {
          reply = unsupportedReply(input.text || "", operationById(actionId)?.module);
        } else {
          const continuing = pending?.actionId === actionId && !interpreted.newRequest;
          const contextualReference = contextualPendingPartnerReference(input.text || "", pending);
          const interpretedOperation = operationById(interpreted.actionId || "");
          const genericPartnerUpdate = interpretedOperation?.method === "PATCH" && interpretedOperation.path === "/partners/:id";
          const values = interpreted.actionId === actionId || genericPartnerUpdate
            ? interpreted.values
            : (await interpretRequest(input.text!, [workflow], contextualReference ? { actionId, values: { path_id: contextualReference } } : null, session.messages as any, settings?.instructions || "", memories, sessionMemory)).values;
          const provided = { ...(continuing ? pending!.provided : {}), ...(contextualReference ? { path_id: contextualReference } : {}), ...values };
          reply = await prepare(actionId, provided, false, continuing ? pending!.intent : input.text || "");
        }
      }
      else if (!interpreted.intentType && !interpreted.actionId && (isCommissionLevelCreationIntent(input.text || "", Boolean(pendingPartnerReference(pending))))) {
        const operation = ASSISTANT_OPERATIONS.find(op => op.method === "POST" && op.path === "/partners/commission-levels");
        const workflow = operation && workflows.find(candidate => candidate.actionId === operation.id);
        if (workflow) {
          const continuing = pending?.actionId === workflow.actionId && !interpreted.newRequest;
          const provided = { ...(continuing ? pending!.provided : {}), ...interpreted.values };
          reply = await prepare(workflow.actionId, provided, false, continuing ? pending!.intent : input.text || "");
        } else {
          reply = unsupportedReply(input.text || "", operation?.module);
        }
      }
      else if (!interpreted.intentType && !interpreted.actionId && (isPartnerCommissionUpdateIntent(input.text || "", Boolean(pendingPartnerReference(pending))))) {
        const operation = ASSISTANT_OPERATIONS.find(op => op.id === "partner.commission.update");
        const workflow = operation && workflows.find(candidate => candidate.actionId === operation.id);
        if (!workflow) {
          reply = unsupportedReply(input.text || "", operation?.module);
        } else {
          const continuing = pending?.actionId === workflow.actionId && !interpreted.newRequest;
          const contextualReference = contextualPendingPartnerReference(input.text || "", pending);
          const interpretedOperation = operationById(interpreted.actionId || "");
          const genericPartnerUpdate = interpretedOperation?.method === "PATCH" && interpretedOperation.path === "/partners/:id";
          const values = interpreted.actionId === workflow.actionId || genericPartnerUpdate
            ? interpreted.values
            : (await interpretRequest(input.text!, [workflow], continuing ? { actionId: pending!.actionId, values: pending!.provided } : contextualReference ? { actionId: workflow.actionId, values: { path_id: contextualReference } } : null, session.messages as any, settings?.instructions || "", memories, sessionMemory)).values;
          const provided = { ...(continuing ? pending!.provided : {}), ...(contextualReference ? { path_id: contextualReference } : {}), ...values };
          reply = await prepare(genericPartnerUpdate ? interpreted.actionId! : workflow.actionId, provided, false, continuing ? pending!.intent : input.text || "");
        }
      }
      else if (interpreted.queryPlan?.length) {
        if (!validateReadRelations(interpreted.queryPlan, workflows)) {
          throw new AssistantError("Phép đối chiếu dữ liệu chưa được khai báo hoặc không cùng phạm vi. Mình chưa đọc nguồn nào.", 422);
        }
        const relationId = interpreted.queryPlan.find(query => query.relation)?.relation;
        const sources: Array<{ title: string; purpose: string; businessContext: Record<string, unknown>; rows: Array<Record<string, unknown>> }> = [];
        const sourceReplies: string[] = [];
        const sourceRowsByAction = new Map<string, Array<Record<string, unknown>>>();
        const sourceResultsByAction = new Map<string, unknown>();
        const relationRowsByAction = new Map<string, Array<Record<string, unknown>>>();
        const retailOverviewActionIds = new Set([
          "retail.report.summary", "retail.order.list", "retail.after-sale.list", "api.get.78da159ec226e07e",
          "retail.report.daily.summary", "retail.order.products.list", "inventory.stock-log.list",
        ]);
        const isRetailBusinessOverviewPlan = retailOverviewActionIds.size === interpreted.queryPlan.length
          && interpreted.queryPlan.every(query => retailOverviewActionIds.has(query.actionId));
        const retailCashierCancellationActionIds = new Set(["retail.report.cashier-ranking", "retail.order.cancelled.report"]);
        const isRetailCashierCancellationPlan = retailCashierCancellationActionIds.size === interpreted.queryPlan.length
          && interpreted.queryPlan.every(query => retailCashierCancellationActionIds.has(query.actionId));
        let blockedReply: AssistantReply | undefined;
        for (const [index, query] of interpreted.queryPlan.entries()) {
          const queryWorkflow = workflows.find(candidate => candidate.enabled && candidate.actionId === query.actionId);
          const queryOperation = operationById(query.actionId);
          if (!queryWorkflow || !queryOperation || !(queryOperation.method === "GET" || queryOperation.readOnly)
            || !["lookup", "report"].includes(queryOperation.assistantMetadata?.intent || "")) {
            throw new AssistantError("Kế hoạch tổng hợp không còn khớp với danh mục API đọc được cấp quyền. Mình chưa tổng hợp kết quả.", 403);
          }
          stepRequestId = `${input.requestId}:query:${index + 1}`;
          let queryReply: AssistantReply;
          const queryRequestText = compositeQueryRequestText(interpreted.requestCoverage, query, query.purpose);
          const relationSource = relationSourceFor(interpreted.queryPlan, query.actionId);
          try { queryReply = await prepare(query.actionId, query.values, false, queryRequestText, [], Boolean(relationSource)); }
          catch (error) {
            if (error instanceof AssistantError) throw error;
            throw new AssistantError(`Không đọc được đầy đủ nguồn “${queryWorkflow.title}”. Mình chưa tổng hợp kết quả.`, 502);
          }
          if (queryReply.status !== "completed") {
            blockedReply = queryReply;
            break;
          }
          sourceReplies.push(queryReply.reply);
          const queryCompletion = completion;
          if (!queryCompletion || queryCompletion.operation.id !== query.actionId) {
            throw new AssistantError(`Chưa nhận được kết quả đã xác minh từ “${queryWorkflow.title}”. Mình chưa tổng hợp dữ liệu.`, 502);
          }
          try {
            const rawRecords = relationSource
              ? await collectRelationRows(relationSource, queryOperation, queryCompletion.result, queryCompletion.values, async nextValues => {
                const nextReply = await prepare(query.actionId, nextValues, false, queryRequestText, [], true);
                if (nextReply.status !== "completed" || !completion || completion.operation.id !== query.actionId) {
                  throw new AssistantError(`Chưa đọc đủ các trang của nguồn “${queryWorkflow.title}”. Mình chưa đối chiếu kết quả.`, 502);
                }
                return completion.result;
              })
              : projectRecords(queryOperation, queryCompletion.result, req, queryCompletion.values) as Array<Record<string, unknown>>;
            if (rawRecords.length > 500) throw new AssistantError(`Nguồn “${queryWorkflow.title}” trả quá nhiều dòng để gửi an toàn cho AI tổng hợp. Hãy thu hẹp kỳ hoặc bộ lọc.`, 413);
            const rows = relationSource ? rawRecords : projectCompositeSourceData(rawRecords, query.resultFields, queryOperation);
            sourceRowsByAction.set(query.actionId, rows);
            if (relationSource) relationRowsByAction.set(query.actionId, rawRecords);
            sourceResultsByAction.set(query.actionId, queryCompletion.result);
            const replacedByDeterministicDerivation = isRetailBusinessOverviewPlan
              && ["retail.report.daily.summary", "retail.order.products.list", "inventory.stock-log.list"].includes(query.actionId);
            if (!replacedByDeterministicDerivation && !relationSource) sources.push({
                title: queryOperation.title,
                purpose: query.purpose,
                businessContext: buildAssistantAnalysisBusinessContext(queryOperation, query.resultFields),
                rows,
              });
          } catch (error) {
            if (error instanceof AssistantError) throw error;
            throw new AssistantError(`Không kiểm tra được dữ liệu trả về từ “${queryWorkflow.title}”. Mình chưa tổng hợp kết quả.`, 502);
          }
        }
        if (blockedReply) reply = blockedReply;
        else if (relationId) {
          reply = { status: "completed", reply: renderReadRelation(relationId, relationRowsByAction, input.text || "") };
          readResultSynthesized = true;
        }
        else if (isRetailCashierCancellationPlan) {
          const reportData = (value: unknown) => {
            const root = value && typeof value === "object" ? value as Record<string, any> : {};
            return root.data && typeof root.data === "object" ? root.data as Record<string, any> : root;
          };
          const cashierPlan = interpreted.queryPlan.find(query => query.actionId === "retail.report.cashier-ranking")!;
          const cancelledPlan = interpreted.queryPlan.find(query => query.actionId === "retail.order.cancelled.report")!;
          const cashierReport = reportData(sourceResultsByAction.get("retail.report.cashier-ranking"));
          const cancelledReport = reportData(sourceResultsByAction.get("retail.order.cancelled.report"));
          const cashiers = (Array.isArray(cashierReport.cashiers) ? cashierReport.cashiers : [])
            .filter((row: any) => row && typeof row.cashierName === "string" && Number.isFinite(Number(row.netSales)));
          const highestNetSales = cashiers.reduce((highest: number, row: any) => Math.max(highest, Number(row.netSales)), Number.NEGATIVE_INFINITY);
          const leaders = cashiers.filter((row: any) => Number(row.netSales) === highestNetSales)
            .sort((left: any, right: any) => left.cashierName.localeCompare(right.cashierName, "vi"));
          const cancelledOrders = Array.isArray(cancelledReport.items) ? cancelledReport.items : [];
          const cancelledTotal = Number.isSafeInteger(Number(cancelledReport.total)) && Number(cancelledReport.total) >= 0
            ? Number(cancelledReport.total) : cancelledOrders.length;
          const money = (value: unknown) => `${new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 }).format(Number(value) || 0)} ₫`;
          const count = (value: unknown) => new Intl.NumberFormat("vi-VN").format(Number(value) || 0);
          const date = (value: unknown) => typeof value === "string" ? formatAssistantTemporalValue(value) || value : "";
          const cashierRange = [cashierPlan.values.from, cashierPlan.values.to].map(date).filter(Boolean);
          const cancelledRange = [cancelledPlan.values.cancelledFrom, cancelledPlan.values.cancelledTo].map(date).filter(Boolean);
          const cashierPeriod = cashierRange.length === 2 ? cashierRange[0] === cashierRange[1] ? cashierRange[0] : `${cashierRange[0]} đến ${cashierRange[1]}` : "tháng được hỏi";
          const cancelledPeriod = cancelledRange.length === 2 ? cancelledRange[0] === cancelledRange[1] ? cancelledRange[0] : `${cancelledRange[0]} đến ${cancelledRange[1]}` : "ngày được hỏi";
          const rows: Array<Record<string, string>> = leaders.map((row: any) => ({
            "Nội dung": "Thu ngân có doanh số sau hoàn cao nhất",
            "Thu ngân": row.cashierName,
            "Doanh số sau hoàn": money(row.netSales),
            "Số đơn": count(row.orderCount),
          }));
          if (!leaders.length) rows.push({ "Nội dung": "Doanh số thu ngân", "Kết quả": "Không ghi nhận doanh số trong kỳ" });
          for (const value of cancelledOrders.slice(0, 50)) {
            const order = value && typeof value === "object" ? value as Record<string, any> : {};
            if (typeof order.orderCode !== "string") continue;
            rows.push({
              "Nội dung": "Đơn bị hủy",
              "Mã đơn": order.orderCode,
              "Lý do hủy": typeof order.cancelReason === "string" && order.cancelReason.trim() ? order.cancelReason.trim() : "Không ghi nhận lý do",
              ...(typeof order.cancelledByName === "string" && order.cancelledByName.trim() ? { "Người hủy": order.cancelledByName.trim() } : {}),
            });
          }
          const after = [`Ngày ${cancelledPeriod} có ${count(cancelledTotal)} đơn bị hủy.`,
            ...(cancelledTotal === 0 ? ["Không có đơn bị hủy nên không có lý do để liệt kê."] : []),
            ...(cancelledTotal > 50 ? [`Đang hiển thị lý do của 50 trong ${count(cancelledTotal)} đơn bị hủy.`] : [])];
          reply = { status: "completed", reply: formatAssistantResultTable(`Doanh số thu ngân tháng ${cashierPeriod} và đơn bị hủy ngày ${cancelledPeriod}`, rows, after) };
          readResultSynthesized = true;
        }
        else {
          try {
            const retailDaily = sourceRowsByAction.get("retail.report.daily.summary");
            const retailInventory = sourceRowsByAction.get("retail.order.products.list");
            const retailStockLogs = sourceRowsByAction.get("inventory.stock-log.list");
            const retailStockPlan = interpreted.queryPlan.find(query => query.actionId === "inventory.stock-log.list");
            const retailInventoryPlan = interpreted.queryPlan.find(query => query.actionId === "retail.order.products.list");
            if (retailDaily && retailInventory && retailStockLogs && retailStockPlan && retailInventoryPlan) {
              const responseListComplete = (result: unknown, projectedCount: number, limit: number) => {
                const root = result && typeof result === "object" ? result as Record<string, any> : {};
                const data = root.data && typeof root.data === "object" ? root.data as Record<string, any> : {};
                const totalValue = data.total ?? root.total ?? data.pagination?.total ?? root.pagination?.total;
                const total = typeof totalValue === "number" || (typeof totalValue === "string" && totalValue.trim()) ? Number(totalValue) : NaN;
                const rawItems = Array.isArray(result) ? result
                  : Array.isArray(root.data) ? root.data
                    : Array.isArray(data.items) ? data.items
                      : Array.isArray(data.records) ? data.records : undefined;
                const fetchedCount = rawItems?.length ?? projectedCount;
                return Number.isFinite(total) ? total <= projectedCount : fetchedCount < limit;
              };
              const queryLimit = (query: typeof retailInventoryPlan, fallback: number) => {
                const value = Number(query.values.query_limit ?? query.values.limit ?? fallback);
                return Number.isSafeInteger(value) && value > 0 ? value : fallback;
              };
              const stockStart = String(retailStockPlan.values.createdFrom || "");
              const monthStart = new Date(`${stockStart}T00:00:00.000Z`);
              const previousMonthEnd = Number.isNaN(monthStart.valueOf()) ? ""
                : new Date(Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
              const previousMonth = { from: stockStart, to: previousMonthEnd };
              const last30Plan = interpreted.queryPlan.find(query => query.actionId === "retail.report.daily.summary");
              const overview = deriveRetailBusinessOverviewRows({
                salesReportRows: retailDaily,
                inventoryRows: retailInventory,
                inventoryComplete: responseListComplete(sourceResultsByAction.get("retail.order.products.list"), retailInventory.length, queryLimit(retailInventoryPlan, 500)),
                stockLogRows: retailStockLogs,
                stockLogComplete: responseListComplete(sourceResultsByAction.get("inventory.stock-log.list"), retailStockLogs.length, queryLimit(retailStockPlan, 1000)),
                previousMonth,
                last30Days: {
                  from: String(last30Plan?.values.from || ""),
                  to: String(last30Plan?.values.to || ""),
                },
              });
              sources.push({
                title: "Dòng điện thoại chưa bán trong 30 ngày và tồn khả dụng hiện tại",
                purpose: "Máy chủ đã đối chiếu báo cáo bán với tất cả biến thể thuộc danh mục điện thoại tại chi nhánh, cộng tồn khả dụng theo dòng và chỉ liệt kê dòng có 0 lượt bán cùng tồn dương. Người dùng chưa đặt ngưỡng số lượng cho từ tồn nhiều nên liệt kê mọi dòng thỏa điều kiện, xếp tồn giảm dần.",
                businessContext: { derivedByServer: true, period: last30Plan?.values || {}, stockScope: "chi nhánh hiện tại" },
                rows: overview.zeroSoldPhoneStock,
              });
              sources.push({
                title: "Số phiếu xuất theo tháng trước",
                purpose: "Máy chủ lọc phiếu xuất thành công theo ngày giờ Việt Nam, đếm mỗi chứng từ một lần và tách riêng mục đích bán hàng với dùng nội bộ trong tháng trước.",
                businessContext: { derivedByServer: true, period: previousMonth },
                rows: overview.previousMonthIssues,
              });
              sources.push({
                title: "Phiếu xuất Redmi Note 14 trong 30 ngày qua",
                purpose: "Máy chủ chỉ giữ phiếu xuất thành công trong khoảng 30 ngày đã nêu và khớp dòng Redmi Note 14; người nhận lấy từ khách hàng hoặc ghi chú bộ phận trên phiếu.",
                businessContext: { derivedByServer: true, period: last30Plan?.values || {} },
                rows: overview.recentRedmiRecipients,
              });
            }
            const summary = await synthesizeAssistantAnalysis(input.text || effectiveInputText, sources, reportConversation);
            readResultSynthesized = true;
            reply = { status: "completed", reply: summary };
          } catch (error) {
            if (error instanceof AssistantError && error.status === 413) throw error;
            console.warn("[assistant][analysis] Multi-source synthesis unavailable after successful reads; preserving source results.");
            reply = { status: "completed", reply: combineAssistantPlanResults(sourceReplies) };
            readResultSynthesized = true;
          }
        }
      }
      else if (!interpreted.actionId) {
        const salaryChoice = input.assistantScope !== "quotation" && interpreted.intentType === "ambiguous"
          && interpreted.suggestedActionIds?.includes("employee.update")
          && interpreted.suggestedActionIds?.includes("payroll.policy.update");
        const courseChoice = interpreted.intentType === "ambiguous"
          ? assistantCourseChoiceGuidance(workflows, interpreted.suggestedActionIds) : "";
        if (activeWorkflowSelection) {
          needsIntentClarification = true;
          reply = {
            status: "collecting",
            reply: interpreted.clarification || "Bạn chọn thao tác cần làm cho yêu cầu đang chờ nhé.",
            workflowSelection: activeWorkflowSelection,
          };
        } else if (remainingRequests.length && interpreted.intentType === "ambiguous") {
          needsIntentClarification = true;
          const workflowSelection = assistantWorkflowActionSelection(workflows, interpreted.suggestedActionIds);
          reply = {
            status: "collecting",
            reply: interpreted.clarification || "Mình chưa xác định được thao tác cho phần việc đang chờ. Bạn chọn một phương án bên dưới nhé.",
            ...(workflowSelection ? { workflowSelection } : {}),
          };
        } else if (interpreted.businessDiscovery) {
          needsIntentClarification = true;
          reply = { status: "collecting", reply: businessDiscoveryReply(interpreted.businessDiscovery, workflows, interpreted.clarification)
            + (pending ? "\n\nYêu cầu trước vẫn được giữ." : "") };
        } else if (salaryChoice) {
          needsIntentClarification = true;
          reply = { status: "collecting", reply: "Bạn muốn cập nhật lương của nhân viên hay lương cơ bản trong chính sách lương? Bạn cho mình tên nhân viên hoặc tên chính sách cần sửa nhé." };
        } else if (courseChoice) {
          needsIntentClarification = true;
          reply = { status: "collecting", reply: `${courseChoice}${pending ? "\n\nYêu cầu trước vẫn được giữ." : ""}` };
        } else if (interpreted.intentType === "unsupported") {
          if (input.assistantScope === "quotation") {
            reply = quotationScopeReply();
          } else {
          const guidance = unsupportedReply(input.text || "", interpreted.unsupportedModule);
          if (pending?.referenceSelections?.length && !interpreted.newRequest) {
            needsIntentClarification = true;
            reply = {
              status: "collecting",
              reply: `${guidance.reply}\n\nYêu cầu trước vẫn được giữ. Bạn chọn một phương án bên dưới để tiếp tục nhé.`,
              action: pending.preview,
              referenceSelections: pending.referenceSelections,
            };
          } else reply = guidance;
          }
        } else if (input.assistantScope === "quotation" && interpreted.intentType === "general_question" && input.text) {
          const answer = await answerAssistantChatMessage({
            question: input.text,
            messages: session.messages as { role: "user" | "assistant"; content: string }[],
            quotationOnly: true,
            instructions: [quotationWorkflowInstructions, ...workflows.map(workflow => workflow.title)].join("\n"),
            responseRules,
            documentContext: conversationFile?.documentContext ?? (input.attachment ? {
              title: input.attachment.fileName, version: 1, content: { headers: input.attachment.headers, rows: input.attachment.rows },
            } : undefined),
            visualAttachments: conversationFile?.visualAttachments,
          });
          if (answer.trim() === quotationScopeNotice) reply = quotationScopeReply();
          else if (pending) {
            needsIntentClarification = true;
            reply = { ...session.lastReply, status: session.lastReply?.status === "confirmation" ? "confirmation" : "collecting", reply: answer, action: pending.preview };
          } else reply = { status: "completed", reply: answer };
        } else if (!pending && !input.attachment && interpreted.intentType === "general_question") {
          reply = { status: "unsupported", reply: "Câu hỏi này phù hợp với tab Hỏi đáp. Bạn chuyển sang Hỏi đáp để tiếp tục nhé. Tab Thao tác dành cho tra cứu và cập nhật dữ liệu." };
        } else if (pending?.referenceSelections?.length && !interpreted.cancel && !interpreted.newRequest
          && ["general_question", "ambiguous"].includes(interpreted.intentType || "ambiguous")) {
          needsIntentClarification = true;
          reply = {
            status: "collecting",
            reply: `${interpreted.clarification || "Mình chưa xác định được câu trả lời cho lựa chọn đang chờ."}\n\nYêu cầu trước vẫn được giữ. Bạn chọn một phương án bên dưới để tiếp tục${interpreted.intentType === "general_question" ? ", hoặc chuyển sang tab Hỏi đáp để hỏi thêm" : ""}.`,
            action: pending.preview,
            referenceSelections: pending.referenceSelections,
          };
        } else {
          needsIntentClarification = true;
          const clarification = input.attachment
            ? `Mình đã nhận tệp ${input.attachment.fileName}. Bạn muốn dùng tệp này để làm gì?`
            : interpreted.clarification || "Bạn muốn tra cứu thông tin hay cập nhật dữ liệu nào?";
          reply = { status: "collecting", reply: `${clarification}${pending ? "\n\nYêu cầu trước vẫn được giữ." : ""}` };
        }
      }
      else {
        const referenceCorrection = pending?.actionId === interpreted.actionId
          && Boolean(pending.awaitingPathReferenceKeys?.length)
          && isReferenceCorrectionReply(input.text || "");
        const continuing = pending?.actionId === interpreted.actionId && (!interpreted.newRequest || referenceCorrection);
        const previousOperation = pending ? operationById(pending.actionId) : undefined;
        const requestedOperation = operationById(interpreted.actionId);
        manualGuidanceContext = { text: input.text || "", module: requestedOperation?.module };
        let selectedProductVariant = pending?.selectedProductVariant;
        if (!selectedProductVariant && pending && previousOperation?.path === "/inventory/catalog/variants/:id"
          && requestedOperation?.path === "/inventory/catalog/prices/:variantId") {
          // Recover selections from an in-flight chat created before this handoff
          // context was persisted on PendingAction.
          const previousSelection = await resolveReferences(req, previousOperation, pending.provided as Record<string, AssistantValue>);
          const productId = previousSelection.values.query_productId;
          const variantId = previousSelection.values.path_id;
          if (typeof productId === "string" && typeof variantId === "string") selectedProductVariant = { productId, variantId };
        }
        const continuingSelectedSkuPriceUpdate = previousOperation?.path === "/inventory/catalog/variants/:id"
          && requestedOperation?.path === "/inventory/catalog/prices/:variantId"
          && selectedProductVariant;
        const provided: Record<string, unknown> = {
          ...(continuing ? pendingOptionProvided || pending!.provided : {}),
          ...interpreted.values,
          ...(continuingSelectedSkuPriceUpdate ? {
            path_variantId: continuingSelectedSkuPriceUpdate.variantId,
            query_productId: continuingSelectedSkuPriceUpdate.productId,
          } : {}),
        };
        if (!pending && !interpreted.newRequest && hasAssistantOptionalInformationPrompt(session.lastReply?.reply)) {
          const followUp = await createdRecordFollowUp(req, input.conversationId);
          const update = followUp && operationById(followUp.actionId);
          const explicitTarget = update?.fields.some(field => (field.source === "path" || field.key === "id") && provided[field.key] !== undefined);
          const explicitBranch = update?.fields.find(field => field.source === "query" && field.apiKey === "branchId");
          if (followUp && update?.id === interpreted.actionId && !explicitTarget
            && (!explicitBranch || provided[explicitBranch.key] === undefined || provided[explicitBranch.key] === followUp.values[explicitBranch.key])) {
            Object.assign(provided, { ...followUp.values, ...provided });
          }
        }
        if (!pending && requestedOperation && ["quotation.quote.export-retry", "quotation.contract.export"].includes(requestedOperation.id)) {
          const artifactRetry = await createdQuotationFileRetryFollowUp(req, input.conversationId);
          const targetField = requestedOperation.fields.find(field => field.source === "path");
          const branchField = requestedOperation.fields.find(field => field.source === "query" && field.apiKey === "branchId");
          const explicitTarget = targetField && provided[targetField.key] !== undefined;
          const explicitBranch = branchField && provided[branchField.key] !== undefined
            && provided[branchField.key] !== artifactRetry?.values[branchField.key];
          if (artifactRetry?.actionId === requestedOperation.id && !explicitTarget && !explicitBranch) {
            Object.assign(provided, { ...artifactRetry.values, ...provided });
          }
        }
        reply = await prepare(interpreted.actionId, provided, false, continuing ? pending!.intent : interpreted.currentRequest || effectiveInputText || "", continuing ? pendingOptionSelectionKeys : [], false, interpreted.requestReason);
        if (activeWorkflowSelection && (reply.status === "completed"
          || pending?.actionId === interpreted.actionId && ["collecting", "confirmation"].includes(reply.status))) {
          remainingRequests.shift();
        }
      }
    }
  } catch (error) {
    const uncertain = error instanceof UncertainExecutionError || (hasDispatched && !(error instanceof AssistantError));
    fallbackReason = uncertain ? "uncertain" : error instanceof AssistantInterpretationError ? "provider" : error instanceof AssistantError && error.status === 403 ? "permission"
      : error instanceof AssistantApiRejection && [400, 409, 422].includes(error.status) ? "validation" : "technical";
    if (error instanceof QuotationScopeError) {
      reply = quotationScopeReply();
    } else if (input.workflowSelection && activeWorkflowSelection
      && (input.workflowSelection.id !== activeWorkflowSelection.id || !submittedWorkflowOption)
      && error instanceof AssistantError && error.status === 409) {
      needsIntentClarification = true;
      reply = { status: "collecting", reply: error.message, workflowSelection: activeWorkflowSelection };
    } else if (error instanceof PlanStoppedError) {
      reply = { status: error instanceof PlanCancelledError ? "cancelled" : "collecting", reply: error.message };
      if (error instanceof PlanCancelledError) pending = null;
    } else if (!uncertain && !hasDispatched && error instanceof AssistantError && error.status === 403 && manualGuidanceContext) {
      reply = unsupportedReply(manualGuidanceContext.text, manualGuidanceContext.module);
    } else {
      reply = uncertain ? { ...uncertainReply(), link: pending ? operationById(pending.actionId)?.link : undefined } : { status: "failed", reply: friendlyFailure(error, assistantMode) };
    }
    // Keep pending work when a turn fails before dispatch so a transient
    // interpretation or validation error does not discard the user's draft.
    if (uncertain || (reply.status === "failed" && hasDispatched)) pending = null;
  }
  if (assistantMode === "work") reply = await completeAssistantOperation(reply, completion, ASSISTANT_OPERATIONS, async operation => {
    await assertOperation(req, operation.id);
    return (await currentWorkflow(req, operation.id)).enabled;
  });
  observeCompletedGoalStep();
  if (completion && [
    // The legal endpoint already synthesizes and checks its citations. Its
    // answer and sources are not report rows for a second ERP analysis.
    "legal.document.answer",
    "inventory.serial.stock-ranking",
    "inventory.export.capability",
    "inventory.catalog.analysis", "inventory.price.analysis", "inventory.stock.analysis",
    "inventory.receipt.analysis", "inventory.stock-log.analysis", "inventory.transfer.analysis", "inventory.serial.analysis",
    "customer.tier.counts", "customer.upcoming-birthdays", "retail.report.top-products", "retail.report.cashier-ranking", "retail.order.cancelled.report",
    "retail.report.daily-extremes", "retail.report.category-brand-summary", "retail.order.top-value",
    "retail.order.top-customers", "retail.order.top-customers.completed", "retail.order.discount-anomalies", "retail.report.margin-watch",
    "retail.report.business-overview", "retail.report.top-products-return-status", "retail.report.employee-cancelled-cash-variance", "retail.shift.variance-report",
    "retail.shift.latest-close-report", "retail.after-sale.customer-return-summary", "retail.after-sale.return-product-analysis",
    "retail.after-sale.warranty-audit", "retail.order.installment-balances", "retail.order.debt-ranking",
    "retail.order.warranty-match", "retail.order.invoice-debt-exceptions", "retail.customer.purchase-warranty-summary",
    "retail.customer.profile-summary", "retail.partner.supplier-dealer-directory", "retail.finance.cashbook.expense-report",
    "retail.finance.cashbook.latest-close", "retail.warranty.status-counts",
  ].includes(completion.operation.id)) readResultSynthesized = true;
  if (reply.status === "completed" && completion?.operation.id === "recruitment.report"
    && String(completion.values.query_reportType || "") === "onboarded") {
    const result = completion.result && typeof completion.result === "object" && !Array.isArray(completion.result)
      ? completion.result as Record<string, unknown> : {};
    const report = result.data && typeof result.data === "object" && !Array.isArray(result.data)
      ? result.data as Record<string, unknown> : result;
    if (report.reportType === "onboarded" && Number.isFinite(Number(report.total)) && Number(report.total) === 0
      && Array.isArray(report.items) && report.items.length === 0) readResultSynthesized = true;
  }
  if (completion?.operation.analysis && completion.values.analysis !== undefined) {
    // The allow-listed analysis contract has already filtered and aggregated
    // the complete API result. Keep that deterministic table as the answer.
    readResultSynthesized = true;
  }
  // A report that is only the first step of a multi-read request is not a
  // complete answer yet. Keep its trusted formatter output until the next
  // read completes so the analysis model cannot report the next step's data
  // as missing before that API has run.
  if (!readResultSynthesized && reply.status === "completed" && completion && !remainingRequests.length
    && isAssistantReadOnlyResult(completion.operation)) {
    if (!requiresAssistantAnalysis(input.text || "")) {
      // The operation's shared formatter already returns a safe table for direct lookups.
      readResultSynthesized = true;
    } else {
      try {
        const { operation } = completion;
        const records = projectRecords(operation, completion.result, req, completion.values);
        if (records.length > 500) throw new AssistantError("Nguồn báo cáo có quá nhiều dòng để gửi an toàn cho agent. Hãy thu hẹp kỳ hoặc bộ lọc.", 413);
        const publicFields = publicCompositeResultFields(operation);
        const rows = projectCompositeSourceData(records as Array<Record<string, unknown>>, publicFields, operation);
        const summary = await synthesizeAssistantAnalysis(input.text || operation.title, [{
          title: operation.title,
          purpose: input.text || operation.title,
          businessContext: buildAssistantAnalysisBusinessContext(operation, publicFields),
          rows,
        }], reportConversation);
        reply = { ...reply, reply: summary };
      } catch (error) {
        if (error instanceof AssistantError && error.status === 413) {
          reply = { ...reply, status: "failed", reply: error.message };
        } else {
          // Reading succeeded. Keep its trusted structured answer if only the
          // optional analysis provider or formatter failed.
          console.warn("[assistant][analysis] Synthesis unavailable after a successful read; preserving the source result.");
        }
      }
    }
  }
  // Keep the session lock for the whole bounded plan. Each API call gets its own
  // durable journal entry; uncertain calls are never replayed automatically.
  const stepMessages = [...history];
  const completedReplies: string[] = [];
  for (let step = 1; assistantMode === "work" && completion && reply.status === "completed"
    && !pending && remainingRequests.length && budget.canContinue()
    && !pendingExport && !reply.files?.length && !hasAssistantOptionalInformationPrompt(reply.reply); step += 1) {
    const previousReply = reply;
    const previousCompletion = completion as AssistantCompletion;
    const nextRequest = remainingRequests[0];
    completedReplies.push(presentAssistantReply(previousReply, previousCompletion.workflow.fields
      .filter(field => previousCompletion.defaultedKeys?.includes(field.key)).map(field => field.label)).reply);
    stepMessages.push({ role: "assistant", content: completedReplies.at(-1)!, createdAt: new Date().toISOString() });
    completion = undefined;
    stepRequestId = `${input.requestId}:${step}`;
    // The user's confirmation belongs only to the preview they saw.
    input.decision = undefined;
    try {
      if (await control.cancelled?.()) throw new PlanCancelledError("Đã dừng theo yêu cầu. Các bước đã hoàn tất được giữ nguyên.");
      budget.plan();
      const settings = await getSettings(req);
      const workflows = (await listWorkflows(req)).filter(workflow => workflow.enabled && (input.assistantScope !== "quotation" || workflow.module === "quotation"));
      const next = await interpretRequest(nextRequest, workflows, null, stepMessages as any,
        [settings.instructions || "", projectInstructions, ...(shouldUseGoalContext() ? [assistantGoalInterpretationInstructions] : [])].filter(Boolean).join("\n"),
        input.assistantScope === "quotation" ? [] : settings.memoryEnabled ? await assistantMemoryContext(req, nextRequest) : [],
        [sessionMemory, shouldUseGoalContext() ? assistantGoalModelContext(goalContext, remainingRequests, workflows) : ""].filter(Boolean).join("\n"));
      if (!next.actionId || next.cancel || next.memoryProposal) {
        needsIntentClarification = true;
        const workflowSelection = !next.actionId && !next.cancel && !next.memoryProposal && next.intentType === "ambiguous"
          ? assistantWorkflowActionSelection(workflows.filter(workflow => workflow.enabled), next.suggestedActionIds)
          : undefined;
        reply = { status: "collecting", reply: next.clarification || "Bạn cho mình làm rõ phần việc tiếp theo nhé.", ...(workflowSelection ? { workflowSelection } : {}) };
        break;
      }
      fallbackOperation = operationById(next.actionId);
      const operation = await assertOperation(req, next.actionId);
      const values = { ...next.values };
      // Carry only the server-owned follow-up reference, never raw API results.
      const followUp = previousCompletion.followUp;
      if (followUp?.actionId === next.actionId && operation.fields.every(field =>
        field.source !== "path" && field.key !== "id" || values[field.key] === undefined)) {
        Object.assign(values, { ...followUp.values, ...values });
      }
      if (input.assistantScope === "quotation" && previousCompletion.operation.path === "/quotation/quotes/:id/return-to-draft"
        && next.actionId === "quotation.quote.update" && !values.path_id && !values.targetBranch
        && !/\b(?:bg|dt|hd|nt)-|\b(?:khac|chi nhanh|bao gia|du toan)\b/.test(normalizeAssistantText(nextRequest))) {
        values.path_id = previousCompletion.values.path_id;
        values.targetBranch = previousCompletion.values.targetBranch;
      }
      const replayProtected = operation.contextBody?.includes("idempotencyKey")
        || operation.contextHeaders?.includes("idempotency-key");
      // Every queued write gets a fresh preview; unprotected writes need one even outside a plan.
      const forceConfirmation = operation.method !== "GET" && !operation.readOnly && !replayProtected;
      forceGoalConfirmation = true;
      reply = await prepare(next.actionId, values, forceConfirmation, next.currentRequest || nextRequest);
      if (["completed", "collecting", "confirmation"].includes(reply.status) && (pending || reply.status === "completed")) {
        remainingRequests.splice(0, remainingRequests.length, ...(next.remainingRequests || []), ...remainingRequests.slice(1));
      }
      reply = await completeAssistantOperation(reply, completion, ASSISTANT_OPERATIONS, async op => {
        await assertOperation(req, op.id);
        return (await currentWorkflow(req, op.id)).enabled;
      });
      observeCompletedGoalStep();
      await AssistantSessionModel.updateOne(sessionFilter, { $set: { pending, remainingRequests } });
      await AssistantTurnModel.updateOne({ _id: turn._id }, { $set: { steps } });
    } catch (error) {
      if (error instanceof QuotationScopeError) {
        remainingRequests = [];
        reply = quotationScopeReply();
        break;
      }
      const uncertain = error instanceof UncertainExecutionError || (!(error instanceof AssistantApiRejection)
        && steps.at(-1)?.requestId === stepRequestId && steps.at(-1)?.status === "executing");
      fallbackReason = uncertain ? "uncertain" : error instanceof AssistantInterpretationError ? "provider" : error instanceof AssistantError && error.status === 403 ? "permission"
        : error instanceof AssistantApiRejection && [400, 409, 422].includes(error.status) ? "validation" : "technical";
      reply = uncertain ? uncertainReply() : error instanceof PlanStoppedError ? { status: error instanceof PlanCancelledError ? "cancelled" : "collecting", reply: error.message } : { status: "failed", reply: friendlyFailure(error) };
      if (uncertain || error instanceof PlanCancelledError) pending = null;
      break;
    }
  }
  if (completedReplies.length) {
    const finalCompletion = completion as AssistantCompletion | undefined;
    reply = presentAssistantReply(reply, finalCompletion?.workflow.fields.filter(field => finalCompletion.defaultedKeys?.includes(field.key)).map(field => field.label) || []);
    reply = { ...reply, reply: combineAssistantPlanResults([...completedReplies, reply.reply]) };
  }
  const defaultedLabels = completedReplies.length ? [] : completion?.workflow.fields.filter(field => completion?.defaultedKeys?.includes(field.key))
    .flatMap(field => [field.label, localizedAssistantFieldLabel(field.apiKey || field.key, "", completion?.operation.id)]) || [];
  // General conversation already applies account preferences in its own prompt.
  // ERP presentation would strip explanations about workflows and alter code examples.
  if (reply.status === "cancelled" || reply.status === "uncertain") remainingRequests = [];
  if (reply.status === "failed" && !completedReplies.length && replacedGoal) remainingRequests = [];
  if (reply.status === "completed" && remainingRequests.length) {
    reply = { ...reply, reply: `${reply.reply}\n\nCòn ${remainingRequests.length} yêu cầu trong mục tiêu này. Bạn có thể nói “tiếp tục” để xử lý phần còn lại.` };
  }
  if (assistantMode !== "qa") {
    reply = presentAssistantReply(reply, defaultedLabels);
    // Keep uncertainty explicit; stylistic rewriting must not invent a selected operation.
    if (!needsIntentClarification && reply.status !== "failed" && reply.status !== "uncertain") reply = await applyAssistantResponseRules(reply, responseRules);
    reply = {
      ...reply,
      reply: hideInternalAssistantIds(normalizeAssistantReply(reply.reply, input.text || "")),
      ...(reply.action ? { action: sanitizeActionPreview(reply.action) } : {}),
    };
    reply = presentAssistantReply(reply, defaultedLabels);
    // Confirmation turns can dispatch before the intent-discovery branch loads workflows.
    // Keep fallback navigation scoped to the user's currently available modules.
    if (!hasQuotationScopeGuidance && !availableWorkflows.length && ["failed", "unsupported", "uncertain"].includes(reply.status)) {
      try { availableWorkflows = await listWorkflows(req); } catch { /* Preserve the original failure. */ }
    }
    if (!hasQuotationScopeGuidance) reply = appendAssistantFallback(reply, {
      operation: fallbackOperation,
      module: fallbackModule || manualGuidanceContext?.module,
      workflows: availableWorkflows,
      reason: fallbackReason,
      completedSteps: steps.filter(step => step.status === "completed").length,
    });
  }
  try {
    if (pendingExport) reply.filePending = true;
    await AssistantTurnModel.updateOne({ _id: turn._id }, { $set: {
      ...(pendingExport ? { "payload.pendingExport": pendingExport } : {}),
      status: reply.status === "uncertain" ? "uncertain" : "completed", result: reply,
      ...(completion?.followUp ? { "payload.__assistantFollowUp": completion.followUp } : {}),
      ...(completion?.retryFollowUp ? { "payload.__assistantQuotationFileRetryFollowUp": completion.retryFollowUp } : {}),
    } });
    const messagesWithReply = [...history, { role: "assistant", content: reply.reply, ...(pendingExport ? { filePending: true, pendingFileRequest: input.requestId } : {}), createdAt: new Date().toISOString(), ...(reply.files?.length ? { files: reply.files } : {}), ...(reply.sources?.length ? { sources: reply.sources } : {}), ...(reply.illustrations?.length ? { illustrations: reply.illustrations } : {}) }];
    let retainedIllustrations = 0;
    const nextMessages = messagesWithReply.slice().reverse().map((message: any) => {
      if (!Array.isArray(message.illustrations) || !message.illustrations.length) return message;
      retainedIllustrations += 1;
      if (retainedIllustrations <= 6) return message;
      const withoutIllustrations = { ...message };
      delete withoutIllustrations.illustrations;
      return withoutIllustrations;
    }).reverse();
    const nextMessageCount = Math.max(Number(session.messageCount) || 0, session.messages.length) + 2;
    const sessionUpdate: Record<string, unknown> = {
      mode: assistantMode,
      pending,
      pendingDocumentRequest,
      remainingRequests,
      goalContext: goalOrchestrationEnabled ? goalContext || null : null,
      pendingMemoryProposal,
      lastReply: reply,
      // Pending exports remain addressable until the chat has received their file or error.
      messages: nextMessages.filter((message, index) => message.filePending || index >= nextMessages.length - 40),
      messageCount: nextMessageCount,
      busy: false,
      activeRequestId: "",
    };
    const lastSessionMemoryCount = Number(session.sessionMemoryMessageCount) || 0;
    const shouldSummarizeSession = nextMessageCount >= 12 && nextMessageCount - lastSessionMemoryCount >= 12;
    const sessionMemoryVersion = Number(session.sessionMemoryVersion) || 0;
    if (shouldSummarizeSession) {
      sessionUpdate.sessionMemoryMessageCount = nextMessageCount;
    }
    await AssistantSessionModel.updateOne(sessionFilter, { $set: sessionUpdate });
    if (shouldSummarizeSession) {
      void summarizeAssistantSession(sessionMemory, nextMessages).then(async nextSessionMemory => {
        if (nextSessionMemory === null) return;
        await AssistantSessionModel.updateOne({
          ...sessionFilter,
          sessionMemoryMessageCount: nextMessageCount,
          ...sessionMemoryVersionFilter(sessionMemoryVersion),
        }, { $set: { sessionMemory: nextSessionMemory }, $inc: { sessionMemoryVersion: 1 } });
      }).catch(error => console.warn("[assistant session memory] Background summary failed", error));
    }
  } catch (error) {
    // A crash after the business API may leave an executing record. Never replay that mutation.
    if (hasDispatched) return { ...uncertainReply(), link: reply.link };
    throw error;
  }
  return reply;
}
