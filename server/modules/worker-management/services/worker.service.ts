import { hasFieldData, requireCustomFields } from "../../../service/erp-custom-fields";
import { Types } from "mongoose";
import { WorkerModel } from "../models/worker.model";
import { WorkerProjectModel } from "../models/worker-project.model";
import { LaborPartnerModel } from "../labor-partners/models/labor-partner.model";
import { WorkerReferralModel } from "../labor-partners/models/worker-referral.model";
import { WORKER_LABOR_TYPES, type WorkerLaborType, type WorkerStatus } from "../interfaces/worker.interface";
import type { WorkerScope } from "../contracts";

export type { WorkerScope } from "../contracts";

export type WorkerInput = {
  fullName?: unknown;
  phone?: unknown;
  email?: unknown;
  status?: unknown;
  laborType?: unknown;
  nationality?: unknown;
  workPermitNumber?: unknown;
  workPermitExpiry?: unknown;
  note?: unknown;
  branchId?: unknown;
  address?: unknown;
  birthday?: unknown;
  idCard?: unknown;
  registrationDate?: unknown;
  customFields?: unknown;
  projectId?: unknown;
};

export type WorkerListFilters = {
  permitExpiryWithinDays?: number;
  referralStatus?: "linked" | "missing";
};

export type BulkWorkerInput = {
  fullName?: unknown;
  phone?: unknown;
  partnerCode?: unknown;
  email?: unknown;
  idCard?: unknown;
  birthday?: unknown;
  address?: unknown;
  note?: unknown;
  registrationDate?: unknown;
  status?: unknown;
  laborType?: unknown;
  commissionScheme?: unknown;
  nationality?: unknown;
  workPermitNumber?: unknown;
  workPermitExpiry?: unknown;
  customFields?: unknown;
};

export type WorkerBulkImportError = { row: number; name: string; phone: string; reason: string };
export type WorkerBulkImportReferralError = { workerId: string; partnerCode: string; scheme?: "official_monthly" | "seasonal_hourly"; reason: string };

export type WorkerBulkImportResult = {
  importedCount: number;
  skippedCount: number;
  errors: WorkerBulkImportError[];
  importedWorkers?: Array<{ workerId: string; partnerCode: string; laborType: WorkerLaborType; commissionScheme?: "official_monthly" | "seasonal_hourly"; registrationDate: string }>;
  referralErrors?: WorkerBulkImportReferralError[];
};

export function buildWorkerQuery(scope: WorkerScope) {
  return { companyCode: scope.companyCode, ...(scope.branchId ? { branchId: scope.branchId } : {}), deletedAt: null };
}

function normalizeCustomFields(value: unknown) {
  if (!value || Array.isArray(value) || typeof value !== "object") return undefined;
  return value as Record<string, unknown>;
}

/**
 * Reduce a phone number to the digits a Vietnamese subscriber number is made
 * of, so that "0912 345 678", "+84912345678" and "912345678" all resolve to
 * the same stored value. Worker lookups (QR check-in, duplicate detection,
 * bulk import) compare on this form, so writes must use it too.
 */
export function normalizeWorkerPhone(value: unknown): string {
  let digits = String(value ?? "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("84") && digits.length === 11) digits = `0${digits.slice(2)}`;
  if (/^[1-9]\d{8}$/.test(digits)) digits = `0${digits}`;
  return digits;
}

function normalizeWorkerEmail(value: unknown): string {
  return String(value ?? "").trim().toLowerCase();
}

function normalizeIdCard(value: unknown): string {
  return String(value ?? "").replace(/\s/g, "");
}

/**
 * Accept both the stored codes and the Vietnamese labels users type into the
 * import sheet, so "Thời vụ" and "seasonal" land on the same value.
 */
export function normalizeLaborType(value: unknown): WorkerLaborType {
  const raw = String(value ?? "").trim().toLowerCase();
  if (WORKER_LABOR_TYPES.includes(raw as WorkerLaborType)) return raw as WorkerLaborType;
  if (raw.includes("thời vụ") || raw.includes("thoi vu")) return "seasonal";
  if (raw.includes("nước ngoài") || raw.includes("nuoc ngoai")) return "foreign";
  return "official";
}

function workerDateDay(value: unknown): number | null {
  const raw = String(value ?? "").trim();
  let year: number;
  let month: number;
  let day: number;
  let match = raw.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (match) {
    year = Number(match[1]); month = Number(match[2]); day = Number(match[3]);
  } else {
    match = raw.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
    if (!match) return null;
    day = Number(match[1]); month = Number(match[2]); year = Number(match[3]);
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return Math.floor(date.getTime() / 86_400_000);
}

export function isWorkerPermitExpiringWithinDays(value: unknown, days: number, now = new Date()): boolean {
  if (!Number.isSafeInteger(days) || days < 0 || days > 365) return false;
  const todayText = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(now);
  const today = workerDateDay(todayText);
  const expiry = workerDateDay(value);
  return today !== null && expiry !== null && expiry >= today && expiry <= today + days;
}

export function normalizeWorkerInput(input: WorkerInput) {
  const fullName = String(input.fullName || "").trim();
  if (!fullName) throw new Error("Worker full name is required");
  const status: WorkerStatus = ["active", "inactive", "placed"].includes(String(input.status))
    ? String(input.status) as WorkerStatus
    : "active";
  const customFields = normalizeCustomFields(input.customFields);
  const laborType = input.laborType !== undefined ? normalizeLaborType(input.laborType) : undefined;
  // Giấy phép lao động/visa chỉ có nghĩa với lao động nước ngoài: khi chuyển sang
  // loại khác thì xoá luôn để hồ sơ không giữ dữ liệu treo.
  const clearWorkPermit = laborType !== undefined && laborType !== "foreign";
  const workPermit = clearWorkPermit
    ? { workPermitNumber: "", workPermitExpiry: "" }
    : {
        ...(input.workPermitNumber !== undefined
          ? { workPermitNumber: String(input.workPermitNumber || "").trim() }
          : {}),
        ...(input.workPermitExpiry !== undefined
          ? { workPermitExpiry: String(input.workPermitExpiry || "").trim() }
          : {}),
      };
  return {
    fullName,
    ...(input.phone !== undefined ? { phone: normalizeWorkerPhone(input.phone) } : {}),
    ...(input.email !== undefined ? { email: normalizeWorkerEmail(input.email) } : {}),
    status,
    ...(laborType !== undefined ? { laborType } : {}),
    ...(input.nationality !== undefined ? { nationality: String(input.nationality || "").trim() } : {}),
    ...workPermit,
    ...(input.note !== undefined ? { note: String(input.note || "").trim() } : {}),
    ...(input.address !== undefined ? { address: String(input.address || "").trim() } : {}),
    ...(input.birthday !== undefined ? { birthday: String(input.birthday || "").trim() } : {}),
    ...(input.idCard !== undefined ? { idCard: String(input.idCard || "").trim() } : {}),
    ...(input.registrationDate !== undefined ? { registrationDate: String(input.registrationDate || "").trim() } : {}),
    ...(customFields !== undefined ? { customFields } : {}),
    ...(input.branchId !== undefined ? { branchId: String(input.branchId || "").trim() } : {}),
  };
}

export class WorkerService {
  static async list(scope: WorkerScope, filters: WorkerListFilters = {}) {
    const listedWorkers = await WorkerModel.find(buildWorkerQuery(scope)).sort({ createdAt: -1 }).lean();
    const workers = filters.permitExpiryWithinDays === undefined
      ? listedWorkers
      : listedWorkers.filter((worker: any) => worker.laborType === "foreign" && isWorkerPermitExpiringWithinDays(worker.workPermitExpiry, filters.permitExpiryWithinDays!));
    if (!workers.length) return workers;

    const referrals = await WorkerReferralModel.find({
      workerId: { $in: workers.map((worker: any) => worker._id) },
      companyCode: scope.companyCode,
      ...(scope.branchId ? { branchId: scope.branchId } : {}),
      status: { $in: ["pending", "active"] },
    }).sort({ effectiveFrom: -1, createdAt: -1 }).lean();
    if (!referrals.length) return filters.referralStatus === "missing"
      ? workers.map((worker: any) => ({ ...worker, partnerName: "", partnerCode: "" }))
      : filters.referralStatus === "linked" ? [] : workers;

    const partnerIds = Array.from(new Set(referrals.map((referral: any) => String(referral.partnerId))));
    const partners = await LaborPartnerModel.find({
      _id: { $in: partnerIds },
      companyCode: scope.companyCode,
      ...(scope.branchId ? { branchId: scope.branchId } : {}),
      deletedAt: null,
    }).select("_id code name").lean();
    const partnerById = new Map(partners.map((partner: any) => [String(partner._id), { code: partner.code, name: partner.name }]));
    const partnerByWorkerId = new Map<string, { code: string; name: string }>();
    for (const referral of referrals as any[]) {
      const partner = partnerById.get(String(referral.partnerId));
      if (partner && !partnerByWorkerId.has(String(referral.workerId))) partnerByWorkerId.set(String(referral.workerId), partner);
    }
    const enriched = workers.map((worker: any) => ({
      ...worker,
      ...(partnerByWorkerId.has(String(worker._id))
        ? {
            partnerCode: partnerByWorkerId.get(String(worker._id))!.code,
            partnerName: partnerByWorkerId.get(String(worker._id))!.name,
          }
        : {}),
    }));
    return filters.referralStatus === "missing"
      ? enriched.filter((worker: any) => !worker.partnerName)
      : filters.referralStatus === "linked" ? enriched.filter((worker: any) => Boolean(worker.partnerName)) : enriched;
  }
  static async create(scope: WorkerScope, input: WorkerInput) {
    const data = normalizeWorkerInput(input);
    if (hasFieldData(data.customFields)) await requireCustomFields(scope.companyCode);
    else delete data.customFields;
    const worker = await WorkerModel.create({ ...data, companyCode: scope.companyCode, branchId: scope.branchId || data.branchId, deletedAt: null });
    const projectId = typeof input.projectId === "string" ? input.projectId.trim() : "";
    if (projectId && Types.ObjectId.isValid(projectId)) {
      await WorkerProjectModel.findOneAndUpdate(
        {
          _id: new Types.ObjectId(projectId),
          companyCode: scope.companyCode,
          ...(scope.branchId ? { branchId: scope.branchId } : {}),
          deletedAt: null,
        },
        { $addToSet: { workerIds: worker._id } },
      );
    }
    return worker;
  }
  static async update(scope: WorkerScope, id: string, input: WorkerInput) {
    const data = normalizeWorkerInput(input);
    if (hasFieldData(data.customFields)) await requireCustomFields(scope.companyCode);
    else delete data.customFields;
    return WorkerModel.findOneAndUpdate(
      { _id: id, ...buildWorkerQuery(scope) },
      { $set: { ...data, ...(scope.branchId ? { branchId: scope.branchId } : {}) } },
      { returnDocument: 'after' },
    ).lean();
  }
  /**
   * Validate and insert a batch of workers in one round trip. Invalid rows are
   * skipped and reported by their 1-based position in the submitted list so the
   * client can point the user back at the offending spreadsheet row.
   */
  static async bulkCreate(
    scope: WorkerScope,
    rows: BulkWorkerInput[],
    projectId?: string,
  ): Promise<WorkerBulkImportResult> {
    if (rows.some(row => hasFieldData(row.customFields))) await requireCustomFields(scope.companyCode);
    const errors: WorkerBulkImportError[] = [];
    const valid: Record<string, unknown>[] = [];

    const existing = await WorkerModel.find(buildWorkerQuery(scope)).select("phone email idCard").lean();
    const takenPhones = new Set(existing.map((row: any) => normalizeWorkerPhone(row.phone)).filter(Boolean));
    const takenEmails = new Set(existing.map((row: any) => normalizeWorkerEmail(row.email)).filter(Boolean));
    const takenIdCards = new Set(existing.map((row: any) => normalizeIdCard(row.idCard)).filter(Boolean));
    const seenPhones = new Set<string>();

    rows.forEach((row, index) => {
      const rowNumber = index + 1;
      const fullName = String(row.fullName ?? "").trim();
      const phone = normalizeWorkerPhone(row.phone);
      const email = normalizeWorkerEmail(row.email);
      const idCard = normalizeIdCard(row.idCard);
      const fail = (reason: string) => errors.push({ row: rowNumber, name: fullName, phone, reason });

      if (!fullName) return fail("Họ và tên không được để trống.");
      if (!phone) return fail("Số điện thoại không được để trống.");
      if (seenPhones.has(phone)) return fail("Số điện thoại bị trùng lặp trong file.");
      if (takenPhones.has(phone)) return fail("Số điện thoại đã tồn tại trong hệ thống.");
      if (email && takenEmails.has(email)) return fail("Email đã tồn tại trong hệ thống.");
      if (idCard && takenIdCards.has(idCard)) return fail("CCCD/CMND đã tồn tại trong hệ thống.");

      seenPhones.add(phone);
      takenPhones.add(phone);
      if (email) takenEmails.add(email);
      if (idCard) takenIdCards.add(idCard);

      const status: WorkerStatus = ["active", "inactive", "placed"].includes(String(row.status))
        ? (String(row.status) as WorkerStatus)
        : "active";

      valid.push({
        fullName,
        phone,
        ...(String(row.partnerCode ?? "").trim() ? { partnerCode: String(row.partnerCode).trim().toUpperCase() } : {}),
        ...(email ? { email } : {}),
        ...(idCard ? { idCard } : {}),
        ...(row.birthday ? { birthday: String(row.birthday).trim() } : {}),
        ...(row.address ? { address: String(row.address).trim() } : {}),
        ...(row.note ? { note: String(row.note).trim() } : {}),
        registrationDate: String(row.registrationDate ?? "").trim() || new Date().toLocaleDateString("vi-VN"),
        ...(normalizeCustomFields(row.customFields) !== undefined
          ? { customFields: normalizeCustomFields(row.customFields) }
          : {}),
        status,
        laborType: normalizeLaborType(row.laborType),
        ...(row.commissionScheme ? { commissionScheme: String(row.commissionScheme).trim() } : {}),
        ...(row.nationality ? { nationality: String(row.nationality).trim() } : {}),
        ...(normalizeLaborType(row.laborType) === "foreign"
          ? {
              ...(row.workPermitNumber ? { workPermitNumber: String(row.workPermitNumber).trim() } : {}),
              ...(row.workPermitExpiry ? { workPermitExpiry: String(row.workPermitExpiry).trim() } : {}),
            }
          : {}),
        companyCode: scope.companyCode,
        ...(scope.branchId ? { branchId: scope.branchId } : {}),
        deletedAt: null,
      });
    });

    if (!valid.length) {
      return { importedCount: 0, skippedCount: errors.length, errors };
    }

    const inserted = await WorkerModel.insertMany(valid);

    const targetProject = typeof projectId === "string" ? projectId.trim() : "";
    if (targetProject && Types.ObjectId.isValid(targetProject) && inserted.length) {
      await WorkerProjectModel.findOneAndUpdate(
        {
          _id: new Types.ObjectId(targetProject),
          companyCode: scope.companyCode,
          ...(scope.branchId ? { branchId: scope.branchId } : {}),
          deletedAt: null,
        },
        { $addToSet: { workerIds: { $each: inserted.map((worker: any) => worker._id) } } },
      );
    }

    const importedWorkers = inserted
      .map((worker: any, index: number) => {
        const rawScheme = String((valid[index] as any).commissionScheme || "");
        const commissionScheme: "official_monthly" | "seasonal_hourly" | undefined = rawScheme === "official_monthly" || rawScheme === "seasonal_hourly" ? rawScheme : undefined;
        return {
          workerId: String(worker._id),
          partnerCode: String((valid[index] as any).partnerCode || "").trim().toUpperCase(),
          laborType: (valid[index] as any).laborType as WorkerLaborType,
          ...(commissionScheme ? { commissionScheme } : {}),
          registrationDate: String((valid[index] as any).registrationDate || ""),
        };
      })
      .filter((item) => item.partnerCode);

    return {
      importedCount: inserted.length,
      skippedCount: errors.length,
      errors,
      ...(importedWorkers.length ? { importedWorkers } : {}),
    };
  }

  static delete(scope: WorkerScope, id: string) {
    return WorkerModel.findOneAndUpdate({ _id: id, ...buildWorkerQuery(scope) }, { $set: { deletedAt: new Date() } }, { returnDocument: 'after' }).lean();
  }

  static async bulkDelete(scope: WorkerScope, ids: string[]) {
    const validIds = Array.from(new Set(ids))
      .filter((id) => Types.ObjectId.isValid(id))
      .map((id) => new Types.ObjectId(id));
    if (!validIds.length) return { deletedCount: 0 };

    const result = await WorkerModel.updateMany(
      { _id: { $in: validIds }, ...buildWorkerQuery(scope) },
      { $set: { deletedAt: new Date() } },
    );
    return { deletedCount: result.modifiedCount ?? 0 };
  }
}
