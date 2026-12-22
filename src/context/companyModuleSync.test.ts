import assert from "node:assert/strict";
import test from "node:test";
import { normalizeCompanyModulesEvent } from "./companyModuleSync";

test("normalizes company code and keeps unique valid module keys in canonical order", () => {
  assert.deepEqual(
    normalizeCompanyModulesEvent({ companyCode: " acme ", enabledModules: ["chat", "hr", "chat", "unknown"] }),
    { companyCode: "ACME", enabledModules: ["hr", "chat"] },
  );
});

test("accepts the empty module list sent when Superadmin cancels a subscription", () => {
  assert.deepEqual(normalizeCompanyModulesEvent({ companyCode: "ACME", enabledModules: [] }),
    { companyCode: "ACME", enabledModules: [] });
});

test("rejects malformed and unknown-only module update events", () => {
  assert.equal(normalizeCompanyModulesEvent(null), null);
  assert.equal(normalizeCompanyModulesEvent({ companyCode: "", enabledModules: ["hr"] }), null);
  assert.equal(normalizeCompanyModulesEvent({ companyCode: "ACME", enabledModules: "hr" }), null);
  assert.equal(normalizeCompanyModulesEvent({ companyCode: "ACME", enabledModules: ["unknown"] }), null);
});
