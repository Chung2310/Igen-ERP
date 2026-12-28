import express from "express";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { expect, it } from "vitest";
import { plannerDraftRouter } from "./planner-draft.router";

it("keeps a draft private to a company and account and rejects stale saves after clearing", async () => {
  const db = await MongoMemoryServer.create();
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    Object.assign(req, { user: { id: req.get("user"), companyCode: req.get("company") } });
    next();
  });
  app.use(plannerDraftRouter);
  const server = app.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    await mongoose.connect(db.getUri());
    const url = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
    const call = (user: string, company: string, data?: object) => fetch(url, {
      method: data ? "PUT" : "GET", headers: { user, company, "content-type": "application/json" }, body: JSON.stringify(data),
    });
    const { scope } = (await (await call("u","A")).json()).data;
    const snapshot = JSON.stringify({version:1, prompt:"Tạo chiến dịch", initialBrief:"", setupStep:"media",
      selectedPlatforms:["Facebook"], postingTimes:["09:00"], videoDrafts:[]});
    expect((await call("", "A")).status).toBe(403);
    expect((await call("u", "A", { scope,revision:0,snapshot:"{}" })).status).toBe(400);
    expect((await call("u", "A", { scope,revision:0,snapshot })).status).toBe(200);
    expect((await (await call("u", "A")).json()).data).toEqual({ scope,revision:1,snapshot });
    for (const [user,company] of [["v","A"],["u","B"]]) {
      expect((await call(user,company,{scope,revision:0,snapshot})).status).toBe(409);
      expect((await (await call(user,company)).json()).data.snapshot).toBeNull();
    }
    expect((await call("u","A",{scope,revision:1,snapshot:null})).status).toBe(200);
    expect((await call("u","A",{scope,revision:1,snapshot})).status).toBe(409);
    expect((await (await call("u","A")).json()).data).toEqual({ scope,revision:2,snapshot:null });
  } finally {
    server.close();
    await mongoose.disconnect();
    await db.stop();
  }
}, 60000);
