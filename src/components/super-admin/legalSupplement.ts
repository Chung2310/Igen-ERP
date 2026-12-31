import { refreshAccessToken, wasTokenRefreshed } from "../../services/sessionRefresh";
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

export type ImportJob = Progress & { status: "running" | "completed" | "failed" };
type Plan = { staged: string[]; complete: (Summary & {_id: string})[]; partial: {hash: string; index: number}[] };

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

// The expiry is only a scheduling hint. The server still authenticates
// every request and validates the privileged session.
function due(token: string) {
  try {
    const payload = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const { exp } = JSON.parse(atob(payload));
    return Number.isFinite(exp) && exp * 1000 <= Date.now() + 90000;
  } catch { return false; }
}

function uploadSession() {
  let previous = typeof localStorage === "undefined" ? null : localStorage.getItem("accessToken");
  return async () => {
    if (!previous) return;
    const token = localStorage.getItem("accessToken");
    if (!token || (token !== previous && !wasTokenRefreshed(previous, token)))
      throw Error("Phiên đăng nhập đã thay đổi. Hãy chọn lại tệp để tiếp tục.");
    previous = token;
    if (!due(token)) return;
    let refreshed: string | null;
    try {
      refreshed = await refreshAccessToken(undefined, false, 30000);
    } catch (error) {
      if (localStorage.getItem("accessToken") !== token) throw error;
      throw new RefreshInterrupted();
    }
    if (!refreshed) throw Object.assign(Error("Phiên đã hết hạn."), {status:401});
    previous = refreshed;
  };
}

class RefreshInterrupted extends Error {}

// Only retry idempotent operations: read, store the same part, or submit
// the same ordered list of content hashes.
async function transfer<T>(url: string, signal: AbortSignal, step: string, ensureSession: () => Promise<void>, body?: Blob | string): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted();
    const controller = new AbortController();
    const cancel = () => controller.abort();
    signal.addEventListener("abort", cancel, { once: true });
    const timer = setTimeout(cancel, 60000);
    try {
      await ensureSession();
      signal.throwIfAborted();
      const result = await superAdminRequest(url, {
        signal: controller.signal, suppressSuccessToast: true, suppressErrorToast: true,
        cache: "no-store",
        ...(typeof body === "string" ? { method: "POST", body } : body && { method: "PUT", headers: { "Content-Type": "application/octet-stream" }, body }),
      });
      if (controller.signal.aborted) throw new Error("Hết thời gian tải.");
      if (body instanceof Blob && result?.pending !== true && !result?.staged)
        throw new TypeError("Thiếu xác nhận từ máy chủ.");
      return result;
    } catch (error) {
      signal.throwIfAborted();
      const {status, correlationId} = (error ?? {}) as {status?: number; correlationId?: string};
      const timeout = controller.signal.aborted;
      // A gateway may lose the response even after MongoDB saved the part.
      // Replay only this idempotent request, with the same URL and bytes.
      const gateway = status !== undefined && [502, 503, 504, 520, 521, 522, 523, 524].includes(status);
      const retry = gateway || timeout || error instanceof RefreshInterrupted || error instanceof TypeError || status === 408;
      if (!retry || attempt >= (gateway ? 5 : 2)) {
        const reason = timeout ? "Máy chủ không phản hồi trong 60 giây."
          : error instanceof RefreshInterrupted ? "Chưa làm mới được phiên. Hãy tiếp tục tải với cùng tệp."
          : status === 401 ? "Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại và chọn cùng tệp để tiếp tục."
          : status === 403 ? "Tài khoản không có quyền nhập bổ sung."
          : status === 429 ? "Đã đạt giới hạn yêu cầu. Hãy đợi rồi tiếp tục với cùng tệp."
          : status === 413 ? "Máy chủ từ chối kích thước phần tải."
          : gateway ? "Máy chủ chưa xác nhận sau nhiều lần thử. Hãy bấm Tiếp tục tải để kiểm tra các phần đã lưu."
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
    await pause(2000 * 2 ** attempt, signal);
  }
}

export async function sendSupplement(file: Blob, signal: AbortSignal, report: (p: Progress) => void) {
  const ensureSession = uploadSession();
  const pages = await supplementaryPages(file,signal);
  const plan = await transfer<Plan>(endpoint, signal, "Không đọc được tiến độ nhập bổ sung", ensureSession);
  if (!Array.isArray(plan?.complete) || !Array.isArray(plan?.partial) || !Array.isArray(plan?.staged))
    throw Error("Máy chủ trả về tiến độ không hợp lệ. Hãy tải lại trang rồi chọn cùng tệp.");
  const complete = new Map(plan.complete.map(p => [p._id,p]));
  const staged = new Set(plan.staged);
  const saved = new Set(plan.partial.map(p => p.hash+":"+p.index));
  const progress = { pages: 0, total: pages.length, added: 0, skipped: 0 };
  report({...progress});
  let last = 0;
  for (const {hash,data} of pages) {
    signal.throwIfAborted();
    const step = "Lô " + (progress.pages + 1) + "/" + pages.length;
    const summary = complete.get(hash);
    if (!summary && !staged.has(hash)) {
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
        const receipt = await transfer<{staged?:boolean}>(endpoint+"/"+hash+"/"+total+"/"+i, signal, part, ensureSession, body);
        if (i === total - 1 && !receipt.staged) throw Error(step + ". Chưa tải đủ lô. Hãy tiếp tục với cùng tệp.");
      }
    }
    progress.pages++;
    if (summary) {
      progress.added += summary.added;
      progress.skipped += summary.count-summary.added;
    }
    report({...progress});
  }
  const { job } = await transfer<{job: ImportJob}>(endpoint+"/import",signal,"Chưa xác nhận nhập ngầm",ensureSession,
    JSON.stringify({hashes:pages.map(page => page.hash)}));
  if (!job || job.total !== pages.length) throw Error("Chưa xác nhận nhập ngầm. Hãy tiếp tục với cùng tệp.");
  return job;
}

export async function readSupplementJob(signal: AbortSignal): Promise<ImportJob | null> {
  const data = await superAdminRequest(endpoint+"/status", {signal, cache:"no-store", suppressErrorToast:true});
  return data.job ?? null;
}
