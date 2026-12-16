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

const installer = (text: string) => new Blob([Buffer.concat([Buffer.from("MZ"), Buffer.from(text)])]);

function form(version: string, file: Blob, fileName: string, blockmap?: Blob) {
  const body = new FormData();
  body.set("version", version);
  body.set("releaseNotes", "Sửa lỗi");
  body.set("file", file, fileName);
  if (blockmap) body.set("blockmap", blockmap, `${fileName}.blockmap`);
  return body;
}

test("Super Admin publishes a Windows installer that iGenCut clients can update from", async () => {
  const root = await mkdtemp(join(tmpdir(), "igencut-publish-"));
  const app = express();
  app.use("/admin", createSuperAdminIgenCutUpdateRouter(root));
  app.use("/updates", createIgenCutUpdateRouter(root));
  const server = app.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const publish = (body: FormData) => fetch(`${origin}/admin/releases`, { method: "POST", body });

    const zip = await publish(form("0.3.17", new Blob([Buffer.from("PK\x03\x04data")]), "IgenCut.zip"));
    assert.equal(zip.status, 400);
    assert.match((await zip.json()).message, /\.exe/);

    const notExecutable = await publish(form("0.3.17", new Blob(["plain text"]), "Setup.exe"));
    assert.equal(notExecutable.status, 400);

    const badBlockmap = await publish(form("0.3.17", installer("v17"), "Setup.exe", new Blob(["not gzip"])));
    assert.equal(badBlockmap.status, 400);

    const created = await publish(form("0.3.17", installer("v17"), "AI-Editor-Studio-Setup-0.3.17.exe", new Blob([gzipSync("{}")])));
    assert.equal(created.status, 201);
    const { release } = await created.json();
    assert.equal(release.fileName, "IgenCut-Setup-0.3.17.exe");
    assert.equal(release.hasBlockmap, true);

    const directory = join(root, "win32", "x64");
    const metadata = parse(await readFile(join(directory, "latest.yml"), "utf8"));
    assert.equal(metadata.version, "0.3.17");
    assert.equal(metadata.path, "IgenCut-Setup-0.3.17.exe");
    assert.ok(metadata.sha512);

    assert.equal((await publish(form("0.3.17", installer("again"), "Setup.exe"))).status, 409);
    assert.equal((await publish(form("0.3.16", installer("older"), "Setup.exe"))).status, 409);

    const policy = await (await fetch(`${origin}/updates/policy?platform=win32&arch=x64&version=0.3.16`)).json();
    assert.equal(policy.updateAvailable, true);
    assert.equal(policy.latestVersion, "0.3.17");
    const download = await fetch(`${origin}/updates/files/win32/x64/IgenCut-Setup-0.3.17.exe`);
    assert.equal(download.status, 200);
    assert.equal(await download.text(), "MZv17");
    assert.equal((await fetch(`${origin}/updates/files/win32/x64/IgenCut-Setup-0.3.17.exe.blockmap`)).status, 200);

    const listed = await (await fetch(`${origin}/admin/releases`)).json();
    assert.equal(listed.releases.length, 1);
    assert.equal(listed.releases[0].version, "0.3.17");

    // The next release keeps the previous installer so clients can use its blockmap for differential downloads.
    assert.equal((await publish(form("0.3.18", installer("v18"), "Setup.exe"))).status, 201);
    const names = await readdir(directory);
    assert.ok(names.includes("IgenCut-Setup-0.3.17.exe.blockmap"));
    assert.ok(names.includes("IgenCut-Setup-0.3.18.exe"));
    assert.deepEqual(await readdir(join(root, ".incoming")), []);
  } finally {
    server.close();
    await rm(root, { recursive: true, force: true });
  }
});
