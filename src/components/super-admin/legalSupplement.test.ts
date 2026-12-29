import { createHash } from "node:crypto";
import { expect, it, vi } from "vitest";
import { sendSupplement, supplementaryPages } from "./legalSupplement";

const request = vi.hoisted(() => vi.fn());
vi.mock("../../services/superAdminRequest", () => ({ superAdminRequest: request }));

function member(name: string, data: Buffer) {
  const header = Buffer.alloc(30);
  header.writeUInt32LE(0x04034b50);
  header.writeUInt32LE(data.length,18);
  header.writeUInt16LE(name.length,26);
  return Buffer.concat([header, Buffer.from(name), data]);
}
function archive(bytes: Buffer, hash: string) {
  const name = "rag/171.jsonl.gz";
  const files = { [name]: { bytes: bytes.length, sha256: hash } };
  const tail = Buffer.alloc(30);
  tail.writeUInt32LE(0x02014b50);
  return new Blob([Buffer.concat([member("rag/000.jsonl.gz", Buffer.from("old")),
    member(name,bytes), member("legacy/origin.json", Buffer.from("{}")),
    member("manifest.json",Buffer.from(JSON.stringify(files))),tail])]);
}

it("skips the seed, resumes a partial page, and sends nothing on replay",async () => {
  const bytes = Buffer.alloc(900*1024+12);
  const hash = createHash("sha256").update(bytes).digest("hex");
  const file = archive(bytes,hash);
  const signal = new AbortController().signal;
  const report = vi.fn();
  request.mockResolvedValueOnce({complete:[],partial:[{hash,index:0}]})
    .mockResolvedValueOnce({count:5,added:3})
    .mockResolvedValueOnce({complete:[{_id:hash,count:5,added:3}],partial:[]});
  await sendSupplement(file,signal,report);
  expect(request.mock.calls[1][0]).toContain(hash+"/2/1");
  expect(request.mock.calls[1][1].body.size).toBe(12);
  await sendSupplement(file,signal,report);
  expect(request).toHaveBeenCalledTimes(3);
  expect(report).toHaveBeenLastCalledWith({pages:1,total:1,added:3,skipped:2});
});

it("rejects a broken ZIP and a cancelled read", async () => {
  await expect(supplementaryPages(new Blob(),new AbortController().signal)).rejects.toThrow(/ZIP/);
  await expect(supplementaryPages(new Blob(),AbortSignal.abort())).rejects.toMatchObject({name:"AbortError"});
});
