import { ConflictError, NotFoundError } from "../../../errors/app-error";
import { ValidationError } from "../../../errors/app-error";
import { Partner } from "../models/partner.model";
import { Student } from "../models/student.model";
import { CommissionLevel } from "../models/commission-level.model";
import { ICommissionLevel } from "../interfaces/commission-level.interface";
import { IPartner } from "../interfaces/partner.interface";
import { logger } from "../config/logger";
import { resolveOwnerFilter } from "../utils/auth.util";
import { resolveCustomFieldTenantForOwner } from "../utils/custom-field.util";
import {
  customFieldWriteService,
  CustomFieldWriteConflictError,
  expectedVersionOf,
  type CustomFieldWriteContext,
} from "./custom-field-write.service";
import { customFieldResourceService } from "./custom-field-resource.service";
import { partnerReadPeriod, referredStudentInPeriod } from './partner-read-period';
import { collectPartnerPayoutHistory, partnerPayoutDay, type PartnerPayoutReadFilters } from './partner-payout-read';

interface PartnerFilters {
  page?: number | string;
  limit?: number | string;
  search?: string;
  isActive?: boolean | string;
  ownerFilter?: string;
  createdFrom?: string;
  createdTo?: string;
  referralFrom?: string;
  referralTo?: string;
}

interface PartnerData {
  [key: string]: unknown;
  name: string;
  phone: string;
  email?: string;
  commissionType: "percentage" | "fixed";
  commissionValue: number;
  bankName?: string;
  bankAccountNo?: string;
  bankAccountName?: string;
  isActive?: boolean;
  notes?: string;
}

export interface BulkPartnerInput {
  name?: string;
  phone?: string;
  email?: string;
  bankName?: string;
  bankAccountNo?: string;
  bankAccountName?: string;
  isActive?: boolean | string;
  notes?: string;
  centerId?: string;
}

function normalizePhone(phone: string): string {
  return String(phone || "").replace(/\D/g, "");
}

export interface EnrichedPartner {
  _id: string;
  name: string;
  phone: string;
  email: string;
  commissionType: "percentage" | "fixed";
  commissionValue: number;
  bankName: string;
  bankAccountNo: string;
  bankAccountName: string;
  isActive: boolean;
  ownerId: string;
  notes: string;
  payoutHistory: Array<{
    id: string;
    amount: number;
    date: string;
    method: "Tiền mặt" | "Chuyển khoản";
    note?: string;
  }>;
  referredStudentsCount: number;
  totalCommission: number;
  totalPaid: number;
  unpaidBalance: number;
  createdAt?: Date;
  updatedAt?: Date;
  levelName?: string;
  totalReferredTuition?: number;
}

function buildOwnerQuery(ownerId: string | string[]): Record<string, unknown> {
  if (ownerId === "ALL") return {};
  return { ownerId: Array.isArray(ownerId) ? { $in: ownerId } : ownerId };
}

function buildBranchScopeQuery(branchId?: string): Record<string, unknown> {
  return branchId ? { branchId } : {};
}

function parseCurrency(val: string | undefined): number {
  return parseInt(String(val || "").replace(/\D/g, ""), 10) || 0;
}

const DEFAULT_LEVELS = [
  { name: "Cấp 1", minTuition: 0, commissionRate: 5 },
  { name: "Cấp 2", minTuition: 50000000, commissionRate: 8 },
  { name: "Cấp 3", minTuition: 100000000, commissionRate: 10 },
];

export function calculatePartnerCommission(referredStudents: { fee: string }[], centerLevels: { name: string; minTuition: number; commissionRate: number }[], manual: { amount: number }[] = []) {
  // Calculate total referred tuition
  const totalReferredTuition = referredStudents.reduce((sum, s) => sum + parseCurrency(s.fee), 0);

  const activeLevels = centerLevels.length > 0 ? centerLevels : DEFAULT_LEVELS;

  // Find the highest qualifying level (must meet minTuition threshold)
  let matchedLevel: { name: string; minTuition: number; commissionRate: number } | null = null;
  for (const lvl of activeLevels) {
    if (totalReferredTuition >= lvl.minTuition) {
      matchedLevel = lvl;
    }
  }

  // If no level is qualified (below first tier's threshold), commission = 1%
  const commissionRate = matchedLevel ? matchedLevel.commissionRate : 1;
  const levelName = matchedLevel ? matchedLevel.name : "Mặc định";

  // Calculate total commission earned using matched level's percentage rate
  let totalCommission = manual.reduce((sum, item) => sum + item.amount, 0);
  for (const student of referredStudents) {
    const fee = parseCurrency(student.fee);
    totalCommission += Math.round((fee * commissionRate) / 100);
  }
  return { commissionRate, levelName, totalCommission };
}

export interface ReferredStudentItem {
  _id: string;
  fullName: string;
  phone: string;
  status: string[];
  fee: string;
  registrationDate: string;
  commission: number;
}

type Referral = Omit<ReferredStudentItem, "_id" | "commission"> & { _id: mongoose.Types.ObjectId; partnerId?: string };
export function createPartnerService(
  Partner: typeof import("../models/partner.model").Partner,
  CommissionLevel: typeof import("../models/commission-level.model").CommissionLevel,
  referrals: {
    list(ids: string[]): Promise<Pick<Referral, "partnerId" | "fee" | "registrationDate">[]>;
    detail(id: string): Promise<Referral[]>;
    count(id: string): Promise<number>;
  },
  legal = false,
  changeLevels: <T>(branchId: string | undefined, operation: (session?: mongoose.ClientSession) => Promise<T>) => Promise<T> = (_, operation) => operation(),
) {
  async function enrichPartners(partners: IPartner[], branchId?: string, referralPeriod?: ReturnType<typeof partnerReadPeriod>): Promise<EnrichedPartner[]> {
    const partnerIds = partners.map(p => p._id.toString());
    const ownerIds = Array.from(new Set(partners.map(p => p.ownerId)));

    const students = await referrals.list(partnerIds);

    const studentMapByPartner = new Map<string, typeof students>();
    for (const s of students) {
      if (s.partnerId) {
        if (!studentMapByPartner.has(s.partnerId)) {
          studentMapByPartner.set(s.partnerId, []);
        }
        studentMapByPartner.get(s.partnerId)!.push(s);
      }
    }

    // Fetch commission levels for these centers
    const levels = await CommissionLevel.find({ ownerId: { $in: ownerIds }, ...buildBranchScopeQuery(branchId) }).sort({ minTuition: 1 });
    const levelsMapByOwner = new Map<string, ICommissionLevel[]>();
    for (const lvl of levels) {
      if (!levelsMapByOwner.has(lvl.ownerId)) {
        levelsMapByOwner.set(lvl.ownerId, []);
      }
      levelsMapByOwner.get(lvl.ownerId)!.push(lvl);
    }

    return partners.map(p => {
      const pId = p._id.toString();
      const referredStudents = studentMapByPartner.get(pId) || [];
      const selectedStudents = referralPeriod ? referredStudents.filter(s => referredStudentInPeriod(s.registrationDate, referralPeriod)) : referredStudents;

      const { commissionRate, levelName, totalCommission } = calculatePartnerCommission(referredStudents, levelsMapByOwner.get(p.ownerId) || [], legal ? p.manualCommissions : undefined);

      // Calculate paid amount from payoutHistory
      const totalPaid = (p.payoutHistory || []).reduce((sum, pay) => sum + pay.amount, 0);
      const unpaidBalance = totalCommission - totalPaid;

      const { manualCommissions, ...fields } = p.toObject();
      return {
        ...fields,
        _id: pId,
        commissionType: "percentage",
        commissionValue: commissionRate,
        levelName,
        // Referral period applies to these two metrics only. Commission tiers,
        // earned commission and payouts retain the existing lifetime semantics.
        totalReferredTuition: selectedStudents.reduce((sum, s) => sum + parseCurrency(s.fee), 0),
        referredStudentsCount: selectedStudents.length,
        totalCommission,
        totalPaid,
        unpaidBalance,
      } as EnrichedPartner;
    });
  }

  return class PartnerService {
    static customFieldWrites = customFieldWriteService;

    static async getPayoutHistory(ownerId:string|string[], filters:PartnerPayoutReadFilters, branchId?:string) {
      // Validate the window before opening the cursor. Neither owner nor branch
      // can be supplied through this report's query parameters.
      partnerReadPeriod(filters.from,filters.to);
      const query:Record<string,unknown>={...buildOwnerQuery(ownerId),...buildBranchScopeQuery(branchId)};
      if(filters.search!==undefined){
        if(typeof filters.search!=='string'||filters.search.length>150)throw new ValidationError('VALIDATION_FAILED','Tên đối tác cần tìm chưa hợp lệ.');
        if(filters.search.trim())query.name={$regex:filters.search.trim().replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),$options:'i'};
      }
      const cursor=Partner.find(query).select('name payoutHistory').lean().cursor();
      try{return await collectPartnerPayoutHistory(cursor,filters);}finally{await cursor.close();}
    }

    static async getPayoutReport(ownerId: string | string[], branchId: string | undefined, from: string, to: string) {
      const period = partnerReadPeriod(from, to);
      if (!period) throw new ValidationError("PARTNER_PERIOD_INVALID", "Cần khoảng ngày chi trả hợp lệ.");
      const partners = await Partner.find({ ...buildOwnerQuery(ownerId), ...buildBranchScopeQuery(branchId) })
        .select("name payoutHistory").lean();
      const payouts = partners.flatMap((partner: any) => (partner.payoutHistory || []).flatMap((payout: any) => {
        const date = partnerPayoutDay(String(payout.date || ""));
        if (date < period.from || date > period.to) return [];
        if (!Number.isSafeInteger(payout.amount) || payout.amount <= 0) {
          throw new ValidationError("PARTNER_PAYOUT_HISTORY_INVALID", "Lịch sử chi trả có số tiền không hợp lệ.");
        }
        return [{
          partnerName: String(partner.name || ""),
          date,
          method: payout.method === "Chuyển khoản" ? "Chuyển khoản" as const : "Tiền mặt" as const,
          amount: payout.amount as number,
        }];
      }));
      const methodTotals = (["Chuyển khoản", "Tiền mặt"] as const).map(method => {
        const matching = payouts.filter(payout => payout.method === method);
        return { method, payoutCount: matching.length, totalAmount: matching.reduce((sum, payout) => sum + payout.amount, 0) };
      });
      return {
        from: period.from,
        to: period.to,
        payoutCount: payouts.length,
        totalAmount: payouts.reduce((sum, payout) => sum + payout.amount, 0),
        methodTotals,
        payouts: payouts.sort((left, right) => left.date.localeCompare(right.date) || left.partnerName.localeCompare(right.partnerName, "vi")),
      };
    }

    static async createPartner(
      ownerId: string,
      data: PartnerData,
      context: CustomFieldWriteContext,
      duplicateOwnerScope: string | string[] = ownerId,
    ): Promise<EnrichedPartner> {
      const branchId = typeof data.branchId === "string" ? data.branchId : undefined;
      logger.info(`[Partner] Creating partner name=${data.name}, phone=${data.phone} for ownerId=${ownerId}`);

      const writeData = await this.customFieldWrites.prepareCreate(context, data);
      const existing = await Partner.findOne({ ...buildOwnerQuery(duplicateOwnerScope), phone: writeData.phone, ...buildBranchScopeQuery(branchId) });
      if (existing) {
        throw new ConflictError("PARTNER_PHONE_ALREADY_EXISTS", "Số điện thoại đã tồn tại cho đối tác của trung tâm.", { field: "phone" });
      }

      const partner = new Partner({ ...writeData, ownerId, branchId });
      const saved = await partner.save();
      await customFieldResourceService.finalizeEntity(context, saved);
      logger.info(`[Partner] Partner created: id=${saved._id}`);

      const enriched = await enrichPartners([saved], branchId);
      return enriched[0];
    }

    static async bulkCreatePartners(
      creatorId: string,
      ownerId: string | string[],
      partnersData: BulkPartnerInput[],
      targetOwnerId?: string,
      branchId?: string,
    ) {
      let importedCount = 0;
      let skippedCount = 0;
      const errors: { row: number; name: string; phone: string; reason: string }[] = [];
      const validPartners: Partial<IPartner>[] = [];
      const seenPhonesInBatch = new Set<string>();

      const query = { ...buildOwnerQuery(ownerId), ...buildBranchScopeQuery(branchId) };
      const existingPartners = await Partner.find(query).select("phone");
      const existingPhones = new Set(existingPartners.map((p) => normalizePhone(p.phone)));

      for (let i = 0; i < partnersData.length; i++) {
        const rowNum = i + 1;
        const data = partnersData[i];
        const name = String(data.name || "").trim();
        const phone = normalizePhone(String(data.phone || ""));

        if (!name) {
          errors.push({ row: rowNum, name, phone, reason: "Tên đối tác không được để trống." });
          skippedCount++;
          continue;
        }
        if (!phone) {
          errors.push({ row: rowNum, name, phone, reason: "Số điện thoại không được để trống." });
          skippedCount++;
          continue;
        }

        if (seenPhonesInBatch.has(phone)) {
          errors.push({ row: rowNum, name, phone, reason: "Số điện thoại bị trùng lặp trong file import." });
          skippedCount++;
          continue;
        }
        seenPhonesInBatch.add(phone);

        if (existingPhones.has(phone)) {
          errors.push({ row: rowNum, name, phone, reason: "Số điện thoại đối tác đã tồn tại trong trung tâm." });
          skippedCount++;
          continue;
        }

        let isActive = true;
        if (typeof data.isActive === "boolean") {
          isActive = data.isActive;
        } else if (typeof data.isActive === "string") {
          const normStatus = data.isActive.trim().toLowerCase();
          if (
            normStatus === "ngung hoat dong" ||
            normStatus === "tam dung" ||
            normStatus === "inactive" ||
            normStatus === "false"
          ) {
            isActive = false;
          }
        }

        const partnerOwnerId = targetOwnerId || creatorId;

        validPartners.push({
          name,
          phone,
          email: String(data.email || "").trim().toLowerCase() || "",
          bankName: String(data.bankName || "").trim(),
          bankAccountNo: String(data.bankAccountNo || "").replace(/\D/g, ""),
          bankAccountName: String(data.bankAccountName || "").trim(),
          isActive,
          notes: String(data.notes || "").trim(),
          ownerId: partnerOwnerId,
          branchId,
          commissionType: "fixed",
          commissionValue: 0,
          payoutHistory: [],
        });

        existingPhones.add(phone);
      }

      if (validPartners.length > 0) {
        const results = await Partner.insertMany(validPartners);
        importedCount = results.length;
        logger.info(`[Partner] Bulk import complete: imported=${importedCount}, skipped=${skippedCount}`);
      }

      return {
        importedCount,
        skippedCount,
        errors,
      };
    }

    static async getPartners(ownerId: string | string[], filters: PartnerFilters, branchId?: string) {
      const createdPeriod = partnerReadPeriod(filters.createdFrom, filters.createdTo);
      const referralPeriod = partnerReadPeriod(filters.referralFrom, filters.referralTo);
      const page = filters.page ? parseInt(String(filters.page)) : 1;
      const limit = filters.limit ? parseInt(String(filters.limit)) : 1000;
      const skip = (page - 1) * limit;

      const resolvedOwnerId = await resolveOwnerFilter(ownerId, filters.ownerFilter);

      const query: Record<string, unknown> = { ...buildOwnerQuery(resolvedOwnerId), ...buildBranchScopeQuery(branchId) };
      if (createdPeriod) query.createdAt = {$gte:createdPeriod.start,$lte:createdPeriod.end};
      if (filters.isActive !== undefined && filters.isActive !== "") {
        query.isActive = String(filters.isActive) === "true";
      }
      if (filters.search) {
        query.$or = [
          { name: { $regex: filters.search, $options: "i" } },
          { phone: { $regex: filters.search, $options: "i" } },
        ];
      }

      const total = await Partner.countDocuments(query);
      const partners = await Partner.find(query)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit);

      const enriched = await enrichPartners(partners, branchId, referralPeriod);

      return { partners: enriched, total, page, limit, totalPages: Math.ceil(total / limit) };
    }


    static async getPartnerById(
      ownerId: string | string[],
      id: string,
      branchId?: string,
    ): Promise<(EnrichedPartner & { referredStudents: ReferredStudentItem[] }) | null> {
      const partner = await Partner.findOne({ _id: id, ...buildOwnerQuery(ownerId), ...buildBranchScopeQuery(branchId) });
      if (!partner) return null;

      const enriched = (await enrichPartners([partner], branchId))[0];

      // Fetch detailed list of referred students
      const students = await referrals.detail(id);
      const studentsList = students.map(student => {
        const commission = Math.round((parseCurrency(student.fee) * enriched.commissionValue) / 100);

        return {
          _id: student._id.toString(),
          fullName: student.fullName,
          phone: student.phone,
          status: student.status,
          fee: student.fee,
          registrationDate: student.registrationDate,
          commission,
        };
      });

      return {
        ...enriched,
        ...(legal ? { manualCommissions: (partner.manualCommissions || []).map(({ amount, date, note }) => ({ amount, date, note })) } : {}),
        referredStudents: studentsList,
      };
    }

    static async updatePartner(
      ownerId: string | string[],
      id: string,
      data: Partial<PartnerData>,
      context: CustomFieldWriteContext,
      branchId?: string,
    ): Promise<EnrichedPartner | null> {
      logger.info(`[Partner] Updating partner: id=${id}`);

      const partner = await Partner.findOne({ _id: id, ...buildOwnerQuery(ownerId), ...buildBranchScopeQuery(branchId) });
      if (!partner) {
        throw new NotFoundError("PARTNER_NOT_FOUND", "Không tìm thấy đối tác.");
      }

      const expectedVersion = expectedVersionOf(data);
      const targetContext = context.actorRole === "superadmin" ? { ...context, tenantId: await resolveCustomFieldTenantForOwner(partner.ownerId) } : context;
      const writeData = await this.customFieldWrites.prepareUpdate(targetContext, partner, data);

      if (writeData.phone && writeData.phone !== partner.phone) {
        const duplicateOwnerScope = context.actorRole === "superadmin" ? partner.ownerId : ownerId;
        const dup = await Partner.findOne({ ...buildOwnerQuery(duplicateOwnerScope), phone: writeData.phone, ...buildBranchScopeQuery(branchId) });
        if (dup) {
          throw new ConflictError("PARTNER_PHONE_ALREADY_EXISTS", "Số điện thoại đã tồn tại cho một đối tác khác.", { field: "phone" });
        }
      }

      const saved = await Partner.findOneAndUpdate(
        { _id: id, ...buildOwnerQuery(ownerId), ...buildBranchScopeQuery(branchId), ...(expectedVersion === undefined ? {} : { __v: expectedVersion }) },
        { $set: writeData, $inc: { __v: 1 } },
        { returnDocument: 'after', runValidators: true },
      );
      if (!saved) throw new CustomFieldWriteConflictError();
      await customFieldResourceService.finalizeEntity(targetContext, saved);

      const enriched = await enrichPartners([saved], branchId);
      return enriched[0];
    }

    static async deletePartner(ownerId: string | string[], id: string, branchId?: string): Promise<IPartner | null> {
      logger.info(`[Partner] Deleting partner: id=${id}`);

      // Check if partner has referred students
      const studentCount = await referrals.count(id);
      if (studentCount > 0) {
        throw new ConflictError("PARTNER_HAS_REFERRED_STUDENTS", `Không thể xóa đối tác vì đã giới thiệu ${studentCount} ${legal ? "khách hàng" : "học viên"}. Vui lòng vô hiệu hóa thay vì xóa.`, { studentCount });
      }

      const filter = { _id: id, ...buildOwnerQuery(ownerId), ...buildBranchScopeQuery(branchId) };
      const deleted = await Partner.findOneAndDelete({ ...filter, ...(legal ? { "manualCommissions.0": { $exists: false } } : {}) });
      if (legal && !deleted && await Partner.exists(filter)) {
        throw new ConflictError("PARTNER_HAS_COMMISSIONS", "Đối tác đã có hoa hồng. Vui lòng vô hiệu hóa thay vì xóa.");
      }
      return deleted;
    }

    static async addPayout(
      ownerId: string | string[],
      id: string,
      payoutData: { amount: number; date: string; method: "Tiền mặt" | "Chuyển khoản"; note?: string },
      branchId?: string,
    ): Promise<EnrichedPartner> {
      logger.info(`[Partner] Adding payout for partner: id=${id}, amount=${payoutData.amount}`);

      const amount = Number(payoutData.amount);
      if (!Number.isSafeInteger(amount) || amount <= 0) {
        throw new ValidationError("PARTNER_PAYOUT_AMOUNT_INVALID", "Số tiền chi trả phải là số nguyên VND lớn hơn 0.", { field: "amount" });
      }

      const partner = await Partner.findOne({ _id: id, ...buildOwnerQuery(ownerId), ...buildBranchScopeQuery(branchId) });
      if (!partner) {
        throw new NotFoundError("PARTNER_NOT_FOUND", "Không tìm thấy đối tác.");
      }

      const current = (await enrichPartners([partner], branchId))[0];
      if (amount > current.unpaidBalance) {
        throw new ConflictError("PARTNER_PAYOUT_EXCEEDS_UNPAID", "Số tiền chi trả vượt quá hoa hồng còn nợ.", {
          unpaidBalance: current.unpaidBalance,
        });
      }

      const newPayout = {
        id: new mongoose.Types.ObjectId().toString(),
        ...payoutData,
        amount,
      };

      const versionFilter = Number.isInteger((partner as any).__v)
        ? { __v: (partner as any).__v }
        : { __v: { $exists: false } };
      const saved = await Partner.findOneAndUpdate(
        { _id: id, ...buildOwnerQuery(ownerId), ...buildBranchScopeQuery(branchId), ...versionFilter },
        { $push: { payoutHistory: newPayout }, $inc: { __v: 1 } },
        { returnDocument: "after", runValidators: true },
      );
      if (!saved) {
        throw new ConflictError("PARTNER_PAYOUT_CONFLICT", "Hồ sơ đối tác vừa được cập nhật. Hãy tải lại số dư trước khi chi trả.");
      }
      const enriched = await enrichPartners([saved], branchId);
      return enriched[0];
    }

    static async getCommissionLevels(ownerId: string | string[], branchId?: string): Promise<ICommissionLevel[]> {
      logger.info(`[PartnerService] Fetching commission levels for ownerId: ${ownerId}`);
      return await CommissionLevel.find({ ...buildOwnerQuery(ownerId), ...buildBranchScopeQuery(branchId) }).sort({ minTuition: 1 });
    }

    static async createCommissionLevel(
      ownerId: string,
      data: { name: string; minTuition: number; commissionRate: number; branchId?: string }
    ): Promise<ICommissionLevel> {
      logger.info(`[PartnerService] Creating commission level for ownerId: ${ownerId}, name: ${data.name}`);

      // Check unique name per ownerId
      const existing = await CommissionLevel.findOne({ name: data.name, ownerId });
      if (existing) {
        throw new ConflictError("COMMISSION_LEVEL_ALREADY_EXISTS", "Cấp bậc hoa hồng đã tồn tại.", { field: "name" });
      }

      const level = new CommissionLevel({
        ...data,
        ownerId,
      });
      return changeLevels(data.branchId, session => level.save({ session }));
    }

    static async updateCommissionLevel(
      ownerId: string | string[],
      id: string,
      data: { name: string; minTuition: number; commissionRate: number; branchId?: string },
    ): Promise<ICommissionLevel | null> {
      logger.info(`[PartnerService] Updating commission level id: ${id}`);
      const existing = await CommissionLevel.findOne({ name: data.name, _id: { $ne: id }, ...buildOwnerQuery(ownerId), ...buildBranchScopeQuery(data.branchId) });
      if (existing) throw new ConflictError("COMMISSION_LEVEL_ALREADY_EXISTS", "Cấp bậc hoa hồng đã tồn tại.", { field: "name" });
      return changeLevels(data.branchId, async session => CommissionLevel.findOneAndUpdate(
        { _id: id, ...buildOwnerQuery(ownerId), ...buildBranchScopeQuery(data.branchId) },
        { $set: { name: data.name.trim(), minTuition: data.minTuition, commissionRate: data.commissionRate } },
        { returnDocument: 'after', runValidators: true, session },
      ));
    }

    static async deleteCommissionLevel(ownerId: string | string[], id: string, branchId?: string): Promise<ICommissionLevel | null> {
      logger.info(`[PartnerService] Deleting commission level id: ${id}`);
      return changeLevels(branchId, async session => CommissionLevel.findOneAndDelete({ _id: id, ...buildOwnerQuery(ownerId), ...buildBranchScopeQuery(branchId) }, { session }));
    }
  }
}


export const PartnerService = createPartnerService(Partner, CommissionLevel, {
  list: async ids => Student.find({ partnerId: { $in: ids } }).select("_id partnerId fee status registrationDate"),
  detail: async partnerId => Student.find({ partnerId }).sort({ createdAt: -1 }),
  count: async partnerId => Student.countDocuments({ partnerId }),
});

import mongoose from "mongoose";
