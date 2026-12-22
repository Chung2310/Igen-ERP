import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { CompanyModel } from "../../../model/company.model";
import { UserModel } from "../../../model/user.model";
import { SocialIntegrationModel } from "./model/social-integration.model";
import { socialQuota, withPersonalSocialQuota, withSocialQuota } from "./social-quota";

let mongo: MongoMemoryServer;
beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
}, 60000);
afterAll(async () => { await mongoose.disconnect(); await mongo?.stop(); });
beforeEach(async () => {
  await Promise.all([CompanyModel.deleteMany({}), UserModel.deleteMany({}), SocialIntegrationModel.deleteMany({})]);
  await CompanyModel.collection.insertOne({ code: "A", serviceSubscription: {
    status: "active", expiresAt: new Date(Date.now() + 3600000), contract: { pricing: { plan: "advanced" } },
  } });
});
const page = (username: string) => ({ platform: "Facebook" as const, username });
const connect = (username: string) => withSocialQuota("A", [page(username)], async () =>
  SocialIntegrationModel.create({ companyCode: "A", ...page(username), displayName: username, createdBy: "u" }));
const changePlan = (plan: string) => CompanyModel.collection.updateOne({ code: "A" }, { $set: { "serviceSubscription.contract.pricing.plan": plan } });

it("counts a shared identity once and enforces one combined tenant limit", async () => {
  await connect("one");
  const { insertedId } = await UserModel.collection.insertOne({ companyCode: "A", email: "a@test.invalid", facebookIntegration: { isConnected: true, pageId: "one" },
    tiktokIntegration: { isConnected: true, username: "one" }, zaloIntegration: { isConnected: true, oaId: "two" } });
  await UserModel.collection.insertOne({ companyCode: "B", email: "b@test.invalid", zaloIntegration: { isConnected: true, oaId: "outside" } });
  expect(await socialQuota("A")).toEqual({ used: 3, limit: 3 });
  const save = vi.fn();
  await expect(withPersonalSocialQuota(String(insertedId), { zaloIntegration: { isConnected: true, oaId: "three" } }, save)).rejects.toMatchObject({ status: 403 });
  expect(save).not.toHaveBeenCalled();
  await withSocialQuota("A", [page("one")], save);
  expect(save).toHaveBeenCalledOnce();
});

it("keeps existing accounts but denies additions after downgrade until below the limit", async () => {
  await changePlan("complete");
  for (let i = 0; i < 10; i++) await connect(String(i));
  await expect(connect("11")).rejects.toMatchObject({ status: 403 });
  await changePlan("advanced");
  expect(await socialQuota("A")).toEqual({ used: 10, limit: 3 });
  await expect(connect("11")).rejects.toMatchObject({ status: 403 });
  await SocialIntegrationModel.updateMany({ username: { $nin: ["0", "1"] } }, { $set: { isConnected: false } });
  await connect("11");
  await changePlan("basic");
  expect(await socialQuota("A")).toEqual({ used: 3, limit: 0 });
  await withSocialQuota("A", [page("0")], async () => true);
  await expect(connect("12")).rejects.toMatchObject({ status: 403 });
});

it("serializes parallel attempts and releases the lock on failure", async () => {
  await connect("1");
  await connect("2");
  await expect(withSocialQuota("A", [page("3")], async () => { throw Error("provider"); })).rejects.toThrow("provider");
  const results = await Promise.allSettled([connect("3"), connect("4")]);
  expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1);
  expect((await socialQuota("A")).used).toBe(3);
});
