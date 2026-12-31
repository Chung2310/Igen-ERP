import mongoose from "mongoose";
import { articleReview } from "./legal-relations";
import { searchDomains } from "./legal-domains";
import { validPublicId } from "./legal-vbpl-lookup";
import { createHash } from "node:crypto";
import { gunzip } from "node:zlib";
import { promisify } from "node:util";
import { setImmediate as yieldTurn } from "node:timers/promises";
import {
  prepareReview,
  reviewChunks,
  reviewRecords,
  type ReviewRecord,
  type Decision,
} from "./legal-approved";
import { invalidateCatalog, sharedCatalog } from "./legal-seed";
import { updatePublishedIndex } from "./legal-directory";
import { identity } from "./legal-supplement";
import { embedLegalText } from "./legal-reference.service";

const catalogKeys = new WeakMap<object, Set<string>>();
function existingKeys(rows: Awaited<ReturnType<typeof sharedCatalog>>["rows"]) {
  let keys = catalogKeys.get(rows);
  if (!keys) {
    keys = new Set();
    for (const r of rows) {
      keys.add(identity(r));
      keys.add(r.sourceUrl);
    }
    catalogKeys.set(rows, keys);
  }
  return keys;
}
export class ReviewError extends Error {}
function requireValue(ok: unknown, message: string): asserts ok {
  if (!ok) throw new ReviewError(message);
}
function validId(id: string) {
  requireValue(
    typeof id === "string" &&
      (/^legacy:\d{1,18}$/.test(id) ||
        (id.startsWith("partial:") && validPublicId.test(id.slice(8)))),
    "Mã văn bản không hợp lệ.",
  );
}
function summary(row: ReviewRecord) {
  const {
    _id,
    symbol,
    title,
    issuingAuthority,
    issueDate,
    status,
    revision = 0,
  } = row;
  return {
    id: _id,
    group: row.group,
    reason: row.reason,
    sourceCheck: row.sourceCheck && {
      at: row.sourceCheck.at,
      reason: row.sourceCheck.reason,
    },
    partial: row.partial,
    symbol,
    title,
    issuingAuthority,
    issueDate,
    status,
    revision,
  };
}

export async function reviewList(
  status: string,
  symbol: string,
  after: string,
  group = "",
) {
  requireValue(
    ["review", "published", "rejected", "withdrawn"].includes(status) &&
      typeof symbol === "string" &&
      symbol.length <= 200 &&
      [
        "",
        "partial",
        "ready",
        "check",
        "blocked",
        "source",
        "unmatched",
        "inactive",
        "verified",
      ].includes(group),
    "Bộ lọc không hợp lệ.",
  );
  if (after) validId(after);
  await prepareReview();
  const items = await reviewRecords()
    .find(
      {
        status: status as Decision,
        ...(["source", "unmatched", "inactive", "verified"].includes(group)
          ? {
              "sourceCheck.outcome": group as NonNullable<
                ReviewRecord["sourceCheck"]
              >["outcome"],
            }
          : group === "partial"
            ? { partial: true }
            : group
              ? { group: group as ReviewRecord["group"] }
              : {}),
        ...(after && { _id: { $gt: after } }),
        ...(symbol.trim() && { symbol: symbol.trim() }),
      },
      { projection: { history: 0 }, maxTimeMS: 4000 },
    )
    .sort({ _id: 1 })
    .limit(21)
    .toArray();
  return {
    items: items.slice(0, 20).map(summary),
    next: items.length > 20 ? items[19]._id : "",
  };
}

async function record(id: string) {
  validId(id);
  const row = await reviewRecords().findOne({ _id: id });
  requireValue(row, "Không tìm thấy văn bản.");
  return row;
}
type Snippet = {
  text: string;
  chapter?: string;
  article?: string;
  clause?: string;
  point?: string;
};
export async function original(row: ReviewRecord): Promise<Snippet[]> {
  const page = await mongoose.connection
    .db!.collection<{ _id: string; bytes: Buffer; added?: number }>(
      row.partial ? "legal_partial_pages" : "legal_review_pages",
    )
    .findOne(
      { _id: row.page, added: { $exists: true } },
      { promoteBuffers: true },
    );
  requireValue(
    page && createHash("sha256").update(page.bytes).digest("hex") === row.page,
    "Lô chưa nhập xong hoặc không khớp mã kiểm tra.",
  );
  const data = await promisify(gunzip)(page.bytes, {
    maxOutputLength: 96 * 1024 * 1024,
  });
  let start = 0;
  for (let i = 1; i < row.line; i++) {
    start = data.indexOf(10, start) + 1;
    requireValue(start > 0, "Không tìm thấy dòng dữ liệu.");
  }
  const raw = JSON.parse(data.toString("utf8", start, data.indexOf(10, start)));
  requireValue(
    raw.id === row._id &&
      raw.textHash === row.textHash &&
      raw.symbol === row.symbol &&
      raw.title === row.title &&
      (raw.issuingAuthority ?? "") === row.issuingAuthority &&
      raw.issueDate === row.issueDate &&
      Array.isArray(raw.chunks) &&
      raw.chunks.length > 0,
    "Nội dung không khớp bản đã nhập.",
  );
  return raw.chunks.map(
    ({ text, chapter, article, clause, point }: Snippet) => {
      requireValue(
        typeof text === "string" &&
          [chapter, article, clause, point].every(
            (x) => x == null || typeof x === "string",
          ),
        "Định dạng đoạn văn bản không hợp lệ.",
      );
      return { text, chapter, article, clause, point };
    },
  );
}

export async function reviewDetail(id: string) {
  const row = await record(id);
  const chunks = await original(row);
  return {
    ...summary(row),
    chunks,
    suggestedDomains: searchDomains(row),
    ...(row.partial && {articleReview:await articleReview(id,
      chunks.flatMap(p=>p.article ? [p.article] : []),row.status==="published" ? row.articles ?? [] : [])}),
    articles: row.articles,
    sourceUrl: row.sourceUrl,
    field: row.field,
    jurisdiction: row.jurisdiction,
    effectiveDate: row.effectiveDate,
    expiryDate: row.expiryDate,
    note: row.history?.at(-1)?.note,
  };
}

export function date(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value
  );
}
function official(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 1000) return false;
  try {
    const url = new URL(value);
    // Accept the exact document links produced by legal-official.
    if (url.hostname === "vanban.chinhphu.vn") {
      return /^https:\/\/vanban\.chinhphu\.vn\/\?pageid=27160&docid=\d{1,15}$/.test(
        value,
      );
    }
    return (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.port &&
      /(?:\.gov\.vn|(?:^|\.)(?:quochoi|vbpl)\.vn)$/i.test(url.hostname) &&
      (url.pathname !== "/" || !!url.search)
    );
  } catch {
    return false;
  }
}
async function stage(row: ReviewRecord, parts: Snippet[]) {
  requireValue(
    parts.length <= 5000 && parts.some((c) => c.text.trim()),
    "Cần kiểm tra lại độ dài và nội dung văn bản trước khi duyệt.",
  );
  const chunks = reviewChunks();
  await chunks.createIndex({ id: 1, position: 1 }, { unique: true });
  await chunks.createIndex({ text: "text" }, { default_language: "none" });
  for (let i = 0; i < parts.length; i += 30) {
    const ops = parts.slice(i, i + 30).map((chunk, j) => {
      const position = i + j;
      const vector = Buffer.from(
        Float32Array.from(embedLegalText(chunk.text)).buffer,
      );
      return {
        updateOne: {
          filter: { _id: row._id + ":" + position },
          update: { $setOnInsert: { ...chunk, id: row._id, position, vector } },
          upsert: true,
        },
      };
    });
    await chunks.bulkWrite(ops);
    await yieldTurn();
  }
}

export async function decideReview(
  id: string,
  input: Record<string, unknown>,
  actor: string,
  batch?: {
    id: string;
    sourceCheck?: ReviewRecord["sourceCheck"];
    mode: "verify" | "publish" | "withdraw";
  },
) {
  requireValue(
    typeof actor === "string" && actor && input && input.confirmed === true,
    "Cần xác nhận quyết định rà soát.",
  );
  const row = await record(id);
  const status = input.status as Decision;
  const revision = row.revision ?? 0;
  requireValue(
    input.revision === revision &&
      ((row.status === "review" &&
        (status === "published" || status === "rejected")) ||
        (row.status === "published" && status === "withdrawn") ||
        ((row.status === "withdrawn" || row.status === "rejected") &&
          status === "review")),
    "Trạng thái đã thay đổi. Hãy mở lại văn bản.",
  );
  requireValue(
    typeof input.note === "string" &&
      input.note.trim() &&
      input.note.length <= 1000,
    "Hãy ghi căn cứ hoặc lý do quyết định.",
  );
  const note = input.note.trim();
  const verifying = batch?.mode === "verify";
  const fields: Partial<ReviewRecord> = {
    status: verifying ? "review" : status,
    batch: batch?.id ?? "",
    group: "check",
    reason: "",
  };
  if (batch?.mode === "publish")
    requireValue(
      row.group === "ready" && row.verifiedBy === input.verifiedBy,
      "Kết quả đối chiếu đã thay đổi.",
    );
  if (batch?.mode === "withdraw")
    requireValue(
      row.batch === input.parent,
      "Văn bản không thuộc lần công bố này.",
    );
  if (status === "published") {
    requireValue(
      row.group !== "blocked" &&
        row.sourceCheck?.outcome !== "inactive" &&
        (row.partial || row.sourceCheck?.outcome !== "partial"),
      row.group === "blocked"
        ? "Cần xử lý nguyên nhân cách ly và phân loại lại."
        : "Nguồn chưa xác nhận hiệu lực toàn bộ. Hãy kiểm tra lại trước khi duyệt.",
    );
    const { sourceUrl, effectiveDate, expiryDate, jurisdiction, field } = input;
    requireValue(
      official(sourceUrl),
      "Hãy nhập đường dẫn HTTPS đến văn bản trên cổng thông tin chính thức.",
    );
    const today = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
    requireValue(
      date(effectiveDate) &&
        effectiveDate <= today &&
        (expiryDate == null || (date(expiryDate) && expiryDate >= today)),
      "Ngày hiệu lực không hợp lệ hoặc văn bản chưa có hiệu lực hay đã hết hiệu lực.",
    );
    requireValue(
      typeof jurisdiction === "string" &&
        ["central", "ministry", "local"].includes(jurisdiction) &&
        typeof field === "string" &&
        field.trim() &&
        field.length <= 150,
      "Chọn phạm vi và ghi lĩnh vực.",
    );
    requireValue(
      identity(row) && date(row.issueDate) && row.title.trim(),
      "Thiếu thông tin định danh văn bản.",
    );
    await prepareReview();
    const { rows, health } = await sharedCatalog();
    requireValue(
      health.seedDocuments &&
        !existingKeys(rows).has(sourceUrl) &&
        !existingKeys(rows).has(row.identity),
      "Kho gốc chưa sẵn sàng hoặc văn bản đã có trong kho.",
    );
    Object.assign(fields, {
      sourceUrl,
      effectiveDate,
      expiryDate: expiryDate ?? null,
      jurisdiction,
      field: field.trim(),
    });
    const parts = await original(row);
    requireValue(
      parts.length <= 5000 && parts.every((p) => p.text.trim()),
      "Có đoạn trống hoặc vượt số đoạn cho phép.",
    );
    if (row.partial) {
      const selected = input.articles;
      const available = new Set(parts.map((p) => p.article).filter(Boolean));
      requireValue(
        Array.isArray(selected) &&
          selected.length > 0 &&
          selected.every(
            (a) => typeof a === "string" && a.trim() && available.has(a),
          ),
        "Chọn các điều đã xác minh còn hiệu lực.",
      );
      fields.articles = [...new Set<string>(selected)];
    }
    if (verifying) {
      requireValue(
        !row.partial &&
          input.symbol === row.symbol &&
          input.textHash === row.textHash &&
          input.fullTextVerified === true,
        "Chỉ nhận bản đối chiếu trùng nội dung và đã xác minh toàn văn.",
      );
      fields.verifiedBy = batch.id;
      fields.group = "ready";
      fields.checked = note;
      if (batch.sourceCheck) {
        fields.sourceCheck = batch.sourceCheck;
        fields.reason = batch.sourceCheck.reason;
      }
    } else await stage(row, parts);
  }
  // Only this compare-and-set makes staged chunks eligible. Concurrent
  // reviewers cannot overwrite a decision made since opening the detail.
  const saved = await reviewRecords().findOneAndUpdate(
    { _id: id, status: row.status, revision: revision || { $exists: false } },
    {
      $set: fields,
      $inc: { revision: 1 },
      $push: {
        history: {
          actor,
          at: new Date(),
          status: fields.status!,
          note,
          sourceUrl: fields.sourceUrl ?? row.sourceUrl,
        },
      },
    },
    { returnDocument: "after" },
  );
  requireValue(saved, "Văn bản vừa được xử lý. Hãy tải lại danh sách.");
  if (!batch && (status === "published" || status === "withdrawn")) {
    invalidateCatalog();
    await updatePublishedIndex(id).catch(() =>
      console.warn("[LegalReview] Directory refresh failed", id),
    );
  }
  return summary(saved);
}
