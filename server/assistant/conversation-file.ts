import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import * as XLSX from "xlsx";
import type { AuthenticatedRequest } from "../middleware/auth";
import { resolveMediaBinary } from "../modules/marketing-suite/shared/service/media-binary.service";
import { AssistantError } from "./policy";
import { extractSpeechDocument } from "./studio-speech-document";
import { transcribeAudioToText } from "./studio-transcription";
import {
  isAssistantConversationImageName,
  maxAssistantConversationImageBatchBytes,
  maxAssistantConversationImageCount,
  maxAssistantConversationImageFileBytes,
} from "../../src/shared/assistant-conversation-upload";

const MAX_TEXT_FILE_BYTES = 20 * 1024 * 1024;
const MAX_SPREADSHEET_TEXT_CHARACTERS = 30_000;
const MAX_SPREADSHEET_ROWS_PER_SHEET = 200;
const MAX_SPREADSHEET_COLUMNS_PER_SHEET = 60;
const MAX_SPREADSHEET_SHEETS = 10;
const MAX_IMAGE_FILE_BYTES = 20 * 1024 * 1024;
const MAX_VIDEO_FILE_BYTES = 50 * 1024 * 1024;
const MAX_VIDEO_SECONDS = 60;
const MAX_VIDEO_FRAMES = 4;

export interface AssistantConversationFileContext {
  fileName: string;
  documentContext: { title: string; version: number; content: unknown };
  visualAttachments?: Array<{ fileName: string; dataUrl: string }>;
  fileSummary: string;
  spreadsheetQuoteItems?: SpreadsheetQuoteItem[];
}

export function isAssistantConversationFileName(fileName: string): boolean {
  return /\.(?:pdf|docx|txt|csv|xlsx|xls|png|jpe?g|webp|mp4|mov|webm|m4v)$/i.test(fileName);
}

export function isAssistantConversationFileAllowedForMode(fileName: string, mode: "work" | "qa" | undefined): boolean {
  if (mode === "qa") return isAssistantConversationFileName(fileName);
  return mode === "work" && /\.(?:pdf|docx|txt|csv|xlsx|xls|png|jpe?g|webp)$/i.test(fileName);
}

export function assistantConversationFileFilter(fileName: string, callback: (error: Error | null, acceptFile?: boolean) => void): void {
  if (!isAssistantConversationFileName(fileName)) {
    callback(new Error("Unsupported conversation attachment"));
    return;
  }
  callback(null, true);
}

function extensionOf(fileName: string): string {
  return fileName.split(".").pop()?.toLowerCase() || "";
}

function normalizedSpreadsheetHeader(value: unknown): string {
  return String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[đĐ]/g, "d")
    .toLocaleLowerCase("vi").replace(/[^a-z0-9]+/g, "");
}

interface SpreadsheetQuoteItem {
  catalogItemId: string;
  unit?: string;
  quantity?: number;
  name?: string;
  note?: string;
  unitPrice?: number;
  external?: boolean;
  invalidQuantity?: boolean;
  invalidPrice?: boolean;
}

function spreadsheetNumber(value: unknown, money = false) {
  if (typeof value === "number") return value;
  const text = String(value ?? "").trim().replace(/\s/g, "");
  if (!text) return undefined;
  if (money && /^\d{1,3}([.,])\d{3}(?:\1\d{3})*$/.test(text)) return Number(text.replace(/[.,]/g, ""));
  return /^\d+(?:[.,]\d+)?$/.test(text) ? Number(text.replace(",", ".")) : NaN;
}

function spreadsheetQuoteItems(rows: unknown[][], raw: unknown[][]): SpreadsheetQuoteItem[] {
  for (let headerIndex = 0; headerIndex < rows.length; headerIndex++) {
    const headers = (rows[headerIndex] || []).map(normalizedSpreadsheetHeader);
    const skuColumn = headers.findIndex(header => ["sku", "masku", "masp", "masanpham", "mahang", "productcode", "itemcode"].includes(header));
    const nameColumn = headers.findIndex(header => ["sanpham", "tensanpham", "tenhang", "product", "productname", "itemname"].includes(header));
    const quantityColumn = headers.findIndex(header => ["soluong", "sl", "quantity", "qty"].includes(header));
    const unitColumn = headers.findIndex(header => ["donvi", "donvitinh", "dvt", "unit"].includes(header));
    const noteColumn = headers.findIndex(header => ["ghichu", "note", "notes"].includes(header));
    const priceColumn = headers.findIndex(header => ["dongia", "dongiavnd", "unitprice"].includes(header));
    const sourceColumn = headers.findIndex(header => ["nguon", "nguonsanpham", "source"].includes(header));
    if ((skuColumn < 0 && nameColumn < 0) || (quantityColumn < 0 && unitColumn < 0)) continue;

    const items: SpreadsheetQuoteItem[] = [];
    for (let i = headerIndex + 1; i < rows.length; i++) {
      const row = rows[i];
      const cell = (column: number) => column < 0 ? "" : String(row[column] ?? "").trim();
      const sku = cell(skuColumn);
      const name = cell(nameColumn);
      const catalogItemId = sku || name;
      if (!catalogItemId || /^(?:tong|tongcong|cong|thanhtien|tamtinh|vat)$/.test(normalizedSpreadsheetHeader(catalogItemId)) && !cell(quantityColumn)) continue;
      const quantity = spreadsheetNumber(raw[i]?.[quantityColumn]);
      const unitPrice = spreadsheetNumber(raw[i]?.[priceColumn], true);
      const external = ["ngoaibanggia", "external"].includes(normalizedSpreadsheetHeader(cell(sourceColumn)));
      items.push({ catalogItemId, ...(name ? { name } : {}), ...(external ? { external } : {}),
        ...(cell(unitColumn) ? { unit: cell(unitColumn) } : {}), ...(cell(noteColumn) ? { note: cell(noteColumn) } : {}),
        ...(quantityColumn < 0 ? {} : quantity !== undefined && Number.isFinite(quantity) && quantity > 0 && quantity <= 1e6 ? { quantity } : { invalidQuantity: true }),
        ...(unitPrice === undefined ? {} : Number.isFinite(unitPrice) && unitPrice >= 0 && unitPrice <= 1e12 ? { unitPrice } : { invalidPrice: true }),
      });
    }
    if (items.length) return items;
  }
  return [];
}

function readSpreadsheetText(buffer: Buffer): { text: string; sheetCount: number; rowCount: number; quoteItems: SpreadsheetQuoteItem[] } {
  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(buffer, { type: "buffer", cellDates: true, sheetRows: MAX_SPREADSHEET_ROWS_PER_SHEET + 1 });
  } catch {
    throw new AssistantError("Không đọc được nội dung bảng tính. Hãy gửi lại file Excel hoặc CSV không bị hỏng.", 422);
  }
  if (!workbook.SheetNames.length) throw new AssistantError("File bảng tính không có trang tính có dữ liệu.", 422);
  if (workbook.SheetNames.length > MAX_SPREADSHEET_SHEETS) throw new AssistantError(`File có quá ${MAX_SPREADSHEET_SHEETS} trang tính để đọc trong một lượt.`, 422);

  let rowCount = 0;
  const quoteItems: SpreadsheetQuoteItem[] = [];
  const sections = workbook.SheetNames.map(sheetName => {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) return "";
    const fullRef = String((sheet as XLSX.WorkSheet & { "!fullref"?: string })["!fullref"] || sheet["!ref"] || "");
    if (fullRef) {
      const range = XLSX.utils.decode_range(fullRef);
      const rows = range.e.r - range.s.r + 1;
      const columns = range.e.c - range.s.c + 1;
      if (rows > MAX_SPREADSHEET_ROWS_PER_SHEET) throw new AssistantError(`Trang tính ${sheetName} có quá ${MAX_SPREADSHEET_ROWS_PER_SHEET} dòng. Hãy chia nhỏ file rồi gửi lại.`, 422);
      if (columns > MAX_SPREADSHEET_COLUMNS_PER_SHEET) throw new AssistantError(`Trang tính ${sheetName} có quá ${MAX_SPREADSHEET_COLUMNS_PER_SHEET} cột. Hãy chia nhỏ file rồi gửi lại.`, 422);
    }
    const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: "", blankrows: false, raw: false });
    if (rows.length > MAX_SPREADSHEET_ROWS_PER_SHEET) throw new AssistantError(`Trang tính ${sheetName} có quá ${MAX_SPREADSHEET_ROWS_PER_SHEET} dòng. Hãy chia nhỏ file rồi gửi lại.`, 422);
    if (rows.some(row => row.length > MAX_SPREADSHEET_COLUMNS_PER_SHEET)) throw new AssistantError(`Trang tính ${sheetName} có quá ${MAX_SPREADSHEET_COLUMNS_PER_SHEET} cột. Hãy chia nhỏ file rồi gửi lại.`, 422);
    rowCount += rows.length;
    quoteItems.push(...spreadsheetQuoteItems(rows, XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: "", blankrows: false, raw: true })));
    const content = rows.map(row => row.map(value => String(value ?? "").trim().replace(/\s+/g, " ").slice(0, 2_000)).join(" | "))
      .filter(row => row.replace(/[|\s]/g, ""))
      .join("\n");
    return content ? `Trang tính ${sheetName}:\n${content}` : "";
  }).filter(Boolean);
  const text = sections.join("\n\n");
  if (!text) throw new AssistantError("File bảng tính không có nội dung để đọc.", 422);
  if (text.length > MAX_SPREADSHEET_TEXT_CHARACTERS) throw new AssistantError("Bảng tính quá dài để AI đọc chính xác trong một lượt. Hãy chia nhỏ file rồi gửi lại.", 422);
  return { text, sheetCount: sections.length, rowCount, quoteItems };
}

function safeFileName(fileName: string): string {
  return fileName.replace(/[\\/\u0000-\u001f]/g, "_").slice(-180) || "tep-dinh-kem";
}

function runFfmpeg(input: Buffer | string, args: string[], options: { allowFailure?: boolean; maxOutputBytes?: number } = {}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    let child: ReturnType<typeof spawn>;
    const isFilePath = typeof input === "string";
    try {
      child = spawn(resolveMediaBinary("ffmpeg"), ["-hide_banner", "-loglevel", "error", "-i", isFilePath ? input : "pipe:0", ...args], {
        shell: false,
        windowsHide: true,
        stdio: [isFilePath ? "ignore" : "pipe", "pipe", "ignore"],
      });
    } catch {
      reject(new AssistantError("Máy chủ chưa cài FFmpeg để đọc video.", 503));
      return;
    }
    const chunks: Buffer[] = [];
    let size = 0;
    let settled = false;
    const finish = (error?: Error, output?: Buffer) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      if (error) reject(error);
      else resolve(output || Buffer.alloc(0));
    };
    const timeout = setTimeout(() => {
      child.kill();
      finish(new AssistantError("Đọc video mất quá nhiều thời gian. Hãy cắt video ngắn hơn rồi thử lại.", 504));
    }, 90_000);
    child.stdout.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > (options.maxOutputBytes || 8 * 1024 * 1024)) {
        child.kill();
        finish(new AssistantError("Dữ liệu trích xuất từ video vượt giới hạn xử lý.", 413));
      } else chunks.push(chunk);
    });
    child.on("error", (error: NodeJS.ErrnoException) => finish(new AssistantError(
      error.code === "ENOENT" ? "Máy chủ chưa cài FFmpeg để đọc video." : "Không thể khởi chạy FFmpeg để đọc video.",
      503,
    )));
    child.on("close", code => {
      if (settled) return;
      const output = Buffer.concat(chunks);
      if (code === 0 || (options.allowFailure && output.length === 0)) finish(undefined, output);
      else finish(new AssistantError("Không đọc được video. Hãy kiểm tra tệp MP4, MOV hoặc WebM rồi thử lại.", 422));
    });
    if (!isFilePath && child.stdin) {
      child.stdin.on("error", () => undefined);
      child.stdin.end(input);
    }
  });
}

function splitJpegFrames(buffer: Buffer): Buffer[] {
  const frames: Buffer[] = [];
  let start = -1;
  for (let index = 0; index < buffer.length - 1; index += 1) {
    if (start < 0 && buffer[index] === 0xff && buffer[index + 1] === 0xd8) start = index;
    else if (start >= 0 && buffer[index] === 0xff && buffer[index + 1] === 0xd9) {
      frames.push(buffer.subarray(start, index + 2));
      start = -1;
      index += 1;
      if (frames.length >= MAX_VIDEO_FRAMES) break;
    }
  }
  return frames;
}

async function readImage(input: { buffer: Buffer; fileName: string }): Promise<AssistantConversationFileContext> {
  if (input.buffer.length > MAX_IMAGE_FILE_BYTES) throw new AssistantError("áº¢nh Ä‘Ã­nh kÃ¨m khÃ´ng Ä‘Æ°á»£c vÆ°á»£t quÃ¡ 20 MB.", 413);
  let image: Buffer;
  try {
    const metadata = await sharp(input.buffer, { failOn: "error" }).metadata();
    if (!metadata.format || !["jpeg", "png", "webp"].includes(metadata.format)) throw new Error("Unsupported image format");
    image = await sharp(input.buffer, { failOn: "error" })
      .rotate()
      .resize({ width: 1280, height: 1280, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 78, mozjpeg: true })
      .toBuffer();
  } catch {
    throw new AssistantError("Ảnh đính kèm không hợp lệ hoặc không đọc được. Hỗ trợ JPG, PNG và WebP.", 422);
  }
  const fileName = safeFileName(input.fileName);
  return {
    fileName,
    fileSummary: `Ảnh ${fileName}`,
    documentContext: { title: fileName, version: 1, content: { type: "uploaded-image", fileName } },
    visualAttachments: [{ fileName, dataUrl: `data:image/jpeg;base64,${image.toString("base64")}` }],
  };
}

async function readVideo(input: { buffer: Buffer; fileName: string; req: AuthenticatedRequest }): Promise<AssistantConversationFileContext> {
  if (input.buffer.length > MAX_VIDEO_FILE_BYTES) throw new AssistantError("Video không được vượt quá 50 MB.", 413);
  const fileName = safeFileName(input.fileName);
  const directory = await mkdtemp(join(tmpdir(), "igen-assistant-video-"));
  const videoPath = join(directory, `${randomUUID()}.${extensionOf(fileName)}`);
  try {
    await writeFile(videoPath, input.buffer, { flag: "wx", mode: 0o600 });
    const framesOutput = await runFfmpeg(videoPath, [
      "-t", String(MAX_VIDEO_SECONDS), "-vf", "fps=1/15,scale=960:960:force_original_aspect_ratio=decrease",
      "-frames:v", String(MAX_VIDEO_FRAMES), "-f", "image2pipe", "-vcodec", "mjpeg", "pipe:1",
    ]);
    const frames = splitJpegFrames(framesOutput);
    if (!frames.length) throw new AssistantError("Không trích xuất được khung hình từ video. Hãy kiểm tra định dạng video rồi thử lại.", 422);

    const visualAttachments = frames.map((frame, index) => ({
      fileName: `${fileName} · khung hình ${index + 1}`,
      dataUrl: `data:image/jpeg;base64,${frame.toString("base64")}`,
    }));
    const audio = await runFfmpeg(videoPath, [
      "-t", String(MAX_VIDEO_SECONDS), "-map", "0:a:0?", "-vn", "-ac", "1", "-ar", "16000", "-c:a", "libmp3lame", "-b:a", "48k", "-f", "mp3", "pipe:1",
    ], { allowFailure: true, maxOutputBytes: 8 * 1024 * 1024 });
    let transcript = "";
    if (audio.length) {
      if (!input.req.user?.companyCode || !input.req.user.id) throw new AssistantError("Cần chọn doanh nghiệp để nhận dạng lời nói trong video.", 403);
      try {
        transcript = await transcribeAudioToText({
          buffer: audio,
          fileName: `${fileName.replace(/\.[^.]+$/, "")}.mp3`,
          companyCode: input.req.user.companyCode,
          userId: input.req.user.id,
        });
      } catch (error) {
        if (!(error instanceof AssistantError) || error.status !== 422) throw error;
      }
    }
    const fileSummary = `Video ${fileName}; đã lấy tối đa ${frames.length} khung hình trong 60 giây đầu${transcript ? " và chép lời phần âm thanh" : "; không nhận được lời nói để chép"}.`;
    return {
      fileName,
      fileSummary,
      documentContext: {
        title: fileName,
        version: 1,
        content: { type: "uploaded-video", fileName, sampledSeconds: MAX_VIDEO_SECONDS, frameCount: frames.length, transcript },
      },
      visualAttachments,
    };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

export async function readAssistantConversationFile(input: { buffer: Buffer; fileName: string; req: AuthenticatedRequest }): Promise<AssistantConversationFileContext> {
  const fileName = safeFileName(input.fileName);
  if (!input.buffer.length) throw new AssistantError("Tệp đính kèm đang trống.", 400);
  const extension = extensionOf(fileName);
  if (["csv", "xlsx", "xls"].includes(extension)) {
    if (input.buffer.length > MAX_TEXT_FILE_BYTES) throw new AssistantError("File Excel hoặc CSV không được vượt quá 20 MB.", 413);
    const spreadsheet = readSpreadsheetText(input.buffer);
    return {
      fileName,
      fileSummary: `Bảng tính ${fileName} đã được đọc (${spreadsheet.sheetCount} trang tính, ${spreadsheet.rowCount} dòng).`,
      documentContext: { title: fileName, version: 1, content: { type: "uploaded-spreadsheet", text: spreadsheet.text } },
      ...(spreadsheet.quoteItems.length ? { spreadsheetQuoteItems: spreadsheet.quoteItems } : {}),
    };
  }
  if (["pdf", "docx", "txt"].includes(extension)) {
    if (input.buffer.length > MAX_TEXT_FILE_BYTES) throw new AssistantError("Tệp PDF, DOCX hoặc TXT không được vượt quá 20 MB.", 413);
    const extracted = await extractSpeechDocument({ buffer: input.buffer, fileName });
    return {
      fileName,
      fileSummary: `Tài liệu ${fileName} đã được trích xuất văn bản.`,
      documentContext: { title: fileName, version: 1, content: { type: "uploaded-document", text: extracted.text } },
    };
  }
  if (["png", "jpg", "jpeg", "webp"].includes(extension)) return readImage({ buffer: input.buffer, fileName });
  if (["mp4", "mov", "webm", "m4v"].includes(extension)) return readVideo({ buffer: input.buffer, fileName, req: input.req });
  throw new AssistantError("Định dạng tệp này chưa được hỗ trợ trong Trò chuyện.", 415);
}

export async function readAssistantConversationImages(input: {
  files: Array<{ buffer: Buffer; fileName: string }>;
  req: AuthenticatedRequest;
}): Promise<AssistantConversationFileContext> {
  if (!input.files.length || input.files.length > maxAssistantConversationImageCount) {
    throw new AssistantError(`Mỗi lượt có thể gửi tối đa ${maxAssistantConversationImageCount} ảnh.`, 400);
  }
  if (input.files.some(file => !Buffer.isBuffer(file.buffer) || !isAssistantConversationImageName(file.fileName))) {
    throw new AssistantError("Chỉ hỗ trợ gửi nhiều ảnh JPG, PNG hoặc WebP trong Trò chuyện.", 415);
  }
  if (input.files.some(file => file.buffer.length > maxAssistantConversationImageFileBytes)) {
    throw new AssistantError("Khi gửi nhiều ảnh, mỗi ảnh không được vượt quá 10 MB.", 413);
  }
  const totalBytes = input.files.reduce((total, file) => total + file.buffer.length, 0);
  if (totalBytes > maxAssistantConversationImageBatchBytes) {
    throw new AssistantError("Tổng dung lượng ảnh đính kèm không được vượt quá 50 MB.", 413);
  }

  const images: AssistantConversationFileContext[] = [];
  for (const file of input.files) {
    images.push(await readAssistantConversationFile({ ...file, req: input.req }));
  }
  const fileNames = images.map(image => image.fileName);
  return {
    fileName: `${images.length} ảnh`,
    fileSummary: `Đã đính kèm ${images.length} ảnh: ${fileNames.join(", ")}.`,
    documentContext: {
      title: `${images.length} ảnh đính kèm`,
      version: 1,
      content: { type: "uploaded-images", fileNames },
    },
    visualAttachments: images.flatMap(image => image.visualAttachments || []),
  };
}
