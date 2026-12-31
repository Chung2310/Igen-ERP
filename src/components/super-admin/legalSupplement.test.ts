import { createHash } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { sendSupplement, supplementaryPages } from "./legalSupplement";

const refresh = vi.hoisted(() => vi.fn());
vi.mock("../../services/sessionRefresh", () => ({refreshAccessToken:refresh,wasTokenRefreshed:()=>false}));
const job = {status:"running",pages:0,total:1,added:0,skipped:0};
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
  request.mockResolvedValueOnce({staged:[],complete:[],partial:[{hash,index:0}]})
    .mockResolvedValueOnce({staged:true})
    .mockResolvedValueOnce({job})
    .mockResolvedValueOnce({staged:[],complete:[{_id:hash,count:5,added:3}],partial:[]}).mockResolvedValueOnce({job});
  await sendSupplement(file,signal,report);
  expect(request.mock.calls[1][0]).toContain(hash+"/2/1");
  expect(request.mock.calls[1][1].body.size).toBe(12);
  await sendSupplement(file,signal,report);
  expect(request).toHaveBeenCalledTimes(5);
  expect(request.mock.calls[2][1]).toMatchObject({method:"POST",body:JSON.stringify({hashes:[hash]})});
  expect(report).toHaveBeenLastCalledWith({pages:1,total:1,added:3,skipped:2});
});

it("rejects a broken ZIP and a cancelled read", async () => {
  await expect(supplementaryPages(new Blob(),new AbortController().signal)).rejects.toThrow(/ZIP/);
  await expect(supplementaryPages(new Blob(),AbortSignal.abort())).rejects.toMatchObject({name:"AbortError"});
});

afterEach(() => { request.mockReset(); refresh.mockReset(); vi.unstubAllGlobals(); vi.useRealTimers(); });

const uploadOne = (signal = new AbortController().signal) => {
  const bytes = Buffer.from("sample");
  const file = archive(bytes,createHash("sha256").update(bytes).digest("hex"));
  return sendSupplement(file,signal,vi.fn());
};

it("retries only the same verified bytes after a network error and lost acknowledgement", async () => {
  vi.useFakeTimers();
  request.mockResolvedValueOnce({staged:[],complete:[],partial:[]})
    .mockRejectedValueOnce(new TypeError("Failed to fetch"))
    .mockRejectedValueOnce({status:503})
    .mockResolvedValueOnce({staged:true}).mockResolvedValueOnce({job});
  const result = uploadOne();
  await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(2));
  await vi.advanceTimersByTimeAsync(6000);
  await result;
  const calls = request.mock.calls.slice(1,4);
  expect(calls).toHaveLength(3);
  for (const [url,options] of calls) {
    expect(url).toBe(calls[0][0]);
    expect(await options.body.text()).toBe("sample");
  }
});

it.each([400,401,403,413,429])("stops on HTTP %i with the location and request ID", async status => {
  request.mockResolvedValueOnce({staged:[],complete:[],partial:[]})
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

it("renews a token before expiry and retries a slow refresh without restarting the upload", async () => {
  const token = (ttl:number) => "header."+btoa(JSON.stringify({exp:Date.now()/1000+ttl}))+".sig";
  let value = token(30);
  vi.stubGlobal("localStorage",{ getItem: () => value });
  refresh.mockRejectedValueOnce(new Error("Làm mới phiên đăng nhập quá lâu."))
    .mockImplementationOnce(async () => (value=token(900)));
  request.mockResolvedValueOnce({staged:[],complete:[],partial:[]})
    .mockResolvedValueOnce({staged:true}).mockResolvedValueOnce({job});
  expect(await uploadOne()).toEqual(job);
  expect(refresh).toHaveBeenCalledTimes(2);
  expect(request).toHaveBeenCalledTimes(3);
},10000);

it("skips the first 178 imported pages and resumes part two of five on page 179",async () => {
  const bytes=Buffer.alloc(4*900*1024+1);
  const hash=createHash("sha256").update(bytes).digest("hex");
  const files:Record<string,{bytes:number;sha256:string}>={};
  const complete=Array.from({length:178},(_,i)=>({_id:createHash("sha256").update(String(i)).digest("hex"),added:1,count:1}));
  const parts=complete.map(({_id},i)=>{
    const name="rag/"+(171+i)+".jsonl.gz";
    files[name]={bytes:1,sha256:_id};
    return member(name,Buffer.alloc(1));
  });
  files["rag/349.jsonl.gz"]={bytes:bytes.length,sha256:hash};
  const tail=Buffer.alloc(30);
  tail.writeUInt32LE(0x02014b50);
  const file=new Blob([Buffer.concat([...parts,member("rag/349.jsonl.gz",bytes),
    member("legacy/origin.json",Buffer.from("{}")),member("manifest.json",Buffer.from(JSON.stringify(files))),tail])]);
  request.mockResolvedValueOnce({complete,partial:[{hash,index:0}],staged:[]})
    .mockResolvedValueOnce({pending:true}).mockResolvedValueOnce({pending:true})
    .mockResolvedValueOnce({pending:true}).mockResolvedValueOnce({staged:true})
    .mockResolvedValueOnce({job:{...job,total:179}});
  await sendSupplement(file,new AbortController().signal,vi.fn());
  expect(request.mock.calls[1][0]).toContain(hash+"/5/1");
  expect(request.mock.calls[5][0]).toMatch(/supplement\/import$/);
  expect(request).toHaveBeenCalledTimes(6);
},15000);

it("submits a fully staged ZIP after a lost import response without uploading bytes",async () => {
  const hash=createHash("sha256").update("sample").digest("hex");
  request.mockResolvedValueOnce({staged:[hash],complete:[],partial:[]}).mockResolvedValueOnce({job});
  expect(await uploadOne()).toEqual(job);
  expect(request.mock.calls.map(c=>c[1].method)).toEqual([undefined,"POST"]);
});

it("resends only the fourth part after HTTP 520, then submits the batch once",async () => {
  const bytes=Buffer.alloc(4*900*1024+1);
  const hash=createHash("sha256").update(bytes).digest("hex");
  request.mockResolvedValueOnce({complete:[],staged:[],partial:[0,1,2].map(index=>({hash,index}))})
    .mockRejectedValueOnce({status:520})
    .mockResolvedValueOnce({pending:true})
    .mockResolvedValueOnce({staged:true})
    .mockResolvedValueOnce({job});
  await sendSupplement(archive(bytes,hash),new AbortController().signal,vi.fn());
  expect(request.mock.calls.map(([url])=>url.split("/").at(-1))).toEqual(["supplement","3","3","4","import"]);
  expect(request.mock.calls[2][1].body).toBe(request.mock.calls[1][1].body);
},15000);

it("stops after five gateway retries and reports the failed part",async () => {
  vi.useFakeTimers();
  request.mockResolvedValueOnce({complete:[],staged:[],partial:[]})
    .mockRejectedValue({status:520,correlationId:"trace-520"});
  const result=expect(uploadOne()).rejects.toThrow(/phần 1\/1 .*HTTP 520.*Tiếp tục tải.*trace-520/);
  await vi.waitFor(()=>expect(request).toHaveBeenCalledTimes(2));
  await vi.advanceTimersByTimeAsync(62000);
  await result;
  expect(request).toHaveBeenCalledTimes(7);
});
