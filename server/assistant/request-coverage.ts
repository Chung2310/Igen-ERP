import type { AssistantDataShape, AssistantWorkflow } from "../../src/shared/assistant-workflow";
import type { AssistantOperation } from "./catalog";
import { isKnownModuleContextClause, isModuleContextClause, mentionsCompatibleModule } from "./module-context";
import { assistantRequestReason, isFieldClearEvidence } from "./request-framing";

export interface RequestCoverageItem {
  evidence: string;
  requirement: string;
  mappedTo: string[];
  unresolved?: boolean;
}

const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[đĐ]/g, "d")
  .toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const plain = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === "object" && !Array.isArray(value));
const populated = (value: unknown) => value !== undefined && value !== null && value !== "";

function isExplicitWorkerDataRequest(text: string) {
  const request = normalize(text);
  const identifiesWorker = /\b(?:lao dong|nguoi lao dong|cong nhan|nhan cong|worker)\b/.test(request);
  const identifiesWorkerData = /\b(?:cham cong|di muon|vang|du an|thieu lao dong|chi tieu|dinh bien|vi tri|con trong|giay phep|visa|hop dong lao dong)\b/.test(request);
  return identifiesWorker && identifiesWorkerData && !isModuleContextClause(text, "hr");
}

function structuredPath(target: string) {
  const valuePath = target.startsWith("values.") ? target.slice("values.".length) : target;
  const match = /^([a-zA-Z_$][\w$]*)((?:\[\d+\]|\.[a-zA-Z_$][\w$]*)*)$/.exec(valuePath);
  if (!match) return undefined;
  const segments = match[2].replace(/\[(\d+)\]/g, ".$1").split(".").filter(Boolean);
  return { root: match[1], segments };
}

function supportsStructuredPath(shape: AssistantDataShape, segments: string[]): boolean {
  let current: AssistantDataShape | undefined = shape;
  let index = 0;
  while (index < segments.length && current) {
    if (current.type === "array") {
      if (/^\d+$/.test(segments[index])) index += 1;
      current = current.items;
      continue;
    }
    if (current.type !== "object") return false;
    current = current.keys?.[segments[index]];
    index += 1;
  }
  return Boolean(current) && index === segments.length;
}

function structuredPathIsPopulated(value: unknown, shape: AssistantDataShape, segments: string[]): boolean {
  if (typeof value === "string" && (shape.type === "array" || shape.type === "object")) {
    try { value = JSON.parse(value); } catch { return false; }
  }
  if (!segments.length) return populated(value);
  if (shape.type === "array") {
    if (!Array.isArray(value) || value.length === 0 || !shape.items) return false;
    if (/^\d+$/.test(segments[0])) {
      const index = Number(segments[0]);
      return index < value.length && structuredPathIsPopulated(value[index], shape.items, segments.slice(1));
    }
    return value.every(item => structuredPathIsPopulated(item, shape.items!, segments));
  }
  if (shape.type !== "object" || !plain(value)) return false;
  const [key, ...rest] = segments;
  const child = shape.keys?.[key];
  return Boolean(child) && structuredPathIsPopulated(value[key], child!, rest);
}

function hasDeclaredResultPath(operation: AssistantOperation, path: string) {
  if (operation.method !== "GET" && !operation.readOnly) return false;
  const [root, ...segments] = path.split(".");
  if (!root || !operation.resultFields.includes(root)) return false;

  let tree = operation.resultChildFields?.[root];
  for (let index = 0; index < segments.length; index += 1) {
    const segment = segments[index];
    if (Array.isArray(tree)) return index === segments.length - 1 && tree.includes(segment);
    if (!tree || typeof tree !== "object" || !Object.hasOwn(tree, segment)) return false;
    tree = tree[segment];
  }
  return true;
}

function parsedAnalysis(value: unknown): Record<string, any> | undefined {
  try {
    const parsed = typeof value === "string" ? JSON.parse(value) : value;
    return plain(parsed) ? parsed as Record<string, any> : undefined;
  } catch { return undefined; }
}

function referencedAnalysisField(operation: AssistantOperation, evidence: string) {
  if (!operation.analysis) return undefined;
  const phrase = normalize(evidence);
  const words = new Set(phrase.split(" "));
  const matches = Object.entries(operation.analysis.fields).flatMap(([key, definition]) => {
    const aliases = [
      definition.label,
      ...(definition.aliases || []),
      ...(definition.predicates || []).flatMap(predicate => predicate.aliases),
      ...Object.values(definition.valueAliases || {}).flat(),
    ];
    const score = aliases.reduce((best, alias) => {
      const normalized = normalize(alias);
      const parts = normalized.split(" ").filter(part => part.length > 2);
      return parts.length > 1 && parts.every(part => words.has(part)) ? Math.max(best, parts.length) : best;
    }, 0);
    return score ? [{ key, score }] : [];
  }).sort((left, right) => right.score - left.score);
  if (!matches.length || matches[0].score === matches[1]?.score) return undefined;
  return matches[0].key;
}

function analysisTargetIsRepresented(target: string, operation: AssistantOperation, values: Record<string, unknown>, evidence: string, requirement: string) {
  if (!operation.analysis) return false;
  const normalizedTarget = target.startsWith("values.analysis.") ? target.slice("values.".length) : target;
  if (!normalizedTarget.startsWith("analysis.")) return false;
  const [, kind, ...parts] = normalizedTarget.split(".");
  const plan = parsedAnalysis(values.analysis);
  if (!plan) return false;
  const field = parts.at(-1);
  if (kind === "limit") return Number.isInteger(plan.limit) && plan.limit > 0;
  if (kind === "select") return Array.isArray(plan.select) && (field
    ? Object.hasOwn(operation.analysis.fields, field) && plan.select.includes(field)
    : plan.select.length > 0);
  if (kind === "filters" && parts.length === 0) {
    const referencedField = referencedAnalysisField(operation, evidence);
    return Boolean(referencedField && Array.isArray(plan.filters)
      && plan.filters.some((filter: any) => filter?.field === referencedField));
  }
  if (kind === "filters" && field) {
    return Object.hasOwn(operation.analysis.fields, field) && Array.isArray(plan.filters)
      && plan.filters.some((filter: any) => filter?.field === field);
  }
  if (kind === "aggregates") {
    const [aggregateOperation, aggregateField] = parts;
    if (aggregateField && !Object.hasOwn(operation.analysis.fields, aggregateField)) return false;
    return Array.isArray(plan.aggregates) && plan.aggregates.some((aggregate: any) =>
      (!aggregateOperation || aggregate.operation === aggregateOperation) && (!aggregateField || aggregate.field === aggregateField));
  }
  if (kind === "aggregate" && field === "count") return plan.aggregate?.operation === "count";
  if (kind === "aggregate" && parts.length >= 2) {
    const [aggregateOperation, aggregateField] = parts;
    return Object.hasOwn(operation.analysis.fields, aggregateField)
      && plan.aggregate?.operation === aggregateOperation && plan.aggregate?.field === aggregateField;
  }
  if (kind === "aggregate" && (!field || field === "field" || field === "operation")) {
    const aggregate = plan.aggregate;
    if (!aggregate || typeof aggregate.operation !== "string") return false;
    const request = normalize(`${evidence} ${requirement}`);
    if (field === "operation") return /\b(?:tong|tong hop|tinh|bao nhieu|dem)\b/.test(request);
    const referencedField = referencedAnalysisField(operation, evidence);
    if (field === "field" || !field) {
      if (aggregate.operation === "count") return /\b(?:dem|tong so|bao nhieu|so luong)\b/.test(request);
      return Boolean(referencedField && aggregate.field === referencedField);
    }
  }
  if (kind === "sort" && parts.length === 0) return Boolean(plan.sort?.field && ["asc", "desc"].includes(plan.sort.direction));
  if (kind === "extreme" && parts.length === 0) return Boolean(plan.extreme?.field && ["min", "max"].includes(plan.extreme.direction));
  if (kind === "groupBy" && parts.length === 0) return typeof plan.groupBy === "string" && Boolean(plan.groupBy);
  if (!field || !Object.hasOwn(operation.analysis.fields, field)) return false;
  switch (kind) {
    case "extreme": return plan.extreme?.field === field;
    case "sort": return plan.sort?.field === field;
    case "filters": return Array.isArray(plan.filters) && plan.filters.some((filter: any) => filter?.field === field);
    case "aggregate": return plan.aggregate?.field === field;
    case "groupBy": return plan.groupBy === field;
    default: return false;
  }
}

function unsupportedKnownConstraint(text: string, rawCoverage: unknown, workflow: AssistantWorkflow, operation: AssistantOperation, values: Record<string, unknown>) {
  const request = normalize(text);
  const fields = workflow.fields.map(field => normalize(`${field.key} ${field.apiKey || ""} ${field.label}`));
  const analysisFields = operation.analysis
    ? Object.entries(operation.analysis.fields).map(([key, definition]) => normalize(`${key} ${definition.label} ${(definition.aliases || []).join(" ")}`))
    : [];
  // Output columns do not imply that the API can filter by those columns.
  const descriptors = [...fields, ...analysisFields];
  const hasDescriptor = (pattern: RegExp) => descriptors.some(value => pattern.test(value));
  const coverage = Array.isArray(rawCoverage) ? rawCoverage.filter(plain) : [];

  const locationRequest = request.replace(/\btong quan\b/g, "");
  const asksForCity = /\b(?:ha noi|hanoi|ho chi minh|sai gon|da nang|hai phong|can tho|binh duong|dong nai)\b/.test(locationRequest)
    || /\b(?:theo|o|tai|loc|chon|khu vuc)\s+(?:tinh|thanh pho|quan|huyen)\b/.test(locationRequest)
    || /\b(?:thanh pho|quan|huyen)\b(?!\s+(?:ly|li|hinh|tri)\b)/.test(locationRequest);
  if (asksForCity && !hasDescriptor(/\b(?:city|province|district|address|location|tinh|thanh pho|quan|huyen)\b/)
    && !coverage.some(item => Array.isArray(item.mappedTo) && item.mappedTo.some((target: unknown) =>
      typeof target === "string" && target.startsWith("values.") && /targetBranch|branch/i.test(target)
      && populated(values[target.slice("values.".length)])))) return "location";

  const operationCoversMissingContractStatus = /\b(?:chua co|khong co|without|missing)\s+(?:a\s+|the\s+)?(?:hop dong|contract)\b/
    .test(normalize(`${operation.title} ${operation.description}`));
  if (/\b(?:chua co|khong co|co)\s+hop dong\b/.test(request)
    && !hasDescriptor(/\b(?:contract|hop dong)\b/) && !operationCoversMissingContractStatus) return "relationship";

  const asksForWorkerWithoutContract = workflow.module === "worker"
    && /\b(?:lao dong|nguoi lao dong|cong nhan|nhan cong|worker)\b/.test(request)
    && /\b(?:chua co|khong co)\s+hop dong\b/.test(request);
  const hasContractExistenceField = workflow.fields.some(field => /^(?:hasContract|contractExists|hasNoContract)$/i.test(field.key))
    || Boolean(operation.analysis && Object.keys(operation.analysis.fields).some(field => /^(?:hasContract|contractExists|hasNoContract)$/i.test(field)));
  if (asksForWorkerWithoutContract && !hasContractExistenceField) return "relationship";

  const asksForAmountConstraint = /\b(?:tren|duoi|hon|it nhat|toi thieu|toi da|nho hon|lon hon|cao hon|thap hon)\b.{0,40}\b(?:d|dong|nghin|ngan|trieu|ty|vnd|usd|tien|ngan sach|gia|luong|phi)\b/.test(request);
  const asksOnlyForUnspecifiedAmount = /\bso tien\b/.test(request)
    && !/\b(?:ngan sach|gia|luong|hoc phi|hoa hong|muc phi|tien luong)\b/.test(request);
  if (asksForAmountConstraint && (asksOnlyForUnspecifiedAmount
    || !hasDescriptor(/\b(?:amount|price|cost|budget|salary|wage|fee|tuition|commission|money|tien|gia|luong|phi|ngan sach|hoc phi)\b/))) return "amount";

  const asksForUnpaidStatus = /\b(?:chua thanh toan|chua tra|con no|con phai tra|chua thu du tien)\b/.test(request);
  if (asksForUnpaidStatus && !hasDescriptor(/\b(?:payment|paid|unpaid|balance|due amount|thanh toan|da tra|chua tra|con no|con phai tra|con thieu)\b/)) return "status";

  const asksForIncompleteTraining = /\b(?:chua hoan thanh|chua hoan tat|chua xong|dang hoc|chua bat dau)\b/.test(request)
    && /\b(?:dao tao|bai hoc|khoa hoc|training)\b/.test(request);
  const normalizedOperation = normalize(`${operation.title} ${operation.description}`);
  if (asksForIncompleteTraining && operation.id !== "hr.training.incomplete.list"
    && (operation.id === "hr.training.progress" || /\b(?:tien do dao tao|training progress)\b/.test(normalizedOperation))) return "status";

  const asksForExplicitPeriod = /\b(?:hom nay|hom qua|ngay mai|thang truoc|thang nay|tuan truoc|tuan nay|tu ngay|den ngay|ngay \d{1,2}|thang \d{1,2}|quy [1-4])\b/.test(request);
  const isReadOperation = operation.method === "GET" || operation.readOnly
    || operation.assistantMetadata?.intent === "lookup" || operation.assistantMetadata?.intent === "report";
  if (asksForExplicitPeriod && isReadOperation) {
    const timeFields = workflow.fields.filter(field => /date|time|period|from|to|start|end|month|year/i.test(`${field.key} ${field.apiKey || ""}`));
    const requestsToday = /\b(?:hom nay|ngay hom nay)\b/.test(request);
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date());
    if (requestsToday && timeFields.some(field => populated(values[field.key])
      && /^\d{4}-\d{2}-\d{2}$/.test(String(values[field.key])) && values[field.key] !== today)) return "period";
    const operationDescription = normalize(`${operation.title} ${operation.description}`);
    const periodMatchesFixedEndpoint = [
      { request: /\b(?:hom nay|ngay hom nay)\b/, operation: /\b(?:hom nay|ngay hom nay)\b/ },
      { request: /\bhom qua\b/, operation: /\bhom qua\b/ },
      { request: /\bngay mai\b/, operation: /\bngay mai\b/ },
      { request: /\bthang nay\b/, operation: /\bthang nay\b/ },
      { request: /\bthang truoc\b/, operation: /\bthang truoc\b/ },
      { request: /\btuan nay\b/, operation: /\btuan nay\b/ },
      { request: /\btuan truoc\b/, operation: /\btuan truoc\b/ },
    ].some(period => period.request.test(request) && period.operation.test(operationDescription));
    const hasTimeValue = timeFields.some(field => populated(values[field.key]));
    const analysis = parsedAnalysis(values.analysis);
    const analysisTimeFilter = Boolean(analysis && Array.isArray(analysis.filters)
      && analysis.filters.some((filter: any) => /date|time|period|month|year|created|referral/i.test(String(filter?.field || ""))));
    if (periodMatchesFixedEndpoint) {
      if (!timeFields.length) return undefined;
      const defaultsToToday = requestsToday && timeFields.some(field => operation.currentDateDefaults?.includes(field.key));
      if (!hasTimeValue && defaultsToToday) return undefined;
    }
    if (!timeFields.length && !hasDescriptor(/\b(?:date|time|period|month|year|ngay|thang|nam)\b/)) return "period";
    if (!hasTimeValue && !analysisTimeFilter) return "period";
  }
  return undefined;
}

/** Return meaningful words omitted from the model's quoted evidence. */
export function findUncoveredRequestTerms(
  text: string,
  rawCoverage: unknown,
  _workflow?: AssistantWorkflow,
  _values: Record<string, unknown> = {},
  _operation?: AssistantOperation,
  evidenceSources: string[] = [text],
) {
  const evidence = Array.isArray(rawCoverage)
    ? rawCoverage.flatMap(item => plain(item) && typeof item.evidence === "string" ? [item.evidence] : [])
    : [];
  const covered = new Set(evidence.flatMap(item => normalize(item).split(" ").filter(Boolean)));
  const filler = new Set(normalize("mình tôi bạn anh chị vui lòng xin nhờ giúp dùm với nhé nha vậy thế rồi hả à ạ là tên chọn").split(" "));
  return [...new Set(evidenceSources.flatMap(source => source.match(/[\p{L}\p{N}]+/gu) || []))].filter(word => {
    const key = normalize(word);
    if (key === "co" && /\bco ai\b/.test(normalize(text))) return false;
    return key && !covered.has(key) && !filler.has(key);
  });
}

export function shouldRepairRequestCoverage(text: string, rawCoverage: unknown, clarification: string) {
  if (findUncoveredRequestTerms(text, rawCoverage).length) return true;
  return /chưa (?:được gắn với|được áp dụng vào|ánh xạ được|chuyển được|lấy trường|xác định được bạn muốn làm việc trong phân hệ|đối chiếu được các ý AI trích ra)/iu.test(clarification);
}

/** Fail closed when the model cannot account for each stated requirement using
 * the selected operation's declared fields or analysis contract. */
export function validateRequestCoverage(
  text: string,
  raw: unknown,
  workflow: AssistantWorkflow,
  operation: AssistantOperation,
  values: Record<string, unknown>,
  evidenceSources: string[] = [text],
): { ok: true } | { ok: false; clarification: string } {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 40) {
    return { ok: false, clarification: "Mình chưa đối chiếu được đầy đủ yêu cầu với các trường của thao tác. Bạn nói rõ hơn mục tiêu và điều kiện cần áp dụng nhé." };
  }
  const unsupportedConstraint = unsupportedKnownConstraint(text, raw, workflow, operation, values);
  if (unsupportedConstraint) return {
    ok: false,
    clarification: unsupportedConstraint === "period"
      ? "Báo cáo hiện tại chưa áp dụng được khoảng thời gian bạn nêu. Mình chưa trả kết quả gần đúng."
      : unsupportedConstraint === "location"
        ? "Báo cáo hiện tại chưa lọc được theo tỉnh/thành phố bạn nêu. Mình chưa trả kết quả gần đúng."
        : unsupportedConstraint === "amount"
          ? "Thao tác này chưa hỗ trợ điều kiện lọc theo số tiền bạn nêu. Mình chưa thực hiện một phần yêu cầu."
          : "Báo cáo hiện tại chưa đối chiếu được tình trạng hợp đồng bạn nêu. Mình chưa trả kết quả gần đúng.",
  };
  const normalizedRequest = normalize(text);
  const explicitPeriod = /\b(?:hom nay|hom qua|ngay mai|thang truoc|thang nay|tuan truoc|tuan nay|tu ngay|den ngay|ngay \d{1,2}|thang \d{1,2}|quy [1-4])\b/.exec(normalizedRequest)?.[0];
  if (explicitPeriod && (operation.method === "GET" || operation.readOnly
    || operation.assistantMetadata?.intent === "lookup" || operation.assistantMetadata?.intent === "report")) {
    const hasPeriodEvidence = Array.isArray(raw) && raw.some(item => plain(item) && typeof item.evidence === "string"
      && normalize(item.evidence).includes(explicitPeriod) && Array.isArray(item.mappedTo)
      && item.mappedTo.some(target => typeof target === "string" && (target === "action" || target.startsWith("values.")
        || target.startsWith("analysis.") || target.startsWith("values.analysis.") || target.startsWith("query:"))));
    if (!hasPeriodEvidence) return { ok: false, clarification: "Báo cáo hiện tại chưa đối chiếu được khoảng thời gian bạn nêu. Mình chưa trả kết quả gần đúng." };
  }
  const requests = evidenceSources.map(normalize);
  const workerDataRequest = workflow.module === "worker" && isExplicitWorkerDataRequest(text);
  const knownFields = new Set(workflow.fields.flatMap(field => [field.key, field.apiKey, field.source && field.apiKey ? `${field.source}_${field.apiKey}` : undefined].filter((value): value is string => Boolean(value))));
  for (const rawItem of raw) {
    if (!plain(rawItem) || typeof rawItem.evidence !== "string" || !rawItem.evidence.trim()
      || typeof rawItem.requirement !== "string" || !rawItem.requirement.trim()
      || !Array.isArray(rawItem.mappedTo) || rawItem.mappedTo.some(target => typeof target !== "string")) {
      return { ok: false, clarification: "Mình chưa xác định chắc các ý cần giữ trong yêu cầu. Bạn diễn đạt lại mục tiêu và điều kiện cần áp dụng nhé." };
    }
    const evidence = normalize(rawItem.evidence);
    if (!evidence || !requests.some(request => request.includes(evidence))) {
      return { ok: false, clarification: "Mình chưa đối chiếu được các ý AI trích ra với câu bạn vừa gửi. Bạn nói lại mục tiêu và điều kiện cần áp dụng nhé." };
    }
    // Module names describe routing context. Resolve them from the user's words
    // even when the model omitted a mapping or attached the phrase to a field.
    if (isKnownModuleContextClause(rawItem.evidence)) {
      if (mentionsCompatibleModule(rawItem.evidence, workflow.module) || mentionsCompatibleModule(text, workflow.module)) continue;
      return { ok: false, clarification: `Cụm “${rawItem.evidence.trim().slice(0, 120)}” đang chỉ một phân hệ khác với thao tác “${workflow.title}”. Bạn muốn tra cứu ở phân hệ này hay phân hệ được nêu trong câu?` };
    }
    if (rawItem.unresolved === true || rawItem.mappedTo.length === 0) {
      if (rawItem.unresolved !== true && rawItem.mappedTo.length === 0
        && assistantRequestReason(text, operation, values)?.evidence === rawItem.evidence) continue;
      const noOpRequirement = normalize(rawItem.requirement);
      if (rawItem.unresolved !== true && rawItem.mappedTo.length === 0
        && /khong ap dung bo loc chi nhanh vi chua neu ten chi nhanh/.test(noOpRequirement)
        && !populated(values.targetBranch)) continue;
      return { ok: false, clarification: typeof rawItem.clarification === "string" && rawItem.clarification.trim()
        ? rawItem.clarification.trim().slice(0, 500)
        : `Mình chưa rõ cách áp dụng yêu cầu “${rawItem.requirement.trim().slice(0, 160)}”. Bạn làm rõ ý này giúp mình nhé.` };
    }
    for (const target of rawItem.mappedTo as string[]) {
      if (target === "actionId") continue;
      if (target === "context.module") {
        // “Lao động” can name the records being reported about, rather than the
        // ERP module. The request's worker subject + domain data action resolve
        // the scope even when the planner incorrectly maps that noun as context.
        if (mentionsCompatibleModule(rawItem.evidence, workflow.module) || mentionsCompatibleModule(text, workflow.module) || workerDataRequest) continue;
        return { ok: false, clarification: `Mình chưa xác định được bạn muốn làm việc trong phân hệ nào. Thao tác phù hợp hiện nằm ở ${workflow.title.toLocaleLowerCase("vi")}. Bạn muốn tra cứu ở phân hệ này hay phân hệ khác?` };
      }
      if (/^(?:values\.)?(?:module|moduleName|moduleKey|workspace|area)$/i.test(target)
        && isModuleContextClause(rawItem.evidence, workflow.module)) continue;
      if (target === "action") continue;
      const queryTarget = /^query:([^:]+):(source|result\.(.+)|values\.(.+))$/.exec(target);
      if (queryTarget) {
        const [, actionId, kind, resultPath, valuePath] = queryTarget;
        if (actionId !== operation.id || (operation.method !== "GET" && !operation.readOnly)) {
          return { ok: false, clarification: `Mình chưa xác nhận được nguồn đọc “${actionId}” cho yêu cầu này.` };
        }
        if (kind?.startsWith("result.") && !hasDeclaredResultPath(operation, resultPath)) {
          return { ok: false, clarification: `Mình chưa ánh xạ được trường kết quả “${resultPath}” được phép hiển thị.` };
        }
        if (kind?.startsWith("values.")) {
          const field = workflow.fields.find(candidate => candidate.key === valuePath || candidate.apiKey === valuePath);
          if (!field || (!populated(values[field.key]) && !(operation.currentDateDefaults?.includes(field.key)
            && /\b(?:hom nay|ngay hom nay)\b/.test(normalize(text))))) {
            return { ok: false, clarification: `MÃ¬nh chÆ°a Ã¡p dá»¥ng Ä‘Æ°á»£c trÆ°á»ng lá»c â€œ${valuePath}â€ cho yÃªu cáº§u nÃ y.` };
          }
        }
        continue;
      }
      if (target.startsWith("result.")) {
        if (!hasDeclaredResultPath(operation, target.slice("result.".length))) {
          return { ok: false, clarification: `Mình chưa ánh xạ được yêu cầu “${rawItem.requirement.trim().slice(0, 160)}” vào trường kết quả được hỗ trợ.` };
        }
        continue;
      }
      if (target.startsWith("analysis.") || target.startsWith("values.analysis.")) {
        if (!analysisTargetIsRepresented(target, operation, values, rawItem.evidence, rawItem.requirement)) {
          return { ok: false, clarification: `Mình chưa chuyển được yêu cầu “${rawItem.requirement.trim().slice(0, 160)}” thành phép phân tích mà báo cáo hỗ trợ. Bạn làm rõ chỉ tiêu hoặc điều kiện cần dùng nhé.` };
        }
        continue;
      }
      const fieldKey = target.startsWith("values.") ? target.slice("values.".length) : target;
      const parsedPath = structuredPath(target);
      const field = workflow.fields.find(candidate => candidate.key === fieldKey || candidate.apiKey === fieldKey
        || Boolean(candidate.source && candidate.apiKey && `${candidate.source}_${candidate.apiKey}` === fieldKey)
        || Boolean(parsedPath && (candidate.key === parsedPath.root || candidate.apiKey === parsedPath.root)));
      const nestedTarget = Boolean(parsedPath?.segments.length);
      const represented = nestedTarget
        ? Boolean(field?.structure && supportsStructuredPath(field.structure, parsedPath!.segments)
          && structuredPathIsPopulated(values[field.key], field.structure, parsedPath!.segments))
        : Boolean(field && (populated(values[field.key]) || isFieldClearEvidence(rawItem.evidence, operation, field.key, values[field.key])));
      if ((!knownFields.has(target) && !knownFields.has(fieldKey) && !field) || !field || !represented) {
        return { ok: false, clarification: `Mình chưa ánh xạ được yêu cầu “${rawItem.requirement.trim().slice(0, 160)}” vào thông tin cần dùng. Bạn làm rõ ý này giúp mình nhé.` };
      }
    }
  }
  const referenceValues = new Map<string, string>();
  for (const item of raw) {
    if (!plain(item) || !Array.isArray(item.mappedTo)) continue;
    for (const target of item.mappedTo) {
      if (typeof target !== "string") continue;
      const key = target.startsWith("values.") ? target.slice("values.".length) : target;
      const field = workflow.fields.find(candidate => candidate.key === key || candidate.apiKey === key);
      if (field?.reference && typeof values[field.key] === "string" && values[field.key]) referenceValues.set(field.key, values[field.key] as string);
    }
  }
  for (const [key, value] of referenceValues) {
    const nameCoverageItem = raw.find(item => plain(item) && Array.isArray(item.mappedTo)
      && item.mappedTo.some(target => target === `values.${key}` || target === key));
    if (plain(nameCoverageItem) && Array.isArray(nameCoverageItem.mappedTo)
      && nameCoverageItem.mappedTo.some(target => typeof target === "string"
        && target !== "action" && target !== "context.module" && target !== `values.${key}` && target !== key)) continue;
    const textLower = text.toLocaleLowerCase("vi");
    const valueIndex = textLower.indexOf(value.toLocaleLowerCase("vi"));
    if (valueIndex < 0) continue;
    const valueEnd = valueIndex + value.length;
    const nextEvidenceStart = raw.flatMap(item => plain(item) && typeof item.evidence === "string"
      && Array.isArray(item.mappedTo) && !item.mappedTo.some(target => target === `values.${key}` || target === key)
      ? [textLower.indexOf(item.evidence.toLocaleLowerCase("vi"))]
      : []).filter(index => index >= valueEnd).sort((a, b) => a - b)[0];
    const trailingValue = text.slice(valueEnd, nextEvidenceStart ?? text.length);
    if (/[\p{Lu}][\p{L}\p{M}'’-]*/u.test(trailingValue)) {
      return { ok: false, clarification: `MÃ¬nh chÆ°a xÃ¡c nháº­n Ä‘áº§y Ä‘á»§ tÃªn trong yÃªu cáº§u â€œ${value}â€. Báº¡n xÃ¡c nháº­n láº¡i tÃªn Ä‘áº§y Ä‘á»§ giÃºp mÃ¬nh nhÃ©.` };
    }
  }
  const createCount = /\b(?:tao|them|lap|khoi tao)\s+(?:moi\s+)?([2-9]\d*)\s+(?:ho so|nhan su|lao dong|hoc vien|danh muc|san pham|hop dong|doi tac|cong viec|du an)\b/.exec(normalize(text));
  const supportsBatchCreate = workflow.fields.some(field => field.structure?.type === "array");
  if (createCount && operation.assistantMetadata?.intent === "create" && !supportsBatchCreate) {
    return { ok: false, clarification: "Thao tác này chỉ tạo một hồ sơ mỗi lần. Mình chưa thực hiện vì yêu cầu nêu số lượng nhiều hơn." };
  }
  return { ok: true };
}
