import { createHash } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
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

afterEach(() => { request.mockReset(); vi.useRealTimers(); });

const uploadOne = (signal = new AbortController().signal) => {
  const bytes = Buffer.from("sample");
  const file = archive(bytes,createHash("sha256").update(bytes).digest("hex"));
  return sendSupplement(file,signal,vi.fn());
};

it("retries only the same verified bytes after a network error and lost acknowledgement", async () => {
  vi.useFakeTimers();
  request.mockResolvedValueOnce({complete:[],partial:[]})
    .mockRejectedValueOnce(new TypeError("Failed to fetch"))
    .mockRejectedValueOnce({status:503})
    .mockResolvedValueOnce({count:1,added:1});
  const result = uploadOne();
  await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(2));
  await vi.advanceTimersByTimeAsync(6000);
  await result;
  const calls = request.mock.calls.slice(1);
  expect(calls).toHaveLength(3);
  for (const [url,options] of calls) {
    expect(url).toBe(calls[0][0]);
    expect(await options.body.text()).toBe("sample");
  }
});

it.each([400,401,403,413,429])("stops on HTTP %i with the location and request ID", async status => {
  request.mockResolvedValueOnce({complete:[],partial:[]})
    .mockRejectedValueOnce(Object.assign(new Error("Lỗi"),{status,correlationId:"ref-test"}));
  await expect(uploadOne()).rejects.toThrow(new RegExp("Lô 1/1, phần 1/1 .*HTTP "+status+".*ref-test"));
  expect(request).toHaveBeenCalledTimes(2);
});

it("stops retries immediately when paused", async () => {
  const controller = new AbortController();
  request.mockRejectedValue(new TypeError("offline"));
  const result = uploadOne(controller.signal);
  await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(1));
  controller.abort();
  await expect(result).rejects.toMatchObject({name:"AbortError"});
  expect(request).toHaveBeenCalledTimes(1);
});

it("limits repeated timeouts even on the progress request", async () => {
  vi.useFakeTimers();
  request.mockImplementation((_path, {signal}) => new Promise((_,reject) => {
    signal.addEventListener("abort", () => reject(signal.reason));
  }));
  const result = expect(uploadOne()).rejects.toThrow(/60 giây/);
  await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(1));
  await vi.advanceTimersByTimeAsync(186000);
  await result;
  expect(request).toHaveBeenCalledTimes(3);
});
