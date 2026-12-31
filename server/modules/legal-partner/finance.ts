import type { ManualCommission } from "../student-management/interfaces/partner.interface";
import type { ClientSession } from "mongoose";
import { BranchModel } from "../../model/branch.model";
import type { FinanceBranchScope } from "../finance/contracts";
import { FinanceDebtModel } from "../finance/models/financial-reporting.model";
import { assertCashPeriodOpen, financeTransaction } from "../finance/services/finance-posting.service";
import { financeToday, invalid, validDay } from "../finance/services/financial-calculations";
import { calculatePartnerCommission } from "../student-management/services/partner.service";
import { LegalCommissionLevel, LegalPartner, LegalReferral } from "./model";

export async function legalScope(branchId?: string, companyCode?: string): Promise<FinanceBranchScope> {
  if (!branchId) throw invalid("Chọn chi nhánh để ghi nhận hoa hồng.");
  const branch = await BranchModel.findOne({ _id: branchId, isActive: true, ...(companyCode ? { companyCode } : {}) }).lean();
  if (!branch) throw invalid("Chi nhánh không hợp lệ.", 403);
  return { branchId, companyCode: branch.companyCode };
}

// One payable per partner. Recompute each referral at the same lifetime tier used by the directory.
export async function syncLegalDebts(scope: FinanceBranchScope, session: ClientSession, partnerId?: string) {
  const branch = { branchId: scope.branchId };
  const partners = await LegalPartner.find({ ...branch, ...(partnerId ? { _id: partnerId } : {}) }).session(session).lean();
  const ids = partners.map(p => String(p._id));
  const referrals = await LegalReferral.find({ partnerId: { $in: ids } }).select("partnerId registrationDate fee").session(session).lean();
  const levels = await LegalCommissionLevel.find(branch).sort({ minTuition: 1 }).session(session).lean();
  const previous = await FinanceDebtModel.find({ ...scope, legalPartnerId: { $in: ids } }).session(session).lean();
  const groups = new Map<string, typeof referrals>();
  for (const item of referrals) {
    const group = groups.get(item.partnerId) || [];
    group.push(item);
    groups.set(item.partnerId, group);
  }
  let changed = 0;
  for (const p of partners) {
    const id = String(p._id);
    const items = groups.get(id) || [];
    const manual = p.manualCommissions || [];
    if (!items.length && !manual.length) continue;
    const old = previous.find(d => d.legalPartnerId === id);
    const { commissionRate, totalCommission: amount } = calculatePartnerCommission(items, levels.filter(l => l.ownerId === p.ownerId), manual);
    const paid = (p.payoutHistory || []).reduce((sum, v) => sum + v.amount, 0);
    const balance = amount - paid;
    if (!Number.isSafeInteger(amount) || balance < 0) throw invalid("Hoa hồng mới thấp hơn số đã trả hoặc vượt giới hạn.", 409);
    const byDate = new Map<string, number>();
    for (const item of items) {
      const day = validDay(item.registrationDate);
      if (day > financeToday()) throw invalid("Ngày giới thiệu không được trong tương lai.");
      const fee = Number(item.fee);
      if (!Number.isSafeInteger(fee) || fee < 0) throw invalid("Giá trị dịch vụ không hợp lệ.");
      byDate.set(day, (byDate.get(day) || 0) + Math.round(fee * commissionRate / 100));
    }
    for (const item of manual) {
      byDate.set(item.date, (byDate.get(item.date) || 0) + item.amount);
    }
    const legalAccruals = [...byDate].sort(([a], [b]) => a.localeCompare(b)).map(([date, amount]) => ({ date, amount }));
    const prior = new Map((old?.legalAccruals || []).map(r => [r.date, r.amount] as const));
    const firstChange = legalAccruals.find(r => r.amount !== (prior.get(r.date) || 0));
    if (firstChange) await assertCashPeriodOpen(scope, firstChange.date, session);
    if (old && old.partyName === p.name && old.amount === amount && old.balance === balance && !firstChange) continue;
    const filter = { ...scope, legalPartnerId: id };
    await FinanceDebtModel.updateOne(filter, {
      $set: { partyName: p.name, amount, balance, occurredOn: legalAccruals[0].date, legalAccruals },
      $setOnInsert: { ...filter, partyKind: "collaborator", partyId: id, direction: "payable",
        reference: "HHPL-" + id.toUpperCase(), createdBy: "legal-partner" },
      $inc: { version: 1 },
    }, { upsert: true, session });
    changed++;
  }
  return changed;
}

export async function changeLegalLevels<T>(branchId: string | undefined, operation: (session?: ClientSession) => Promise<T>) {
  const scope = await legalScope(branchId);
  return financeTransaction(scope, async session => {
    const result = await operation(session);
    if (result) await syncLegalDebts(scope, session);
    return result;
  });
}

export async function recordManualCommission(scope: FinanceBranchScope, partnerId: string, entry: ManualCommission) {
  if (!Number.isSafeInteger(entry.amount) || entry.amount < 1) throw invalid("Số tiền hoa hồng không hợp lệ.");
  if (validDay(entry.date) > financeToday()) throw invalid("Ngày ghi nhận không được trong tương lai.");
  return financeTransaction(scope, async session => {
    const filter = { _id: partnerId, branchId: scope.branchId, isActive: true };
    const partner = await LegalPartner.findOne(filter).session(session);
    if (!partner) throw invalid("Đối tác không còn hoạt động trong chi nhánh.", 409);
    const prior = partner.manualCommissions?.find(item => item.key === entry.key);
    if (prior) {
      if (prior.amount !== entry.amount || prior.date !== entry.date || prior.note !== entry.note || prior.createdBy !== entry.createdBy) {
        throw invalid("Yêu cầu đã được dùng cho khoản hoa hồng khác.", 409);
      }
      return;
    }
    await LegalPartner.updateOne(filter, { $push: { manualCommissions: entry }, $inc: { __v: 1 } }, { session, runValidators: true });
    await syncLegalDebts(scope, session, partnerId);
  });
}

export async function recordLegalReferral(scope: FinanceBranchScope, partnerId: string,
  data: { fullName: string; phone?: string; fee: number; registrationDate: string }) {
  return financeTransaction(scope, async session => {
    const partner = await LegalPartner.findOneAndUpdate({ _id: partnerId, branchId: scope.branchId, isActive: true },
      { $inc: { __v: 1 } }, { session });
    if (!partner) throw invalid("Đối tác không còn hoạt động trong chi nhánh.", 409);
    await LegalReferral.create([{ ...data, fee: String(data.fee), partnerId }], { session });
    await syncLegalDebts(scope, session, partnerId);
  });
}

export async function ensureLegalDebt(scope: FinanceBranchScope, partnerId: string) {
  return financeTransaction(scope, async session => {
    await syncLegalDebts(scope, session, partnerId);
    const debt = await FinanceDebtModel.findOne({ ...scope, legalPartnerId: partnerId }).session(session);
    if (!debt) throw invalid("Đối tác chưa phát sinh hoa hồng.");
    return String(debt._id);
  });
}
