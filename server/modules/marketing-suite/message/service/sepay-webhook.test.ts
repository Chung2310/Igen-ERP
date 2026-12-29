import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { afterAll, beforeAll, expect, it } from "vitest";
import { CompanyModel } from "../../../../model/company.model";
import { companySepayService } from "./company-sepay.service";

let db: MongoMemoryServer;
const origin = "https://erp.example.test/";
const company = (code: string) => ({ code, name: code, ownerEmail: "owner@example.test" });

beforeAll(async () => {
  db = await MongoMemoryServer.create();
  await mongoose.connect(db.getUri());
  await CompanyModel.init();
}, 60000);

afterAll(async () => {
  await mongoose.disconnect();
  await db?.stop();
});

it("persists a distinct webhook for each new company before SePay setup", async () => {
  const a = await CompanyModel.create(company("FIRST"));
  const b = await CompanyModel.create(company("SECOND"));
  const id = a.sepayConfig?.webhookId;
  expect(id).toBeTruthy();
  expect(b.sepayConfig?.webhookId).toBeTruthy();
  expect(id).not.toBe(b.sepayConfig?.webhookId);
  expect(await companySepayService.getConfig("first", origin)).toMatchObject({
    webhookUrl: origin + "api/v1/webhooks/sepay/" + id, enabled: false, hasWebhookSecret: false,
  });
});

it("backfills a single stable URL across concurrent reads and later saves", async () => {
  await CompanyModel.collection.insertOne({ ...company("OLD"), sepayConfig: { depositPercent: 50 } });
  const configs = await Promise.all(Array.from({ length: 6 }, () => companySepayService.getConfig("OLD", origin)));
  expect(configs[0].webhookId).toBeTruthy();
  expect(new Set(configs.map(item => item.webhookId)).size).toBe(1);
  const saved = await companySepayService.updateConfig("OLD", { enabled: false }, origin);
  expect(saved.webhookUrl).toBe(configs[0].webhookUrl);
  expect(saved.depositPercent).toBe(50);
});
