import assert from "node:assert/strict";
import test from "node:test";
import { Partner } from "../student-management/models/partner.model";
import { CommissionLevel } from "../student-management/models/commission-level.model";
import { LegalPartner, LegalCommissionLevel, LegalReferral, legalPartnerService, referralSchema } from "./router";
import { resolveModuleAccess } from "../../middleware/require-module";
import { expandEffectivePermissions } from "../../config/permission-catalog";

test("legal partners require a separate module and permission", () => {
  const user = { companyCode: "A", role: "user" };
  assert.equal(resolveModuleAccess(user, "legal-partner", ["partner", "legal-reference"], true), false);
  assert.equal(resolveModuleAccess(user, "legal-partner", ["legal-partner"], true), true);
  assert.equal(expandEffectivePermissions(["relationship:manage"]).has("legal-partner:read"), false);
  assert.ok(expandEffectivePermissions(["legal-partner:manage"]).has("legal-partner:read"));
  assert.notEqual(LegalPartner.collection.name, Partner.collection.name);
  assert.notEqual(LegalCommissionLevel.collection.name, CommissionLevel.collection.name);
});

test("legal referrals reject invalid amounts, dates and injected partner IDs", () => {
  const input = { fullName: "Mai", fee: 1000000, registrationDate: "2026-12-30" };
  assert.equal(referralSchema.validate(input).error, undefined);
  for (const patch of [{ fee: -1 }, { fee: 0.5 }, { registrationDate: "2026-02-30" }, { partnerId: "other" }]) {
    assert.ok(referralSchema.validate({ ...input, ...patch }).error);
  }
});

test("legal service uses scoped partners, service fees, legal rates and payouts", async t => {
  const partner = new LegalPartner({ ownerId: "owner", branchId: "branch", name: "A", phone: "0912345678",
    payoutHistory: [{ id: "1", method: "Tiền mặt", amount: 20000, date: "2026-12-30" }] });
  const id = String(partner._id);
  const referral = new LegalReferral({ partnerId: id, fullName: "Mai", fee: "1000000", registrationDate: "2026-12-30" });
  t.mock.method(LegalPartner, "findOne", (query: unknown) => {
    assert.deepEqual(query, { _id: id, ownerId: "owner", branchId: "branch" });
    return partner;
  });
  t.mock.method(LegalReferral, "find", () => ({ select: () => [referral], sort: () => [referral] }));
  t.mock.method(LegalCommissionLevel, "find", () => ({ sort: () => [{ ownerId: "owner", minTuition: 0, commissionRate: 7, name: "A" }] }));
  const detail = await legalPartnerService.getPartnerById("owner", id, "branch");
  assert.equal(detail?.referredStudentsCount, 1);
  assert.equal(detail?.referredStudents[0].commission, 70000);
  assert.equal(detail?.unpaidBalance, 50000);
  t.mock.method(LegalReferral, "countDocuments", () => 1);
  await assert.rejects(legalPartnerService.deletePartner("owner", id, "branch"), /khách hàng/);
});
