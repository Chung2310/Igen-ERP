import mongoose, { Types } from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { afterAll, beforeAll, expect, it } from "vitest";
import { LaborPartnerModel } from "../models/labor-partner.model";
import { LaborPartnerSettlementModel as Settlement } from "../models/settlement.model";
import { LaborPartnerCommissionLineModel as Line } from "../models/commission-line.model";
import { CommissionPolicyModel } from "../models/commission-policy.model";
import { WorkerReferralModel } from "../models/worker-referral.model";
import { LaborPartnerService } from "../services/labor-partner.service";
import { LaborPartnerSettlementCalculationService as calculation } from "../services/settlement-calculation.service";
import { LaborPartnerSettlementOperationService as operations } from "../services/settlement-operation.service";

let mongo: MongoMemoryReplSet;
beforeAll(async () => {
  mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(mongo.getUri());
  await Settlement.init();
}, 120000);
afterAll(async () => {
  await mongoose.disconnect();
  await mongo.stop();
});

it("reuses the branch period, rejects a legacy duplicate and excludes pending amounts", async () => {
  const company = { companyCode: "TEST" };
  const branch = { ...company, branchId: String(new Types.ObjectId()) };
  const partner = await LaborPartnerModel.create({ ...branch, code: "P", name: "Partner", phone: "0900000000" });
  const partnerId = String(partner._id);
  const policyId = new Types.ObjectId();
  const referralId = new Types.ObjectId();
  await CommissionPolicyModel.collection.insertOne({
    ...branch, _id: policyId, status: "active", settlementCycle: { type: "calendar_month" },
    official: { enabled: true, maxMonths: 1, milestones: [{ month: 1, amount: 750000 }] },
  });
  await WorkerReferralModel.collection.insertOne({
    ...branch, _id: referralId, workerId: new Types.ObjectId(), partnerId: partner._id, policyId,
    status: "active", commissionScheme: "official_monthly", effectiveFrom: "2026-10-01", employmentStartDate: "2026-10-01",
  });
  const input = { partnerId, periodAnchor: "2026-11-12", manualEntries: [{ referralId: String(referralId), officialMonths: 1 }] };
  const { settlement } = await calculation.calculate(company, input);
  expect(settlement.branchId).toBe(branch.branchId);
  expect((await calculation.calculate(branch, input)).reused).toBe(true);
  const original = await (Line as any).findOne({ settlementId: settlement._id }).lean();
  const duplicate = await Settlement.create({ ...settlement.toObject(), _id: new Types.ObjectId(), branchId: undefined, settlementKey: "legacy" });
  await Line.create({ ...original, _id: new Types.ObjectId(), lineKey: "legacy-line", settlementId: duplicate._id });
  await operations.approve(branch, String(settlement._id), 1);
  await operations.createAdjustment(company, String(settlement._id), {
    amount: -25000, periodAnchor: "2026-12-01", reason: "test", idempotencyKey: "adjustment",
  });
  await expect(operations.approve(company, String(duplicate._id), 1)).rejects.toMatchObject({ code: "DUPLICATE_COMMISSION" });
  await expect(calculation.recalculate(company, String(duplicate._id))).rejects.toMatchObject({ code: "SETTLEMENT_NOT_EDITABLE" });
  expect((await Settlement.collection.findOne({ _id: duplicate._id }))?.status).toBe("calculated");
  expect((await LaborPartnerService.overview(company, partnerId))?.totals).toEqual({
    accruedAmount: 750000, paidAmount: 0, balanceAmount: 750000,
  });
});
