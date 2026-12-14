import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import test from "node:test";
import bcrypt from "bcryptjs";
import express from "express";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { setRateLimitRedisClientForTesting } from "../../infrastructure/rate-limit-redis";
import { CompanyModel } from "../../model/company.model";
import { UserModel } from "../../model/user.model";

test("iGenCut accepts multiple sessions without spending the failed login budget", async t => {
  const counts = new Map<string, number>();
  setRateLimitRedisClientForTesting({
    async eval(_script: string, _n: number, key: string, window: string) {
      const count = (counts.get(key) ?? 0) + 1;
      counts.set(key, count);
      return [count, Number(window)];
    },
    async decr(key: string) {
      counts.set(key, (counts.get(key) ?? 0) - 1);
    },
  });
  t.after(() => setRateLimitRedisClientForTesting(null));
  const env = {
    IGENCUT_WORKER_SECRET: "test".repeat(10), IGEN_ERP_ORIGIN: "https://erp.example.test",
    DDOS_AUTH_IP_LIMIT: "300", DDOS_LOGIN_ACCOUNT_LIMIT: "10",
  };
  for (const [key, value] of Object.entries(env)) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }
  const { authRateLimiter, igenCutLoginAccountRateLimiter } = await import("../../middleware/rate-limit");
  const { igenCutCloudApi } = await import("./cloud-api");
  const mongo = await MongoMemoryServer.create();
  t.after(async () => { await mongoose.disconnect(); await mongo.stop(); });
  await mongoose.connect(mongo.getUri());
  const email = "worker@example.test", password = "test-password";
  await CompanyModel.collection.insertOne({ code: "TEST", lifecycleStatus: "active" } as never);
  await UserModel.create({ email, displayName: "Worker", password: bcrypt.hashSync(password, 4), companyCode: "TEST" });

  const app = express();
  app.post("/api/auth/erp/login", authRateLimiter, express.json(), igenCutLoginAccountRateLimiter);
  app.use((req, res, next) => { void igenCutCloudApi(req, res).catch(next); });
  const server = app.listen(0, "127.0.0.1");
  t.after(() => { server.close(); });
  await once(server, "listening");
  const base = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
  const login = (attempt: string) => fetch(base + "/api/auth/erp/login", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: attempt }),
  });
  const sessions = new Set<string>();
  for (let i = 0; i < 5; i++) {
    const responses = await Promise.all(Array.from({ length: 5 }, () => login(password)));
    for (const response of responses) {
      assert.equal(response.status, 200);
      sessions.add((await response.json()).token);
    }
  }
  assert.equal(sessions.size, 25);
  for (let i = 0; i < 10; i++) assert.equal((await login("wrong")).status, 401);
  assert.equal((await login("wrong")).status, 429);
});
