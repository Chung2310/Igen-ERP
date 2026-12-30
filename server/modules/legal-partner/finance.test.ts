import { afterAll, beforeAll, expect, it } from "vitest";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import mongoose from "mongoose";
import { LegalPartner } from "./model";
import { recordLegalReferral, syncLegalDebts } from "./finance";
import { financeTransaction } from "../finance/services/finance-posting.service";
import { financeTreasuryService as treasury } from "../finance/services/finance-treasury.service";
import { financialReportingService as reports } from "../finance/services/financial-reporting.service";
import { financeReport } from "../finance/services/management.service";
import { FinanceDebtModel } from "../finance/models/financial-reporting.model";
import { FinanceCashAccountModel } from "../finance/models/finance-treasury.model";

let db: MongoMemoryReplSet;
beforeAll(async () => {
  db = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: "wiredTiger" } });
  await mongoose.connect(db.getUri());
  await Promise.all(Object.values(mongoose.models).map(m => m.init()));
}, 120000);
afterAll(async () => { await mongoose.disconnect(); await db?.stop(); });

it("accrues once and settles only on treasury approval, including retry and rollback", async () => {
  const scope = { companyCode: "LAW", branchId: new mongoose.Types.ObjectId().toString() };
  const partner = await LegalPartner.create({ branchId: scope.branchId, ownerId: "owner", name: "An", phone: "0000000020" });
  const id = String(partner._id);
  const day = "2026-01-02";
  await recordLegalReferral(scope, id, { fullName: "Mai", fee: 1000000, registrationDate: day });
  await recordLegalReferral(scope, id, { fullName: "Bình", fee: 49000000, registrationDate: "2026-02-01" });
  expect(await financeTransaction(scope, s => syncLegalDebts(scope, s))).toBe(0);
  expect(await FinanceDebtModel.countDocuments(scope)).toBe(1);
  const debt = await FinanceDebtModel.findOne(scope).orFail();
  expect(debt.balance).toBe(4000000);
  expect((await reports.profit(scope, { period: "2026-01" })).commissions[0].amount).toBe(80000);
  expect((await reports.debts({ ...scope, branchId: "other" })).items).toHaveLength(0);
  await expect(reports.payDebt(scope, debt.id, { amount: 1, version: debt.version, key: "manual" }, "a")).rejects.toThrow();
  const account = await treasury.createAccount(scope, { name: "Tiền mặt", kind: "cash", openingOn: day, openingBalance: 500000 }, "a");
  const voucher = (key: string, amount: number) => treasury.createVoucher(scope, { accountId: account.id,
    key, kind: "payment", debtId: debt.id, amount, description: "Hoa hồng", occurredOn: "2026-02-02" }, "a");
  const decide = (id: string, action = "approve") => treasury.decide(scope, id, { action, version: 0, reason: "Thử nghiệm" }, "b");
  const bad = await voucher("high", 600000);
  await expect(decide(bad.id)).rejects.toThrow(/không đủ/);
  await decide(bad.id, "reject");
  const v = await voucher("partial", 200000);
  expect((await voucher("partial", 200000)).id).toBe(v.id);
  await expect(voucher("duplicate", 200000)).rejects.toThrow(/chờ duyệt/);
  expect((await FinanceCashAccountModel.findById(account.id)).balance).toBe(500000);
  await decide(v.id);
  await decide(v.id);
  expect((await FinanceCashAccountModel.findById(account.id)).balance).toBe(300000);
  expect((await LegalPartner.findById(id)).payoutHistory).toHaveLength(1);
  expect(await financeTransaction(scope, s => syncLegalDebts(scope, s))).toBe(0);
  const report = await financeReport(scope, { from: day, to: "2026-02-10" });
  expect(report.summary).toMatchObject({ expense: 4000000, cashOut: 200000, payable: 3800000 });
  expect(report.debts.payables[0].paidAmount).toBe(200000);
}, 60000);
