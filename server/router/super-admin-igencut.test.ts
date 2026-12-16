import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { test } from "node:test";
import express from "express";
import { parse } from "yaml";
import { createIgenCutUpdateRouter } from "./igencut-updates.router";
import { createSuperAdminIgenCutUpdateRouter } from "./super-admin-igencut.router";
import { waitForIgenCutPublishJob } from "../service/igencut-release-job.service";

process.env.IGENCUT_UPLOAD_CHUNK_BYTES = "4";

async function startServer() {
  const root = await mkdtemp(join(tmpdir(), "igencut-publish-"));
  const app = express();
  app.use(express.json());
  app.use("/admin", createSuperAdminIgenCutUpdateRouter(root));
  app.use("/updates", createIgenCutUpdateRouter(root));
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const json = (path: string, method = "GET", body?: unknown) => fetch(`${origin}/admin${path}`, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const putChunk = (id: string, index: number, data: Buffer) => fetch(`${origin}/admin/uploads/${id}/chunks/${index}`, {
    method: "PUT",
    headers: { "Content-Type": "application/octet-stream" },
    body: data,
  });
  const createUpload = async (kind: string, fileName: string, data: Buffer) => {
    const response = await json("/uploads", "POST", { kind, fileName, size: data.length });
    assert.equal(response.status, 201);
    return (await response.json()).upload as { id: string; chunkSize: number; chunkCount: number };
  };
  const uploadAll = async (kind: string, fileName: string, data: Buffer) => {
    const upload = await createUpload(kind, fileName, data);
    for (let index = 0; index < upload.chunkCount; index += 1) {
      const response = await putChunk(upload.id, index, data.subarray(index * upload.chunkSize, (index + 1) * upload.chunkSize));
      assert.equal(response.status, 200);
    }
    return { upload, complete: await json(`/uploads/${upload.id}/complete`, "POST") };
  };
  const publish = async (body: Record<string, unknown>) => {
    const response = await json("/releases", "POST", body);
    const result = await response.json();
    if (response.status !== 202) return { status: response.status, message: result.message as string };
    await waitForIgenCutPublishJob(result.job.id);
    const job = (await (await json(`/releases/jobs/${result.job.id}`)).json()).job;
    return { status: response.status, job };
  };

  return {
    root, origin, json, putChunk, createUpload, uploadAll, publish,
    close: async () => { server.close(); await rm(root, { recursive: true, force: true }); },
  };
}

test("Super Admin uploads an installer in chunks, then publishes it in the background", async () => {
  const server = await startServer();
  try {
    const installer = Buffer.from("MZ installer v17");
    const upload = await server.createUpload("installer", "AI-Editor-Studio-Setup-0.3.17.exe", installer);
    assert.equal(upload.chunkCount, 4);

    // Publishing is refused until every chunk has arrived and the upload is completed.
    assert.equal((await server.publish({ version: "0.3.17", installerUploadId: upload.id })).status, 409);
    assert.equal((await server.putChunk(upload.id, 0, Buffer.from("MZ"))).status, 400, "short chunk is rejected");
    for (const index of [3, 0, 2]) {
      assert.equal((await server.putChunk(upload.id, index, installer.subarray(index * 4, index * 4 + 4))).status, 200);
    }
    const partial = await server.json(`/uploads/${upload.id}/complete`, "POST");
    assert.equal(partial.status, 409);
    assert.match((await partial.json()).message, /3\/4/);
    const resumed = (await (await server.json(`/uploads/${upload.id}`)).json()).upload;
    assert.deepEqual(resumed.receivedChunks, [0, 2, 3]);
    assert.equal((await server.putChunk(upload.id, 1, installer.subarray(4, 8))).status, 200);
    assert.equal((await server.json(`/uploads/${upload.id}/complete`, "POST")).status, 200);

    const { upload: blockmap } = await server.uploadAll("blockmap", "AI-Editor-Studio-Setup-0.3.17.exe.blockmap", gzipSync("{}"));

    assert.equal((await server.publish({ version: "bad", installerUploadId: upload.id })).status, 400);
    const published = await server.publish({ version: "0.3.17", releaseNotes: "Sửa lỗi", installerUploadId: upload.id, blockmapUploadId: blockmap.id });
    assert.equal(published.status, 202);
    assert.equal(published.job.status, "succeeded");
    assert.equal(published.job.release.fileName, "IgenCut-Setup-0.3.17.exe");
    assert.equal(published.job.release.hasBlockmap, true);

    const directory = join(server.root, "win32", "x64");
    const metadata = parse(await readFile(join(directory, "latest.yml"), "utf8"));
    assert.equal(metadata.version, "0.3.17");
    assert.equal(metadata.files[0].size, installer.length);
    assert.equal(await readFile(join(directory, "IgenCut-Setup-0.3.17.exe"), "utf8"), installer.toString());
    assert.deepEqual(await readdir(join(server.root, ".incoming")), [], "published uploads are cleaned up");

    const policy = await (await fetch(`${server.origin}/updates/policy?platform=win32&arch=x64&version=0.3.16`)).json();
    assert.equal(policy.updateAvailable, true);
    assert.equal(policy.latestVersion, "0.3.17");
    const download = await fetch(`${server.origin}/updates/files/win32/x64/IgenCut-Setup-0.3.17.exe`);
    assert.equal(await download.text(), installer.toString());

    const listed = await (await server.json("/releases")).json();
    assert.equal(listed.releases[0].version, "0.3.17");
    assert.equal(listed.job.status, "succeeded");
  } finally {
    await server.close();
  }
});

test("Rejected uploads and failed publishes leave the release untouched", async () => {
  const server = await startServer();
  try {
    assert.equal((await server.json("/uploads", "POST", { kind: "installer", fileName: "IgenCut.zip", size: 10 })).status, 400);
    assert.equal((await server.json("/uploads", "POST", { kind: "installer", fileName: "Setup.exe", size: 2 * 1024 ** 3 })).status, 413);

    const notExecutable = await server.uploadAll("installer", "Setup.exe", Buffer.from("plain text"));
    assert.equal(notExecutable.complete.status, 400);

    const first = await server.uploadAll("installer", "Setup.exe", Buffer.from("MZ first"));
    assert.equal((await server.publish({ version: "1.0.0", installerUploadId: first.upload.id })).job.status, "succeeded");

    const second = await server.uploadAll("installer", "Setup.exe", Buffer.from("MZ second"));
    const sameVersion = await server.publish({ version: "1.0.0", installerUploadId: second.upload.id });
    assert.equal(sameVersion.status, 409);
    assert.match(sameVersion.message, /lớn hơn 1\.0\.0/);

    // The upload survives a rejected publish so it can be published again under a corrected version.
    const retried = await server.publish({ version: "1.0.1", installerUploadId: second.upload.id });
    assert.equal(retried.job.status, "succeeded");
    assert.equal((await server.json(`/uploads/${second.upload.id}`)).status, 404);
  } finally {
    await server.close();
  }
});
