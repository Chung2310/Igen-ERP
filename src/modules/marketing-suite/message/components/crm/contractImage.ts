import type { CreateLeadInput } from "../../services/crmService";

export const blankContract = { customer: "", phone: "", provider: "", code: "", service: "", address: "" };
export type ContractDraft = typeof blankContract;

export function parseContractText(text: string): ContractDraft {
  const draft = { ...blankContract };
  for (const line of text.split(/\r?\n/)) {
    const match = line.trim().match(/^(.{2,45}?)\s*[:：|–-]\s*(.+)$/);
    if (!match) continue;
    const label = match[1].toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replaceAll("đ", "d");
    const value = match[2].trim();
    if (/^(ho (va )?ten|ten khach hang|khach hang|ten kh|ten thue bao)/.test(label)) draft.customer ||= value;
    else if (/^(dia chi|noi lap dat)/.test(label)) draft.address ||= value;
    else if (/dien thoai|sdt|lien he/.test(label)) draft.phone ||= value;
    else if (/dich vu|goi cuoc/.test(label)) draft.service ||= value;
    else if (/^(ma|so) (hd|hop dong|tb|thue bao|khach hang|kh)|^acc/.test(label)) draft.code ||= value;
    else if (/^nha mang/.test(label)) draft.provider ||= value.toUpperCase();
  }
  draft.provider ||= text.match(/FPT|VNPT|Viettel/i)?.[0].toUpperCase() || "";
  draft.phone ||= text.match(/(?:\+84|0)(?:[ .-]?\d){9,10}(?!\d)/)?.[0] || "";
  draft.code ||= text.match(/\b(?:FPT|VNPT)[a-z0-9]{4,}\b/i)?.[0] || "";
  return draft;
}

export function contractLead(draft: ContractDraft): CreateLeadInput {
  const provider = draft.provider.trim().toUpperCase();
  const fields = [
    ["provider", "Nhà mạng", provider],
    [provider === "VNPT" ? "account" : "contract", provider === "VNPT" ? "Mã thuê bao" : "Mã hợp đồng", draft.code.trim().toUpperCase()],
    ["address", "Địa chỉ", draft.address.trim()],
    ["services", "Dịch vụ", draft.service.trim()],
  ].filter(([, , value]) => value);
  return {
    customerName: draft.customer.trim(), phone: draft.phone.trim(), productOfChoice: draft.service.trim(),
    company: "", email: "", avatar: "", status: "cold", lastInteraction: "Tạo Lead từ ảnh hợp đồng",
    answers: Object.fromEntries(fields.map(([key, , value]) => [key, value])),
    intakeFields: fields.map(([key, label]) => ({ key, label, question: label, required: false, type: "text", options: [] })),
  };
}

interface Reader {
  recognize(image: HTMLCanvasElement): Promise<{ data: { text: string } }>;
  setParameters(options: { tessedit_pageseg_mode: string }): Promise<unknown>;
  terminate(): Promise<unknown>;
}
interface Engine {
  createWorker(language: string, mode: number, options: Record<string, unknown>): Promise<Reader>;
}
const root = "/lead-ocr/";
let engine: Promise<Engine> | undefined;
function loadEngine() {
  return engine ??= new Promise<Engine>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = root + "tesseract.min.js";
    script.onload = () => {
      const reader = (window as Window & { Tesseract?: Engine }).Tesseract;
      if (reader) resolve(reader);
      else { engine = undefined; reject(new Error("Không khởi tạo được công cụ đọc ảnh.")); }
    };
    script.onerror = () => { engine = undefined; reject(new Error("Không tải được công cụ đọc ảnh.")); };
    document.head.append(script);
  });
}

export async function readContractImage(image: HTMLImageElement, signal: AbortSignal) {
  signal.throwIfAborted();
  let abort!: () => void;
  const cancelled = new Promise<never>((_, reject) => {
    abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
  });
  try {
    return await Promise.race([recognize(image, signal), cancelled]);
  } finally {
    signal.removeEventListener("abort", abort);
  }
}

async function recognize(image: HTMLImageElement, signal: AbortSignal) {
  const ocr = await loadEngine();
  signal.throwIfAborted();
  const worker = await ocr.createWorker("vie", 1, {
    workerPath: root + "worker.min.js", workerBlobURL: false,
    corePath: root + "tesseract-core-lstm.wasm.js", langPath: "/lead-ocr", cacheMethod: "none",
    errorHandler: () => { /* Errors are returned through the worker promises. */ },
  });
  const stop = () => { void worker.terminate(); };
  signal.addEventListener("abort", stop, { once: true });
  try {
    signal.throwIfAborted();
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 2400 / Math.max(image.naturalWidth, image.naturalHeight));
    canvas.width = Math.round(image.naturalWidth * scale);
    canvas.height = Math.round(image.naturalHeight * scale);
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    await worker.setParameters({ tessedit_pageseg_mode: "6" });
    return (await worker.recognize(canvas)).data.text;
  } finally {
    signal.removeEventListener("abort", stop);
    stop();
  }
}

export async function sampleContract() {
  const canvas = document.createElement("canvas");
  canvas.width = 1200;
  canvas.height = 860;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "black";
  ctx.font = "bold 46px Arial";
  ctx.fillText("FPT   /   PHIẾU ĐĂNG KÝ DỊCH VỤ", 70, 100);
  ctx.font = "42px Arial";
  ["Họ tên: Nguyễn Văn An", "Điện thoại: 0901234567", "Nhà mạng: FPT", "Mã hợp đồng: FPTTEST001",
    "Dịch vụ: Internet", "Địa chỉ: Căn 101 Green Pearl"].forEach((line, i) => ctx.fillText(line, 70, 240 + 95 * i));
  return new Promise<File>((resolve, reject) => canvas.toBlob(blob => blob
    ? resolve(new File([blob], "hop-dong-mau.png", { type: "image/png" })) : reject(new Error("Không tạo được ảnh mẫu."))));
}
