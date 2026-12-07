import { askCustomerQuoteAi, parseCustomerQuotePrompt, shortlistCatalog } from "./customer-quote-ai.js";
import type { CatalogItem } from "./types.js";
import type { ObjectId } from "mongodb";
import { minimumQuantityInstructions, resolveMinimumQuantity } from "./product-quantity.js";

export interface BudgetPlanInput { description: string; budget: number; area?: number; floors?: number }
export interface BudgetPlanClarification { question: string; answer: string }
const isConstructionRequest = (description: string) => /\b(xay (?:nha|toa|cong trinh)|sua(?: chua)? (?:\d+ )?(?:phong|nha|can ho)|cai tao|thi cong|lat|op lat|son tuong|chong tham|toa nha|nha pho|can ho|cong trinh|phong ngu|san nha)\b/.test(normalize(description));
export interface BudgetPlanLine {
  catalogItemId: string; sku: string; name: string; unit: string; unitPrice: number; currency: string;
  quantity: number | null; lineTotal: number | null; reason: string;
  quantityBasis?: "measured" | "estimated"; quantityNote?: string;
  description?: string; catalogAttributes?: Record<string, string>;
}
export interface BudgetPlanResult {
  scope: string; budget: number; currency: string; lines: BudgetPlanLine[];
  knownTotal: number | null; total: number | null; difference: number | null;
  questions: string[]; missingProducts: string[]; assumptions: string[];
  scenario?: { area?: number; floors?: number };
  provisional?: boolean;
  clarifications?: Array<{ question: string; answer: string }>;
  assumptionConfirmations?: boolean[];
  resolvedMissingProducts?: string[];
}
export interface SavedBudgetPlan {
  _id?: ObjectId; companyId: string; createdBy: string; input: BudgetPlanInput;
  result: BudgetPlanResult; createdAt: Date; updatedAt?: Date;
}

export function recomputeBudgetPlanTotals(result: BudgetPlanResult): BudgetPlanResult {
  const currencies = new Set(result.lines.map((line) => line.currency));
  const sameCurrency = currencies.size <= 1;
  const knownTotal = sameCurrency ? Math.round(result.lines.reduce((sum, line) => sum + (line.lineTotal ?? 0), 0) * 100) / 100 : null;
  const pricedLinesComplete = result.lines.length > 0 && result.lines.every((line) => line.quantity !== null && line.lineTotal !== null) && sameCurrency && result.currency === "VND";
  const total = pricedLinesComplete ? knownTotal : null;
  const assumptionsConfirmed = result.assumptions.every((_, index) => result.assumptionConfirmations?.[index] === true);
  const difference = total !== null && result.questions.length === 0 && result.missingProducts.length === 0 && assumptionsConfirmed
    ? Math.round((result.budget - total) * 100) / 100 : null;
  const provisional = result.lines.some((line) => line.quantityBasis === "estimated" && line.quantity !== null);
  return { ...result, knownTotal, total, difference, provisional };
}

export function clarificationInput(input: BudgetPlanInput, clarifications: BudgetPlanClarification[]): BudgetPlanInput {
  const areaAnswer = [...clarifications].reverse().find(({ question, answer }) => /dien tich/.test(normalize(question)) && /(m²|m2|mét vuông|met vuong)/i.test(answer));
  const areaMatch = areaAnswer?.answer.match(/(\d+(?:[.,]\d+)?)\s*(?:m²|m2|mét vuông|met vuong)/i);
  const confirmedArea = areaMatch ? Number(areaMatch[1].replace(",", ".")) : undefined;
  const confirmedFacts = clarifications.map(({ question, answer }) => `- Câu hỏi đã được xác nhận: ${question}\n  Câu trả lời: ${answer}`).join("\n");
  return {
    ...input,
    ...(confirmedArea && confirmedArea > 0 ? { area: confirmedArea } : {}),
    description: `Thông tin đã được người dùng xác nhận; không hỏi lại nội dung này, kể cả khi diễn đạt khác:\n${confirmedArea ? `Diện tích ${confirmedArea} m² đã xác nhận.\n` : ""}${confirmedFacts}\nYêu cầu ban đầu: ${input.description}`,
  };
}

function clarificationList(value?: BudgetPlanClarification | BudgetPlanClarification[]) {
  if (!value) return [];
  return Array.isArray(value) ? value : [value];
}

export function recalculationInput(input: BudgetPlanInput, result: BudgetPlanResult, next?: BudgetPlanClarification | BudgetPlanClarification[]): BudgetPlanInput {
  const clarifications = [...(result.clarifications ?? []), ...clarificationList(next)];
  const clarified = clarifications.length ? clarificationInput(input, clarifications) : input;
  const confirmedLines = result.lines.filter((line) => line.quantityNote === "Số lượng do người dùng xác nhận" || line.reason.startsWith("Bổ sung cho hạng mục:"));
  const facts = [
    ...confirmedLines.map((line) => `${line.name} (SKU ${line.sku}): ${line.quantity ?? "chưa rõ"} ${line.unit}`),
    ...result.assumptions.flatMap((assumption, index) => result.assumptionConfirmations?.[index] ? [assumption] : []),
  ];
  return facts.length ? { ...clarified, description: `${clarified.description}\nSản phẩm, số lượng và giả định đã được người dùng xác nhận; giữ các mục này:\n${facts.join("\n")}` } : clarified;
}

export function mergeBudgetPlanAfterClarification(
  previous: BudgetPlanResult,
  proposed: BudgetPlanResult,
  clarification?: BudgetPlanClarification | BudgetPlanClarification[],
): BudgetPlanResult {
  const appliedClarifications = clarificationList(clarification);
  const clarifications = [...(previous.clarifications ?? []), ...appliedClarifications];
  const previousById = new Map(previous.lines.map((line) => [line.catalogItemId, line]));
  const manualLines = previous.lines.filter((line) => line.quantityNote === "Số lượng do người dùng xác nhận" || line.reason.startsWith("Bổ sung cho hạng mục:"));
  const lines = proposed.lines.map((line) => {
    const saved = previousById.get(line.catalogItemId);
    if (saved?.quantityNote !== "Số lượng do người dùng xác nhận" || saved.quantity === null) return line;
    return { ...line, quantity: saved.quantity, quantityBasis: "measured" as const, quantityNote: saved.quantityNote,
      lineTotal: Math.round((line.unitPrice * saved.quantity + Number.EPSILON) * 100) / 100 };
  });
  for (const line of manualLines) if (!lines.some((entry) => entry.catalogItemId === line.catalogItemId)) lines.push(line);
  const resolvedMissingProducts = previous.resolvedMissingProducts ?? [];
  return recomputeBudgetPlanTotals({
    ...proposed,
    lines,
    questions: dedupeBudgetQuestions(proposed.questions.filter((question) => !clarifications.some((entry) => answerResolvesClarification(entry, question)))),
    missingProducts: proposed.missingProducts.filter((name) => !resolvedMissingProducts.includes(name)),
    clarifications,
    resolvedMissingProducts,
    assumptionConfirmations: proposed.assumptions.map((assumption) => previous.assumptions.some((saved, index) => saved === assumption && previous.assumptionConfirmations?.[index] === true)),
  });
}

const strings = (value: unknown, max: number) => Array.isArray(value)
  ? value.filter((item): item is string => typeof item === "string" && Boolean(item.trim())).slice(0, max).map((item) => item.trim().slice(0, 250))
  : [];

function normalize(value: string) {
  return value.toLocaleLowerCase("vi").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d");
}

const clarificationStopWords = new Set([
  "a", "bao", "bang", "bi", "boi", "cac", "can", "cho", "chua", "co", "cua", "dang", "da", "de",
  "du", "giua", "hay", "hien", "hoac", "khi", "khong", "la", "moi", "mot", "nao", "nha", "nhung", "neu",
  "o", "phai", "theo", "thi", "tren", "trong", "tung", "va", "ve", "voi", "xin", "cung", "nhu", "kien", "lap",
]);

function clarificationTokens(question: string) {
  const normalized = normalize(question).replace(/wi[\s\u2010-\u2015-]*fi/g, "wifi");
  const tokens: string[] = normalized.match(/[a-z0-9]+/g) ?? [];
  return new Set(tokens
    .filter((token: string) => token.length > 1 && !clarificationStopWords.has(token))
    .map((token) => token === "internet" ? "mang" : token === "truyen" ? "duong" : token));
}

function sameClarificationQuestion(left: string, right: string) {
  const key = (value: string) => normalize(value)
    .replace(/wi[\s\u2010-\u2015-]*fi/g, "wifi")
    .replace(/internet/g, "mang")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
  return key(left) === key(right);
}

function answerResolvesClarification(clarification: BudgetPlanClarification, proposedQuestion: string) {
  if (sameClarificationQuestion(clarification.question, proposedQuestion)) return true;
  if (!areDuplicateClarifications(clarification.question, proposedQuestion)) return false;
  const answer = normalize(clarification.answer);
  const proposed = normalize(proposedQuestion);
  const clearlyNoEquipment = /\b(nha moi chua co gi|chua co gi|chua co thiet bi|chua lap thiet bi|chua lap dat)\b/.test(answer);
  const asksOnlyWhetherNetworkEquipmentExists = /\b(modem|router|wifi|internet|mang|day mang)\b/.test(proposed)
    && !/\b(dien tich|so do|mat bang|vi tri|tung tang|phu song|coverage)\b/.test(proposed);
  return clearlyNoEquipment && asksOnlyWhetherNetworkEquipmentExists;
}

function areDuplicateClarifications(left: string, right: string) {
  const leftNumbers = normalize(left).match(/\d+(?:[.,]\d+)?/g) ?? [];
  const rightNumbers = normalize(right).match(/\d+(?:[.,]\d+)?/g) ?? [];
  if (leftNumbers.length && rightNumbers.length && leftNumbers.join("|") !== rightNumbers.join("|")) return false;
  const leftTokens = clarificationTokens(left);
  const rightTokens = clarificationTokens(right);
  if (!leftTokens.size || !rightTokens.size) return normalize(left).trim() === normalize(right).trim();
  const shared = [...leftTokens].filter((token) => rightTokens.has(token)).length;
  const union = new Set([...leftTokens, ...rightTokens]).size;
  const overlap = shared / Math.min(leftTokens.size, rightTokens.size);
  return shared / union >= 0.55 || (shared >= 3 && overlap >= 0.55);
}

export function dedupeBudgetQuestions(questions: string[]) {
  const unique: string[] = [];
  for (const rawQuestion of questions) {
    const question = rawQuestion.trim().replace(/\s+/g, " ");
    if (!question) continue;
    const duplicateIndex = unique.findIndex((existing) => areDuplicateClarifications(existing, question));
    if (duplicateIndex === -1) {
      unique.push(question);
      continue;
    }
    if (clarificationTokens(question).size > clarificationTokens(unique[duplicateIndex]!).size) unique[duplicateIndex] = question;
  }
  return unique;
}

interface HomeEquipmentQuantities {
  indoorLamps?: number;
  yardLamps?: number;
  totalLamps?: number;
  cameraCount?: number;
  cameraCountFromLocations?: boolean;
  indoorLampsAreEstimated?: boolean;
}

function customerProvidedFactSegments(description: string) {
  const requestMarker = "Yêu cầu ban đầu:";
  const requestStart = description.lastIndexOf(requestMarker);
  if (requestStart === -1) return [description];
  const originalRequest = description.slice(requestStart + requestMarker.length).trim();
  const answerPattern = /(?:^|\n)\s*Câu trả lời:\s*([\s\S]*?)(?=\n\s*- Câu hỏi đã được xác nhận:|\n\s*(?:Yêu cầu ban đầu:|Sản phẩm, số lượng và giả định đã được người dùng xác nhận)|$)/g;
  const answers = [...description.matchAll(answerPattern)].map((match) => match[1]?.trim()).filter((answer): answer is string => Boolean(answer));
  return [originalRequest, ...answers];
}

function customerProvidedFacts(description: string) {
  return customerProvidedFactSegments(description).join("\n");
}

function confirmedQuestionAnswers(description: string) {
  const pairPattern = /- Câu hỏi đã được xác nhận:\s*([^\n]+)\n\s*Câu trả lời:\s*([\s\S]*?)(?=\n\s*- Câu hỏi đã được xác nhận:|\n\s*Yêu cầu ban đầu:|$)/g;
  return [...description.matchAll(pairPattern)].flatMap((match) => {
    const question = match[1]?.trim();
    const answer = match[2]?.trim();
    return question && answer ? [{ question, answer }] : [];
  });
}

function countRoomMentions(text: string, expression: string) {
  const matcher = new RegExp(`(?:^|[^a-z0-9])(?:(\\d+)\\s*)?(?:${expression})(?=$|[^a-z0-9])`, "g");
  let maximum = 0;
  for (const match of text.matchAll(matcher)) maximum = Math.max(maximum, Number(match[1] ?? 1));
  return maximum;
}

function sumRoomMentions(text: string, expression: string) {
  const matcher = new RegExp(`(?:^|[^a-z0-9])(?:(\\d+)\\s*)?(?:${expression})(?=$|[^a-z0-9])`, "g");
  let total = 0;
  for (const match of text.matchAll(matcher)) total += Number(match[1] ?? 1);
  return total;
}

function inferHomeEquipmentQuantities(description: string): HomeEquipmentQuantities {
  const text = normalize(customerProvidedFacts(description));
  const factSegments = customerProvidedFactSegments(description).map(normalize);
  const cameraLocationAnswers = confirmedQuestionAnswers(description).filter(({ question }) => {
    const normalizedQuestion = normalize(question);
    return /\bcamera\b/.test(normalizedQuestion) && /\b(vi tri|o dau|lap dat|lap camera)\b/.test(normalizedQuestion)
      && !/\b(dien tich|so phong|so do|mat bang|tung tang)\b/.test(normalizedQuestion);
  }).map(({ answer }) => normalize(answer));
  const cameraText = cameraLocationAnswers.length ? cameraLocationAnswers.join(" ") : text;
  const rooms = [
    "phong\\s+khach", "phong\\s+an|nha\\s+an", "phong\\s+ngu", "nha\\s+ve\\s+sinh|phong\\s+ve\\s+sinh|wc",
    "phong\\s+doc\\s+sach", "phong\\s+kho", "phong\\s+giat", "phong\\s+lam\\s+viec", "phong\\s+hoc", "phong\\s+bep|nha\\s+bep",
  ];
  const roomCount = Math.max(0, ...factSegments.map((segment) => rooms.reduce((sum, expression) => sum + sumRoomMentions(segment, expression), 0)));
  const livingRoomCount = countRoomMentions(text, "phong\\s+khach");
  const perRoomLamps = text.match(/(?:\bmoi phong\b[^\n.;!?]{0,100}?\b(?:it nhat\s*)?(\d+)\s*(?:bong\s*)?den\b|\b(?:it nhat\s*)?(\d+)\s*(?:bong\s*)?den\b[^\n.;!?]{0,60}?\bmoi phong\b)/);
  const livingRoomLamps = text.match(/(?:\bphong khach\b[^\n.;!?]{0,60}?\b(\d+)\s*(?:bong\s*)?den\b|\b(\d+)\s*(?:bong\s*)?den\b[^\n.;!?]{0,60}?\bphong khach\b)/);
  const yardLamps = text.match(/(?:\b(?:san nha|san vuon|san truoc|ngoai troi)\b[^\n.;!?]{0,60}?\b(\d+)\s*(?:bong\s*)?den\b|\b(\d+)\s*(?:bong\s*)?den\b[^\n.;!?]{0,60}?\b(?:san nha|san vuon|san truoc|ngoai troi)\b)/);
  const result: HomeEquipmentQuantities = {};
  const perRoomCount = perRoomLamps ? Number(perRoomLamps[1] ?? perRoomLamps[2]) : undefined;
  const livingCount = livingRoomLamps ? Number(livingRoomLamps[1] ?? livingRoomLamps[2]) : undefined;
  const yardCount = yardLamps ? Number(yardLamps[1] ?? yardLamps[2]) : undefined;
  if (roomCount > 0 && perRoomCount && perRoomCount <= 100) {
    result.indoorLamps = roomCount * perRoomCount;
    if (livingCount && livingRoomCount > 0) result.indoorLamps += livingCount - perRoomCount;
    result.indoorLampsAreEstimated = true;
  }
  if (yardCount && yardCount <= 10_000) result.yardLamps = yardCount;
  if (result.indoorLamps !== undefined && result.yardLamps !== undefined) result.totalLamps = result.indoorLamps + result.yardLamps;

  const explicitCameraCount = cameraText.match(/\b(\d+)\s*(?:camera|cam)\b|\b(?:camera|cam)\s*(?:x|:)?\s*(\d+)\b/);
  if (explicitCameraCount) {
    const count = Number(explicitCameraCount[1] ?? explicitCameraCount[2]);
    if (count > 0 && count <= 10_000) result.cameraCount = count;
  } else if (/\b(camera|cctv|webcam)\b/.test(text) || cameraLocationAnswers.length > 0) {
    const locations = new Set<string>();
    const locationPatterns: Array<[string, string]> = [
      ["yard", "san nha|san vuon|san truoc|\\bsan\\b"], ["entrance", "cong chinh|cong vao|cong nha|\\bcong\\b"],
      ["living", "phong khach"], ["dining", "phong an|nha an"], ["kitchen", "phong bep|nha bep"],
      ["bathroom", "nha ve sinh|phong ve sinh|wc"], ["office", "phong lam viec"], ["reading", "phong doc sach"],
      ["storage", "phong kho"], ["laundry", "phong giat"],
    ];
    for (const [key, expression] of locationPatterns) {
      if (new RegExp(`(?:^|[^a-z0-9])(?:${expression})(?=$|[^a-z0-9])`).test(cameraText)) locations.add(key);
    }
    const bedroomCount = countRoomMentions(cameraText, "phong\\s+ngu");
    if (bedroomCount > 0) locations.add(`bedrooms:${bedroomCount}`);
    const hallFloors = [...cameraText.matchAll(/\bhanh lang(?: tang (\d+))?\b/g)].map((match) => match[1] ? `hall:${match[1]}` : "hall:unspecified");
    hallFloors.forEach((location) => locations.add(location));
    if (locations.size > 0) {
      result.cameraCount = [...locations].reduce((sum, location) => sum + (location.startsWith("bedrooms:") ? Number(location.split(":")[1]) : 1), 0);
      result.cameraCountFromLocations = true;
    }
  }
  return result;
}

function catalogSuggestsLighting(item: CatalogItem) {
  return /\b(den|bong den|bulb|lighting|light)\b/.test(normalize(`${item.name} ${item.description} ${Object.values(item.attributes ?? {}).join(" ")}`));
}

function catalogSuggestsCamera(item: CatalogItem) {
  return /\b(camera|cctv|webcam|hikvision|dahua)\b/.test(normalize(`${item.name} ${item.description} ${Object.values(item.attributes ?? {}).join(" ")}`));
}

function catalogSuggestsOutdoorLighting(item: CatalogItem) {
  return /\b(ngoai troi|nang luong mat troi|san vuon|den duong|ip65|ip66|ip67|waterproof|outdoor)\b/.test(normalize(`${item.name} ${item.description} ${Object.values(item.attributes ?? {}).join(" ")}`));
}

function inferCatalogQuantityOverrides(
  selected: unknown[],
  bySku: Map<string, CatalogItem>,
  quantities: HomeEquipmentQuantities,
) {
  const overrides = new Map<string, { quantity: number; basis: "measured" | "estimated"; note: string }>();
  const items = selected.flatMap((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return [];
    const sku = (entry as Record<string, unknown>).sku;
    const item = typeof sku === "string" ? bySku.get(sku) : undefined;
    return item ? [item] : [];
  });
  const lights = items.filter(catalogSuggestsLighting);
  const outdoorLights = lights.filter(catalogSuggestsOutdoorLighting);
  const indoorLights = lights.filter((item) => !catalogSuggestsOutdoorLighting(item));
  if (lights.length === 1) {
    const item = lights[0]!;
    const outdoor = catalogSuggestsOutdoorLighting(item);
    const quantity = outdoor ? quantities.yardLamps : quantities.totalLamps ?? quantities.indoorLamps;
    if (quantity !== undefined) {
      const estimated = !outdoor && (quantities.totalLamps !== undefined || quantities.indoorLampsAreEstimated === true);
      overrides.set(item.sku, { quantity, basis: estimated ? "estimated" : "measured",
        note: !outdoor && quantities.totalLamps !== undefined
          ? `Tạm tính ${quantities.indoorLamps} đèn trong nhà theo ${quantities.indoorLampsAreEstimated ? "mức tối thiểu mỗi phòng" : "số lượng đã nêu"}, cộng ${quantities.yardLamps} đèn sân.`
          : !outdoor && quantities.indoorLamps !== undefined
            ? `Tạm tính ${quantity} đèn trong nhà theo số phòng và mức đèn mỗi phòng đã nêu.`
            : `Theo yêu cầu người dùng: ${quantity} đèn ngoài trời.` });
    }
  } else if (quantities.indoorLamps !== undefined && quantities.yardLamps !== undefined && indoorLights.length === 1 && outdoorLights.length === 1) {
    overrides.set(indoorLights[0]!.sku, { quantity: quantities.indoorLamps, basis: "estimated",
      note: `Tạm tính ${quantities.indoorLamps} đèn trong nhà theo số phòng và mức đèn mỗi phòng đã nêu.` });
    overrides.set(outdoorLights[0]!.sku, { quantity: quantities.yardLamps, basis: "measured",
      note: `Theo yêu cầu người dùng: ${quantities.yardLamps} đèn ngoài trời.` });
  } else if (quantities.indoorLamps !== undefined && indoorLights.length === 1 && outdoorLights.length === 0) {
    overrides.set(indoorLights[0]!.sku, { quantity: quantities.indoorLamps, basis: "estimated",
      note: `Tạm tính ${quantities.indoorLamps} đèn trong nhà theo số phòng và mức đèn mỗi phòng đã nêu.` });
  } else if (quantities.yardLamps !== undefined && outdoorLights.length === 1 && indoorLights.length === 0) {
    overrides.set(outdoorLights[0]!.sku, { quantity: quantities.yardLamps, basis: "measured",
      note: `Theo yêu cầu người dùng: ${quantities.yardLamps} đèn ngoài trời.` });
  }
  const cameras = items.filter(catalogSuggestsCamera);
  if (quantities.cameraCount !== undefined && cameras.length === 1) {
    const count = quantities.cameraCount;
    overrides.set(cameras[0]!.sku, { quantity: count, basis: quantities.cameraCountFromLocations ? "estimated" : "measured",
      note: quantities.cameraCountFromLocations ? `Tạm tính 1 camera mỗi vị trí người dùng nêu (${count} vị trí).` : `Theo số lượng camera người dùng nêu: ${count}.` });
  }
  return overrides;
}

function pcCompatibilityQuestions(description: string, lines: BudgetPlanLine[], catalog: CatalogItem[]) {
  if (!/\b(pc|may tinh|cpu|gaming)\b/.test(normalize(description))) return [];
  const selected = catalog.filter((item) => lines.some((line) => line.sku === item.sku));
  const powerSupplies = selected.filter((item) => /\b(nguon|psu)\b/.test(normalize(item.name)));
  const powerWatts = powerSupplies.map((item) => Number(normalize(item.name).match(/\b(\d{3,4})\s*w\b/)?.[1] ?? 0));
  const gpuMinimum = Math.max(0, ...selected.filter((item) => /\b(card do hoa|gpu)\b/.test(normalize(item.name)))
    .map((item) => Number(normalize(item.description).match(/nguon de xuat\s*(\d{3,4})\s*w\b/)?.[1] ?? 0)));
  const selectedPower = Math.max(0, ...powerWatts);
  return gpuMinimum > 0 && selectedPower > 0 && selectedPower < gpuMinimum
    ? [`Nguồn ${selectedPower}W thấp hơn mức ${gpuMinimum}W được đề xuất cho card đồ họa; cần chọn nguồn phù hợp.`] : [];
}

export function validMissingProducts(names: string[], catalog: CatalogItem[]) {
  return names.filter((name) => {
    const normalized = normalize(name);
    if (/\b(khac|nhu)\b/.test(normalized) || /\b(vat lieu hoan thien|hang muc|he thong)\b/.test(normalized)) return false;
    const terms = normalized.match(/[a-z0-9]+/g) ?? [];
    const required = terms[0] === "nhan" && terms[1] === "cong" ? 3
      : terms.length === 1 && /^(cpu|ram|gpu|ssd|psu|mainboard)$/.test(terms[0] ?? "") ? 1 : 2;
    if (terms.length < required) return false;
    return !catalog.some((item) => {
      const itemTerms = normalize(item.name).match(/[a-z0-9]+/g) ?? [];
      return terms.slice(0, required).every((term, index) => itemTerms[index] === term);
    });
  });
}

export function buildBudgetPlan(input: BudgetPlanInput, catalog: CatalogItem[], raw: Record<string, unknown>, missing: string[]): BudgetPlanResult {
  const bySku = new Map(catalog.map((item) => [item.sku, item]));
  const seen = new Set<string>();
  const parsed = parseCustomerQuotePrompt(input.description);
  const construction = isConstructionRequest(input.description);
  const assumedArea = construction && typeof raw.assumedArea === "number" && Number.isFinite(raw.assumedArea) && raw.assumedArea >= 5 && raw.assumedArea <= 100_000 ? raw.assumedArea : undefined;
  const assumedFloors = construction && typeof raw.assumedFloors === "number" && Number.isInteger(raw.assumedFloors) && raw.assumedFloors >= 1 && raw.assumedFloors <= 200 ? raw.assumedFloors : undefined;
  const area = input.area ?? parsed.area ?? assumedArea;
  const floors = input.floors ?? parsed.floors ?? assumedFloors;
  const areaConflict = Boolean(input.area && parsed.area && Math.abs(input.area - parsed.area) > 0.01);
  const provisionalScenario = Boolean((!input.area && !parsed.area && assumedArea) || (!input.floors && !parsed.floors && assumedFloors));
  const selected = Array.isArray(raw.items) ? raw.items.slice(0, 30) : [];
  const homeQuantities = inferHomeEquipmentQuantities(input.description);
  const quantityOverrides = inferCatalogQuantityOverrides(selected, bySku, homeQuantities);
  const lines: BudgetPlanLine[] = [];
  const quantityQuestions: Array<{ sku: string; question: string }> = [];
  for (const entry of selected) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const row = entry as Record<string, unknown>;
    const item = typeof row.sku === "string" ? bySku.get(row.sku) : undefined;
    if (!item || seen.has(item.sku) || !Number.isFinite(item.price) || item.price < 0) continue;
    seen.add(item.sku);
    const basis = row.basis;
    let quantity: number | null = null;
    let quantityBasis: "measured" | "estimated" | undefined;
    let quantityNote: string | undefined;
    if (basis === "floor_area" && construction && area && !areaConflict && ["m²", "m2"].includes(item.unit.toLowerCase().replace(/\s/g, ""))) quantity = Math.round(area * (floors ?? 1) * 100) / 100;
    if (quantity !== null) {
      quantityBasis = provisionalScenario ? "estimated" : "measured";
      quantityNote = provisionalScenario ? `Diện tích giả định ${area} m² × ${floors ?? 1} tầng` : `Diện tích ${area} m² × ${floors ?? 1} tầng`;
    }
    const evidence = typeof row.evidence === "string" ? row.evidence.trim() : "";
    if (basis === "explicit" && evidence && input.description.includes(evidence)
      && typeof row.quantity === "number" && Number.isFinite(row.quantity) && row.quantity > 0 && row.quantity <= 1_000_000
      && evidence.includes(String(row.quantity))) {
      quantity = Math.round(row.quantity * 100) / 100;
      quantityBasis = "measured";
      quantityNote = `Theo yêu cầu: ${evidence.slice(0, 120)}`;
    }
    const estimateNote = typeof row.quantityNote === "string" ? row.quantityNote.trim().slice(0, 220) : "";
    if (basis === "estimated" && !areaConflict && typeof row.quantity === "number" && Number.isFinite(row.quantity)
      && row.quantity > 0 && row.quantity <= 1_000_000 && estimateNote.length >= 8) {
      quantity = Math.round(row.quantity * 100) / 100;
      quantityBasis = "estimated";
      quantityNote = estimateNote;
    }
    if (!areaConflict && !(basis === "floor_area" && quantity !== null)) {
      const floorRequirement = basis === "floor_area" && construction && area
        ? `Tổng diện tích áp dụng: ${area * (floors ?? 1)} m²` : undefined;
      const requestText = [input.description, ...(input.area ? [`Diện tích: ${input.area} m²`] : []), floorRequirement ?? ""].join("\n");
      const minimum = resolveMinimumQuantity(item, requestText, floorRequirement ? { quantity: area! * (floors ?? 1), unit: "m²", evidence: floorRequirement } : row.quantityRequirement);
      if (minimum.status === "resolved") {
        quantity = minimum.quantity;
        quantityBasis = floorRequirement && provisionalScenario ? "estimated" : "measured";
        quantityNote = minimum.note;
      } else if (minimum.status === "unresolved") {
        quantity = null;
        quantityNote = undefined;
        quantityQuestions.push({ sku: item.sku, question: minimum.question });
      }
    }
    if (quantityNote && /\b(hao hut|du phong|waste|wastage)\b/.test(normalize(quantityNote))
      && !/\b(khong (?:cong |tinh |bao gom )?hao hut|chua (?:cong |tinh |bao gom )?hao hut|no wast)/.test(normalize(quantityNote))) {
      quantity = null;
      quantityQuestions.push({ sku: item.sku, question: `${item.name}: cần số lượng tối thiểu theo nhu cầu, không cộng hao hụt hoặc dự phòng.` });
    }
    const deterministic = quantityOverrides.get(item.sku);
    if (deterministic) {
      quantity = deterministic.quantity;
      quantityBasis = deterministic.basis;
      quantityNote = deterministic.note;
    }
    const reason = typeof row.reason === "string" ? row.reason.trim().slice(0, 240) : "Phù hợp với phạm vi công việc";
    lines.push({ catalogItemId: String(item._id), sku: item.sku, name: item.name, unit: item.unit, unitPrice: item.price, currency: item.currency,
      description: item.description, catalogAttributes: item.attributes ?? {},
      quantity, lineTotal: quantity === null ? null : Math.round(item.price * quantity * 100) / 100, reason,
      ...(quantityBasis ? { quantityBasis } : {}), ...(quantityNote ? { quantityNote } : {}) });
  }
  const currencies = new Set(lines.map((line) => line.currency));
  const currency = lines[0]?.currency ?? catalog[0]?.currency ?? "VND";
  const knownTotal = currencies.size > 1 ? null : Math.round(lines.reduce((sum, line) => sum + (line.lineTotal ?? 0), 0) * 100) / 100;
  const missingProducts = validMissingProducts([...new Set([...missing, ...strings(raw.missingProducts, 20)])], catalog).slice(0, 20);
  const requiresClarification = lines.some((line) => line.quantity === null) || missingProducts.length > 0 || areaConflict;
  const questions = requiresClarification ? dedupeBudgetQuestions(strings(raw.questions, 6)) : [];
  questions.push(...quantityQuestions.filter(({ sku }) => !quantityOverrides.has(sku)).map(({ question }) => question));
  if (areaConflict) questions.push("Diện tích trong mô tả khác với ô diện tích; hãy xác nhận số đúng.");
  if (lines.some((line) => line.quantity === null) && !questions.length) questions.push("Cần xác nhận số lượng hoặc kích thước cho các hạng mục chưa tính được.");
  if (currencies.size > 1) questions.push("Bảng giá chứa nhiều loại tiền tệ; cần chọn một loại trước khi tính tổng.");
  if (currency !== "VND") questions.push("Ngân sách nhập bằng VND nhưng sản phẩm dùng tiền tệ khác; cần quy đổi trước khi so sánh.");
  questions.push(...pcCompatibilityQuestions(input.description, lines, catalog));
  const pricedLinesComplete = lines.length > 0 && lines.every((line) => line.quantity !== null) && currencies.size === 1 && !areaConflict && currency === "VND";
  const provisional = provisionalScenario || lines.some((line) => line.quantityBasis === "estimated");
  const estimatedQuantityAssumptions = [...quantityOverrides.values()].filter((entry) => entry.basis === "estimated").map((entry) => entry.note);
  const assumptions = [...new Set([...strings(raw.assumptions, 8), ...estimatedQuantityAssumptions])].slice(0, 8);
  if (provisionalScenario) assumptions.unshift(`Quy mô giả định để tính sơ bộ: ${area ?? "chưa rõ"} m² mỗi tầng, ${floors ?? "chưa rõ"} tầng.`);
  const budgetComparable = pricedLinesComplete && missingProducts.length === 0 && questions.length === 0 && assumptions.length === 0;
  return { scope: typeof raw.scope === "string" ? raw.scope.slice(0, 300) : input.description,
    budget: input.budget, currency, lines, knownTotal,
    total: pricedLinesComplete ? knownTotal : null, difference: budgetComparable && knownTotal !== null ? Math.round((input.budget - knownTotal) * 100) / 100 : null,
    questions: dedupeBudgetQuestions(questions), missingProducts, assumptions, provisional,
    ...(provisionalScenario ? { scenario: { ...(area ? { area } : {}), ...(floors ? { floors } : {}) } } : {}) };
}

export async function suggestBudgetPlan(input: BudgetPlanInput, catalog: CatalogItem[]): Promise<BudgetPlanResult> {
  const brief = JSON.stringify(input);
  const plan = await askCustomerQuoteAi([
    { role: "system", content: "Bạn là chuyên viên tư vấn mua sắm theo ngân sách cho MỌI ngành hàng. Xác định lĩnh vực từ yêu cầu khách và bảng giá; không mặc định là xây dựng. Trả JSON {scope:string,needs:[{name:string,searchTerms:string[]}],questions:string[]}. needs gồm sản phẩm hoặc dịch vụ cụ thể, thiết yếu để đáp ứng yêu cầu; tối đa 20. Nếu khách muốn lắp PC, xét CPU, mainboard, RAM, lưu trữ, nguồn, vỏ, card đồ họa khi chơi game và tản nhiệt khi CPU không ghi kèm sẵn; xét khả năng tương thích. Chỉ thêm màn hình hoặc phụ kiện khi khách yêu cầu. Nếu là xây dựng, xét vật tư và nhân công đúng phạm vi. Không tự thêm hạng mục ngoài yêu cầu. Chỉ hỏi thông tin thực sự cần để chọn sản phẩm hoặc tính số lượng. Không giả định ngành, kích thước, số lượng hay giá. Chỉ trả JSON." },
    { role: "system", content: "Trong request có thể có các câu hỏi đã hỏi và câu trả lời người dùng đã xác nhận. Không hỏi lại thông tin đã trả lời, kể cả khi có thể diễn đạt theo cách khác. Chỉ đưa vào questions dữ liệu còn thiếu; gộp các chi tiết còn thiếu cùng một chủ đề vào một câu hỏi ngắn." },
    { role: "user", content: brief },
  ]);
  const needs = Array.isArray(plan.needs) ? plan.needs.slice(0, 15).flatMap((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return [];
    const row = entry as Record<string, unknown>;
    if (typeof row.name !== "string" || !row.name.trim()) return [];
    return [{ name: row.name.trim().slice(0, 120), searchTerms: strings(row.searchTerms, 6) }];
  }) : [];
  const shortlist = shortlistCatalog({ scope: "", needs, questions: [] }, catalog);
  const candidates = catalog.length <= 150 ? catalog : shortlist.available;
  const raw = await askCustomerQuoteAi([
    { role: "system", content: "Lập phương án sản phẩm/dịch vụ và ước tính số lượng từ bảng giá cho đúng lĩnh vực khách yêu cầu. Trả JSON {scope:string,assumedArea:number|null,assumedFloors:number|null,items:[{sku:string,basis:string,quantity:number|null,evidence:string,quantityNote:string,reason:string}],missingProducts:string[],questions:string[],assumptions:string[]}. Chỉ chọn SKU có trong catalog, dùng đúng đơn vị và giá catalog. Nếu lắp PC, chọn các linh kiện tương thích: CPU và socket mainboard, chuẩn RAM, công suất nguồn, kích thước vỏ; đọc thông số nguồn đề xuất trong mô tả GPU và chọn nguồn có công suất ít nhất bằng mức đó. Nếu CPU không ghi có tản nhiệt kèm theo, chọn tản nhiệt phù hợp trong catalog hoặc hỏi xác nhận. Mỗi linh kiện chính thường có số lượng 1 trừ khi yêu cầu khác. Không chọn màn hình/phụ kiện nếu khách không yêu cầu. Nếu là xây dựng, chọn vật tư và nhân công đúng phạm vi; chỉ ngành xây dựng mới dùng assumedArea, assumedFloors hoặc basis=floor_area khi thiếu quy mô và cần một kịch bản giả định rõ ràng. Mọi ngành có thể dùng basis=explicit nếu số lượng có nguyên văn trong mô tả (evidence chép đúng), hoặc basis=estimated với quantity dương và quantityNote giải thích căn cứ. Không lấy ngân sách chia đơn giá để ép số lượng. Nếu chưa thể ước tính có trách nhiệm, dùng basis=unknown, quantity=null và đặt câu hỏi. missingProducts chỉ gồm sản phẩm/dịch vụ thiết yếu cụ thể không có trong catalog. Nêu mọi giả định; đây là tư vấn sơ bộ. Chỉ trả JSON." },
    { role: "system", content: "request chứa các thông tin đã xác nhận dưới dạng câu hỏi và câu trả lời; tuyệt đối không hỏi lại hoặc đổi cách diễn đạt rồi hỏi lại cùng dữ kiện. Questions chỉ gồm dữ liệu cần thêm và chưa được trả lời. Hợp nhất các ý cùng sản phẩm/hệ thống trong một câu hỏi (ví dụ diện tích/sơ đồ và vị trí modem cho Wi-Fi; cách kết nối và thời gian lưu cho camera). Không hỏi người dùng tự ước tính số lượng thiết bị nếu có thể suy ra từ diện tích/sơ đồ và nhu cầu." },
    { role: "system", content: `${minimumQuantityInstructions} Bổ sung trường quantityRequirement vào từng phần tử items khi cần quy đổi.` },
    { role: "user", content: JSON.stringify({ request: input, scope: plan.scope, needs, planningQuestions: strings(plan.questions, 6), catalog: candidates.map((item) => ({ sku: item.sku, name: item.name, description: item.description, attributes: item.attributes ?? {}, unit: item.unit, price: item.price, currency: item.currency })) }) },
  ], true);
  let result = buildBudgetPlan(input, candidates, raw, catalog.length <= 150 ? [] : shortlist.missing);
  const unresolved = result.lines.filter((line) => line.quantity === null);
  if (unresolved.length) {
    try {
    const estimates = await askCustomerQuoteAi([
      { role: "system", content: "Ước tính số lượng cho các SKU còn thiếu theo đúng ngành hàng, mô tả và đơn vị của catalog. Trả JSON {items:[{sku:string,quantity:number,quantityNote:string}]}. quantity phải dương; quantityNote giải thích căn cứ bằng ít nhất một câu. Với bộ PC, linh kiện chính thường là 1 chiếc mỗi loại trừ khi yêu cầu khác; bảo đảm cấu hình tương thích. Với công trình, vật tư và nhân công cùng việc phải nhất quán. Không lấy ngân sách chia đơn giá để ép số lượng và không tạo SKU. Nếu không đủ căn cứ, bỏ dòng đó khỏi items. Chỉ trả JSON." },
      { role: "system", content: `${minimumQuantityInstructions} Bổ sung trường quantityRequirement vào từng phần tử items khi cần quy đổi.` },
      { role: "user", content: JSON.stringify({ description: input.description, scenario: result.scenario, missingQuantities: unresolved.map((line) => ({ sku: line.sku, name: line.name, description: line.description, attributes: line.catalogAttributes, unit: line.unit, unitPrice: line.unitPrice })), alreadyEstimated: result.lines.filter((line) => line.quantity !== null).map((line) => ({ sku: line.sku, name: line.name, quantity: line.quantity, unit: line.unit })) }) },
    ], true);
    const bySku = new Map((Array.isArray(estimates.items) ? estimates.items : []).flatMap((entry) => {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) return [];
      const item = entry as Record<string, unknown>;
      return typeof item.sku === "string" ? [[item.sku, item] as const] : [];
    }));
    const expanded = { ...raw, items: (Array.isArray(raw.items) ? raw.items : []).map((entry) => {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) return entry;
      const item = entry as Record<string, unknown>;
      const estimate = typeof item.sku === "string" ? bySku.get(item.sku) : undefined;
      return estimate ? { ...item, basis: "estimated", quantity: estimate.quantity, quantityNote: estimate.quantityNote, quantityRequirement: estimate.quantityRequirement ?? item.quantityRequirement } : entry;
    }) };
    result = buildBudgetPlan(input, candidates, expanded, catalog.length <= 150 ? [] : shortlist.missing);
    } catch {
      // Keep the usable partial plan when the optional quantity pass is unavailable.
    }
  }
  if (result.total === null || result.missingProducts.length || result.questions.length) result.questions = dedupeBudgetQuestions([...strings(plan.questions, 6), ...result.questions]).slice(0, 8);
  if (result.questions.length) result.difference = null;
  return result;
}
