import { superAdminRequest } from "../../services/superAdminRequest";

const endpoint = "/api/v1/super-admin/legal-library/supplement";
const partSize = 900 * 1024;
type Summary = { count: number; added: number };
type Page = { hash: string; data: Blob };
export type Progress = { pages: number; total: number; added: number; skipped: number };

function valid(ok: unknown): asserts ok {
  if (!ok) throw Error("Hãy chọn gói ZIP mở rộng có các lô legacy và manifest hợp lệ.");
}

// Our ZIP64 packer writes sizes into local headers. Absolute offsets can exceed
// 4 GiB, but each member fits in 32 bits. Skip Parquet and the original 171 pages.
export async function supplementaryPages(file: Blob, signal: AbortSignal): Promise<Page[]> {
  const entries = new Map<string, Blob>();
  const decoder = new TextDecoder();
  let pos = 0;
  for (;;) {
    signal.throwIfAborted();
    const header = new DataView(await file.slice(pos,pos+256).arrayBuffer());
    valid(header.byteLength >= 30);
    if (header.getUint32(0,true) === 0x02014b50) break;
    valid(header.getUint32(0,true) === 0x04034b50 && !(header.getUint16(6,true) & 9));
    const length = header.getUint32(18,true);
    const namesize = header.getUint16(26,true);
    valid(namesize <= 226 && length !== 0xffffffff && entries.size < 10000);
    const name = decoder.decode(new Uint8Array(header.buffer,30,namesize));
    pos += 30 + namesize + header.getUint16(28,true);
    valid(!entries.has(name) && pos + length <= file.size);
    if (name === "manifest.json" || name.startsWith("rag/")) valid(header.getUint16(8,true) === 0);
    entries.set(name,file.slice(pos,pos+length));
    pos += length;
  }
  const manifest = entries.get("manifest.json");
  valid(manifest && manifest.size < 4*1024*1024 && entries.has("legacy/origin.json"));
  const files = JSON.parse(await manifest.text());
  const pages: Page[] = [];
  for (const name of Object.keys(files)) {
    const match = /^rag\/(\d+)\.jsonl\.gz$/.exec(name);
    if (!match || Number(match[1]) < 171) continue;
    const data = entries.get(name);
    const {sha256,bytes} = files[name];
    valid(data && data.size === bytes && bytes > 0 && bytes <= 12*partSize && /^[a-f0-9]{64}$/.test(sha256));
    pages.push({ hash: sha256, data });
  }
  valid(pages.length && pages.length === [...entries.keys()].filter(name => /^rag\/\d+\.jsonl\.gz$/.test(name) && parseInt(name.slice(4)) >= 171).length);
  return pages;
}

type Plan = { complete: (Summary & {_id: string})[]; partial: {hash: string; index: number}[] };

function pause(ms: number, signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const cancel = () => { clearTimeout(timer); reject(signal.reason); };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", cancel);
      resolve();
    }, ms);
    signal.addEventListener("abort", cancel, { once: true });
  });
}

// Only replay a read or the exact same part. The server keys each write by
// page digest and part number, including after a lost final acknowledgement.
async function transfer<T>(url: string, signal: AbortSignal, step: string, body?: Blob): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted();
    const controller = new AbortController();
    const cancel = () => controller.abort();
    signal.addEventListener("abort", cancel, { once: true });
    const timer = setTimeout(cancel, 60000);
    try {
      const result = await superAdminRequest(url, {
        signal: controller.signal, suppressSuccessToast: true, suppressErrorToast: true,
        cache: "no-store",
        ...(body && { method: "PUT", headers: { "Content-Type": "application/octet-stream" }, body }),
      });
      if (controller.signal.aborted) throw new Error("Hết thời gian tải.");
      if (body && result?.pending !== true && !Number.isInteger(result?.added))
        throw new TypeError("Thiếu xác nhận từ máy chủ.");
      return result;
    } catch (error) {
      signal.throwIfAborted();
      const {status, correlationId} = (error ?? {}) as {status?: number; correlationId?: string};
      const timeout = controller.signal.aborted;
      const retry = timeout || error instanceof TypeError || (status && [408, 502, 503, 504].includes(status));
      if (!retry || attempt >= 2) {
        const reason = timeout ? "Máy chủ không phản hồi trong 60 giây."
          : status === 401 ? "Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại và chọn cùng tệp để tiếp tục."
          : status === 403 ? "Tài khoản không có quyền nhập bổ sung."
          : status === 429 ? "Đã đạt giới hạn yêu cầu. Hãy đợi rồi tiếp tục với cùng tệp."
          : status === 413 ? "Máy chủ từ chối kích thước phần tải."
          : error instanceof TypeError ? "Không kết nối được với máy chủ. Kiểm tra mạng rồi tiếp tục tải."
          : error instanceof Error ? error.message : "Không nhận được phản hồi hợp lệ.";
        const code = status ? " (HTTP " + status + ")" : "";
        const ref = correlationId ? " Mã đối soát " + correlationId : "";
        throw Error(step + code + ". " + reason + ref);
      }
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
    }
    await pause(2000 * (attempt + 1), signal);
  }
}

export async function sendSupplement(file: Blob, signal: AbortSignal, report: (p: Progress) => void) {
  const pages = await supplementaryPages(file,signal);
  const plan = await transfer<Plan>(endpoint, signal, "Không đọc được tiến độ nhập bổ sung");
  if (!Array.isArray(plan?.complete) || !Array.isArray(plan?.partial))
    throw Error("Máy chủ trả về tiến độ không hợp lệ. Hãy tải lại trang rồi chọn cùng tệp.");
  const complete = new Map(plan.complete.map(p => [p._id,p]));
  const saved = new Set(plan.partial.map(p => p.hash+":"+p.index));
  const progress = { pages: 0, total: pages.length, added: 0, skipped: 0 };
  report({...progress});
  let last = 0;
  for (const {hash,data} of pages) {
    signal.throwIfAborted();
    const step = "Lô " + (progress.pages + 1) + "/" + pages.length;
    let summary: Summary | undefined = complete.get(hash);
    if (!summary) {
      const bytes = await data.arrayBuffer().catch(() => {
        throw Error(step + ". Không đọc được tệp ZIP. Hãy chọn lại cùng tệp để tiếp tục.");
      });
      const digest = await crypto.subtle.digest("SHA-256", bytes);
      if (Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,"0")).join("") !== hash)
        throw Error(step + ". Tệp ZIP bị hỏng. Hãy chọn lại bản đầy đủ.");
      const total = Math.ceil(data.size/partSize);
      for (let i=0;i<total;i++) {
        if (i < total-1 && saved.has(hash+":"+i)) continue;
        // Leave headroom under the shared 1000 requests / 15 minutes limit.
        const wait = last + 1100 - Date.now();
        if (wait > 0) await pause(wait, signal);
        signal.throwIfAborted();
        last = Date.now();
        const part = step + ", phần " + (i + 1) + "/" + total;
        const body = new Blob([bytes.slice(i * partSize, (i + 1) * partSize)]);
        summary = await transfer<Summary>(endpoint+"/"+hash+"/"+total+"/"+i, signal, part, body);
      }
    }
    if (!summary || !Number.isInteger(summary.count) || !Number.isInteger(summary.added)) throw Error(step + ". Chưa nhập đủ lô. Hãy tiếp tục với cùng tệp.");
    progress.pages++;
    progress.added += summary.added;
    progress.skipped += summary.count-summary.added;
    report({...progress});
  }
}
