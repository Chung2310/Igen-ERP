import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import express from "express";
import { createIgenCutUpdateRouter } from "./igencut-updates.router";

test("ERP announces a complete release only to older clients on the matching platform",async()=>{
  const root = await mkdtemp(join(tmpdir(),"igencut-updates-"));
  const app = express();
  const path = "/api/v1/igencut-updates";
  app.use(path,createIgenCutUpdateRouter(root));
  const server = app.listen(0,"127.0.0.1");
  try {
    await once(server,"listening");
    const origin = "http://127.0.0.1:"+(server.address() as AddressInfo).port;
    const check = (version:string,platform="win32")=>fetch(origin+path+"/policy?arch=x64&platform="+platform+"&version="+version);
    assert.equal((await (await check("0.3.9")).json()).enabled,false);
    assert.equal((await check("bad")).status,400);
    const dir = join(root,"win32","x64");
    await mkdir(dir,{recursive:true});
    await writeFile(join(dir,"latest.yml"),"version: 0.3.10\nfiles:\n  - url: Setup.exe\n    size: 4\n    sha512: fixture\n");
    assert.equal((await check("0.3.9")).status,503);
    await writeFile(join(dir,"Setup.exe"),"test");
    const policy = await (await check("0.3.9")).json();
    assert.equal(policy.updateAvailable,true);
    assert.equal(policy.required,false);
    assert.equal((await (await check("0.3.10")).json()).updateAvailable,false);
    assert.equal((await (await check("1.0.0")).json()).updateAvailable,false);
    assert.equal((await (await check("0.3.9","darwin")).json()).enabled,false);
    const download = await fetch(origin+policy.feedUrl+"Setup.exe",{headers:{Range:"bytes=1-2"}});
    assert.equal(download.status,206);
    assert.equal(await download.text(),"es");
    assert.equal(download.headers.get("cache-control"),"private, no-store","Cloudflare must not cache update files");
    // Multi-range requests get a full non-multipart body so electron-updater falls back to a normal download.
    const multiRange = await fetch(origin+policy.feedUrl+"Setup.exe",{headers:{Range:"bytes=0-0,2-2"}});
    assert.equal(multiRange.status,200);
    assert.doesNotMatch(multiRange.headers.get("content-type") || "",/multipart/);
    assert.equal(await multiRange.text(),"test");
  } finally { server.close();await rm(root,{recursive:true,force:true}); }
});
