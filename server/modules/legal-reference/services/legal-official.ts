import { symbolKey, validPublicId } from "./legal-vbpl-lookup";
import { setTimeout as sleep } from "node:timers/promises";
import type { ReviewRecord } from "./legal-approved";
import { date, original } from "./legal-review";
import {
  extractLegalText,
  splitLegalStructure,
} from "./legal-reference.service";

const portal = "https://vanban.chinhphu.vn/";
export const ministry = "https://vbpl-bientap-gateway.moj.gov.vn/api/qtdc/public/doc/";
export class SourceUnavailable extends Error {
  constructor(
    message: string,
    readonly retryMs = 0,
  ) {
    super(message);
  }
}
const unavailable = () =>
  new SourceUnavailable(
    "Nguồn chính thức chưa phản hồi đúng định dạng. Hãy tiếp tục sau.",
  );
const clean = (value: unknown) =>
  typeof value === "string"
    ? value.normalize("NFC").replace(/\s+/g, " ").trim()
    : "";
const key = (v: unknown) => clean(v).toUpperCase().replace(/\s/g, "");
function day(s: unknown) {
  const value = clean(s);
  const d = /^\d{4}-\d{2}-\d{2}(?:T00:00:00(?:\.0+)?)?$/.test(value)
    ? value.slice(0, 10)
    : value.split(/[/-]/).reverse().join("-");
  return date(d) ? d : undefined;
}
export const central = [
  "Chính phủ",
  "Thủ tướng Chính phủ",
  "Văn phòng Chính phủ",
  "Quốc hội",
  "Ủy ban thường vụ Quốc hội",
  "Chủ tịch nước",
];
function level(agency: string) {
  if (central.some((a) => key(a) === key(agency))) return "central";
  if (/^(Bộ |Ngân hàng Nhà nước Việt Nam$)/i.test(agency)) return "ministry";
  if (/^(UBND |HĐND |Ủy ban nhân dân |Hội đồng nhân dân )/i.test(agency))
    return "local";
}
type Result = {
  outcome: "unmatched" | "source" | "inactive" | "partial" | "verified";
  reason: string;
  sourceUrl?: string;
  effectiveDate?: string;
  expiryDate?: string | null;
  field?: string;
  jurisdiction?: string;
};
type Read = (url: string, form?: URLSearchParams) => Promise<string>;
export async function request(url: string, form?: URLSearchParams, signal?:AbortSignal) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, {
        redirect: "error",
        signal: signal ?? AbortSignal.timeout(12000),
        ...(form ? { method: "POST", body: form } : {}),
      });
      if (!res.ok || !res.body) {
        await res.body?.cancel();
        if (res.status === 429) {
          const header = res.headers.get("retry-after") || "";
          const wait = /^\d+$/.test(header)
            ? Number(header) * 1000
            : Date.parse(header) - Date.now();
          throw new SourceUnavailable(
            "Nguồn đang giới hạn lượt tra cứu. Hãy tiếp tục sau.",
            Number.isFinite(wait) ? Math.max(60000, wait) : 60000,
          );
        }
        if (res.status < 500) throw unavailable();
        throw Error("temporary");
      }
      const reader = res.body.getReader();
      const parts: Buffer[] = [];
      let size = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > 6 * 1024 * 1024) {
          await reader.cancel();
          throw unavailable();
        }
        parts.push(Buffer.from(value));
      }
      return Buffer.concat(parts).toString("utf8");
    } catch (e) {
      if (e instanceof SourceUnavailable) throw e;
      if (attempt || signal) throw unavailable();
      await sleep(1500);
    }
  }
  throw unavailable();
}
const missing = (reason: string): Result => ({ outcome: "unmatched", reason });
function searchForm(html: string, row: Pick<ReviewRecord,"symbol"|"issueDate">) {
  const prefix = html.match(/name="([\w$]+\$)txtSearchKeyword"/)?.[1];
  if (!prefix) throw unavailable();
  const params = new URLSearchParams();
  for (const [tag] of html.matchAll(/<input\b[^>]*type="hidden"[^>]*>/gi)) {
    const name = tag.match(/name="([^"]+)"/)?.[1];
    if (name) params.set(name, tag.match(/value="([^"]*)"/)?.[1] ?? "");
  }
  for (const [, name, options] of html.matchAll(
    /<select name="([^"]+)"[^>]*>([\s\S]*?)<\/select>/gi,
  )) {
    const value = (options.match(/<option[^>]*selected[^>]*>/i) ??
      options.match(/<option[^>]*>/i))?.[0].match(/value="([^"]*)"/)?.[1];
    if (value != null) params.set(name, value);
  }
  params.set(prefix + "drdDocYear", row.issueDate.slice(0, 4));
  params.set(prefix + "txtSearchKeyword", row.symbol);
  params.set(prefix + "btnSearch", "Tìm kiếm");
  return params;
}
async function lookupPortal(row: ReviewRecord, read: Read): Promise<Result> {
  const form = searchForm(await read(portal), row);
  const results = await read(portal, form);
  if (!results.includes("txtSearchKeyword")) throw unavailable();
  const ids = new Set<string>();
  for (const [, id, symbol, issued] of results.matchAll(
    /href=['"]\/\?pageid=27160&(?:amp;)?docid=(\d{1,15})['"][^>]*>\s*<span class="code">([^<]+)<\/span>\s*<span class="issue-v2">([^<]+)/gi,
  )) {
    if (symbolKey(symbol) === symbolKey(row.symbol) && day(issued) === row.issueDate)
      ids.add(id);
  }
  if (ids.size !== 1)
    return missing(
      ids.size
        ? "Nhiều văn bản trùng số hiệu và ngày ban hành."
        : "Chưa khớp số hiệu và ngày ban hành trên Cổng Chính phủ.",
    );
  const sourceUrl = portal + "?pageid=27160&docid=" + [...ids][0];
  const detail = await read(sourceUrl);
  const fields = new Map<string, string>();
  for (const [, label, value] of detail.matchAll(
    /<td class="col1"[^>]*>([^<]+)<\/td>\s*<td[^>]*>([^<]+)<\/td>/gi,
  ))
    fields.set(clean(label), clean(value));
  if (!fields.has("Số ký hiệu")) throw unavailable();
  if (
    symbolKey(fields.get("Số ký hiệu")) !== symbolKey(row.symbol) ||
    day(fields.get("Ngày ban hành")) !== row.issueDate ||
    key(fields.get("Cơ quan ban hành")) !== key(row.issuingAuthority)
  )
    return missing(
      "Thông tin trên trang chi tiết không khớp số hiệu, ngày hoặc cơ quan.",
    );
  return {
    outcome: "source",
    sourceUrl,
    effectiveDate: day(fields.get("Ngày có hiệu lực")),
    jurisdiction: level(row.issuingAuthority),
    reason:
      "Khớp số hiệu, ngày và cơ quan trên Cổng Chính phủ. Cần kiểm tra toàn văn, sửa đổi và hiệu lực hiện tại.",
  };
}
export async function verifySource(
  row: ReviewRecord,
  officialId?: string,
  read: Read = request,
  load = original,
): Promise<Result> {
  if (
    !date(row.issueDate) ||
    !row.symbol.trim() ||
    row.symbol.length > 100 ||
    !row.issuingAuthority.trim()
  )
    return missing("Thiếu số hiệu, ngày hoặc cơ quan hợp lệ.");
  const id = row.partial ? row._id.split(":")[1] : officialId;
  if (!id) return lookupPortal(row, read);
  if (!validPublicId.test(id)) return missing("Mã VBPL không hợp lệ.");
  const sourceUrl = ministry + id;
  let payload;
  try {
    payload = JSON.parse(await read(sourceUrl));
  } catch (e) {
    if (e instanceof SourceUnavailable) throw e;
    throw unavailable();
  }
  const doc = payload?.data;
  if (
    payload?.success !== true ||
    !doc ||
    String(doc.id) !== id ||
    doc.status !== "Publish" ||
    doc.lang !== "vi"
  )
    return missing("Nguồn chưa có văn bản công khai tương ứng.");
  if (
    symbolKey(doc.docNum) !== symbolKey(row.symbol) ||
    day(doc.issueDate) !== row.issueDate ||
    key(doc.agencyName) !== key(row.issuingAuthority)
  )
    return missing("Mã VBPL không khớp số hiệu, ngày hoặc cơ quan ban hành.");
  const effectiveDate = day(doc.effFrom);
  const expiryDate = day(doc.effTo);
  const field =
    clean(doc.documentMajors?.[0]?.name) ||
    clean(doc.documentFields?.[0]?.name);
  const jurisdiction = level(row.issuingAuthority);
  const meta = {
    sourceUrl,
    effectiveDate,
    expiryDate: expiryDate ?? null,
    field,
    jurisdiction,
  };
  const label = clean(doc.effStatus?.name);
  const today = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
  if (
    /^(Hết hiệu lực toàn bộ|Bị bãi bỏ|Chưa có hiệu lực)$/i.test(label) ||
    (expiryDate && expiryDate <= today) ||
    (effectiveDate && effectiveDate > today)
  )
    return {
      ...meta,
      outcome: "inactive",
      reason:
        "VBPL · " +
        (label || "Ngoài thời gian hiệu lực") +
        ". Cần kiểm tra lại trước khi dùng.",
    };
  if (row.partial || doc.effStatus?.code === "HHL1P" || /một phần/i.test(label))
    return {
      ...meta,
      outcome: "partial",
      reason:
        "VBPL · " +
        (label || "Cần đối chiếu") +
        " · chỉ rà soát từng điều, không duyệt cả văn bản.",
    };
  const hold = (reason: string): Result => ({
    ...meta,
    outcome: "source",
    reason,
  });
  if (
    doc.effStatus?.code !== "CHL" ||
    label !== "Còn hiệu lực" ||
    !effectiveDate ||
    effectiveDate < row.issueDate ||
    (doc.effTo && !expiryDate) ||
    !jurisdiction ||
    !field ||
    field === "Chưa phân loại" ||
    doc.docGroup !== "VBQPPL" ||
    doc.isConsolidatedDocument ||
    doc.hasClauseRelation ||
    doc.documentIssues?.length !== 1 ||
    key(doc.documentIssues[0].agencyName) !== key(row.issuingAuthority)
  )
    return hold(
      "Khớp nguồn VBPL. Cần đối chiếu hiệu lực, quan hệ sửa đổi hoặc phạm vi.",
    );
  const html = doc.documentContent?.content;
  if (
    !doc.hasContent ||
    String(doc.documentContent?.id) !== id ||
    typeof html !== "string" ||
    !html.trim()
  )
    return hold("Nguồn chưa có toàn văn HTML để đối chiếu.");
  let parsed;
  try {
    parsed = splitLegalStructure(
      await extractLegalText(Buffer.from(html), "official.html"),
    );
  } catch {
    return hold("Không đọc được toàn văn chính thức.");
  }
  const parts = await load(row);
  if (
    !parsed.length ||
    parts.length !== parsed.length ||
    !parts.every(
      (p, i) =>
        p.article &&
        (["article", "chapter", "clause", "point", "text"] as const).every(
          (k) => clean(p[k]) === clean(parsed[i][k]),
        ),
    )
  )
    return hold("Nội dung hoặc cấu trúc điều khoản khác bản chính thức.");
  return {
    ...meta,
    outcome: "verified",
    reason:
      "VBPL xác nhận còn hiệu lực. Khớp số hiệu, ngày, cơ quan và toàn bộ các đoạn điều khoản.",
  };
}

// The search keyword comes exclusively from a published catalogue title.
// Search results are pointers, never proof of applicability or approval.
export async function portalReferences(title:string, asOf:string, read?:Read) {
  const name = title.replace(/\s+(?:số\s+)?\d+\/\d{4}\/QH\d+$/iu,"").trim();
  if (!/^(?:Bộ )?Luật [\p{L}\p{M} ,()-]{3,110}$/iu.test(name) || !date(asOf)) return [];
  const signal = AbortSignal.timeout(5500);
  const lookup:Read = read ?? ((url,form)=>request(url,form,signal));
  const form = searchForm(await lookup(portal), {symbol:name,issueDate:asOf});
  const html = await lookup(portal,form);
  const refs:{symbol:string;issueDate:string}[]=[];
  for(const [,symbol,issued] of html.matchAll(
    /href=['"]\/\?pageid=27160&(?:amp;)?docid=\d{1,15}['"][^>]*>\s*<span class="code">([^<]+)<\/span>\s*<span class="issue-v2">([^<]+)/gi,
  )) {
    const issueDate=day(issued);
    if (issueDate && issueDate<=asOf && issueDate.slice(0,4)===asOf.slice(0,4) && clean(symbol).length<=100)
      refs.push({symbol:clean(symbol),issueDate});
    if (refs.length===15) break;
  }
  return refs;
}
