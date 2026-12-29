// node --import tsx tools/legal-quality.mjs --out <private directory>
// Article targeting only. Never treat generated targets as reviewed legal advice.
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { gunzipSync } from "node:zlib";
import { parseArgs } from "node:util";
import { headingTarget, normalizeLegal, researchIndex, subjectScope } from "../server/modules/legal-reference/services/legal-research.ts";
import { parseReference, resolveReference } from "../server/modules/legal-reference/services/legal-target.ts";

const SNAPSHOT = "2026-07-23";
const SOURCE = "Vietnamese Legal Documents, Thịnh Ngô, CC BY 4.0, https://huggingface.co/datasets/th1nhng0/vietnamese-legal-documents";
const sha = data => createHash("sha256").update(data).digest("hex");
const seed = key => sha("quality-20260723-v1|" + key);
const sizes = { development: 4000, holdout: 1000 };
const modes = Object.keys(sizes);

// A document is assigned once, by title. Domains are for reporting only.
// No gold category, symbol or document ID is supplied to headingTarget.
const domains = [
  ["lao_dong_bao_hiem", /lao động|việc làm|viên chức|công chức|bảo hiểm xã hội|bảo hiểm y tế/],
  ["dat_dai_xay_dung", /đất đai|xây dựng|nhà ở|quy hoạch|đo đạc/],
  ["hon_nhan_gia_dinh", /hôn nhân|gia đình|nuôi con nuôi/],
  ["dan_su", /dân sự|công chứng|bồi thường|đấu giá tài sản/],
  ["thue_ke_toan", /thuế|kiểm toán|kế toán|ngân sách/],
  ["doanh_nghiep_dau_tu", /doanh nghiệp|đầu tư|phá sản|hợp tác xã/],
  ["hinh_su", /hình sự|đặc xá|tạm giữ|ma túy|mua bán người|dẫn độ|điều tra/],
  ["giao_thong", /giao thông|đường bộ|hàng không/],
  ["cu_tru_ho_tich", /cư trú|hộ tịch|căn cước|quốc tịch|xuất cảnh|nhập cảnh/],
  ["thuong_mai", /thương mại|ngoại thương|cạnh tranh|tiêu dùng|công cụ chuyển nhượng/],
  ["giao_duc_y_te", /giáo dục|khám bệnh|chữa bệnh|phòng bệnh|hiến, lấy|dân số|thư viện|chữ thập đỏ/],
  ["hanh_chinh", /khiếu nại|thanh tra|tiếp công dân|chính quyền|thi đua|lưu trữ|trưng cầu ý dân|giám sát/],
  ["cong_nghe_du_lieu", /dữ liệu|giao dịch điện tử|an ninh mạng|công nghệ|bưu chính/],
];

const domainOf = title => domains.find(([, pattern]) => pattern.test(title.toLowerCase()))?.[0] ?? "khac";
const generic = /^(dieu khoan|hieu luc|pham vi dieu chinh|doi tuong ap dung|cac hanh vi bi nghiem cam$|giai thich tu ngu|sua doi|quy dinh chuyen tiep|quy dinh chi tiet|bo sung|bai bo|trach nhiem thi hanh|quy dinh chung|nguyen tac chung)/;
const sentence = / (?=(?:Nhà nước|Việc|Cơ quan|Công dân|Người|Chủ tịch|Chính phủ|Cá nhân|Các|Tổ chức|Theo|Luật|Sau|Bên|Trong|Những|Tại|Khi|Đối với|Nghiêm cấm|Nếu|Không|Mọi|Quyết định) )/u;

// Some 120-character index entries include the first sentence or end mid-word.
export function cleanHeading(raw) {
  let title = raw.trim();
  const body = title.match(sentence);
  if (body && !/ (?:của|tại|do|cho|với|và|theo|về|hoặc|các|trong|đến|từ) \p{Lu}/u.test(title)) {
    title = title.slice(0, body.index);
  }
  if (title.length < 9 || title.length >= 119 || generic.test(normalizeLegal(title))) return;
  if (/[;:…\d]|quy định tại|theo quy định/iu.test(title)) return;
  if (/(?:^|\s)(?:của|với|theo|mà|cho|được|trên|trong|và|quy định|Thường trực|Tư lệnh|giữa|từ|các|là|còn|nào|đối|về|hoặc)$|[,;”]$/iu.test(title)) return;
  if (/(?:\s|^)(?:là|nếu|thì|bao gồm|có nghĩa vụ|có trách nhiệm|có quyền|phải|[bcdfghklmnpqrstvxyzđ])\s/iu.test(title)) return;
  return title;
}

const lower = s => s.slice(0, 1).toLowerCase() + s.slice(1);
const upper = s => s.slice(0, 1).toUpperCase() + s.slice(1);
const prompts = [
  s => "Tôi muốn tìm hiểu về " + lower(s) + ", nên xem quy định nào?",
  s => "Luật quy định thế nào về " + lower(s) + "?",
  s => "Tôi cần lưu ý gì về " + lower(s) + "?",
  s => "Cho mình hỏi về " + lower(s) + " được không?",
  s => s + " được quy định ở đâu?",
  s => "Có thể giải thích giúp tôi về " + lower(s) + " không?",
  s => "Tôi tìm quy định về " + lower(s) + " ở đâu?",
  s => "Văn bản nào có quy định về " + lower(s) + "?",
  s => "Căn cứ pháp lý về " + lower(s) + " là gì?",
  s => s + " được pháp luật quy định ra sao?",
];
const transformations = [
  [/^Quyền và nghĩa vụ của (.+)$/u, s => upper(s) + " có những quyền gì và phải thực hiện nghĩa vụ gì?"],
  [/^Quyền của (.+)$/u, s => upper(s) + " có những quyền gì?"],
  [/^Nghĩa vụ của (.+)$/u, s => upper(s) + " phải thực hiện các nghĩa vụ nào?"],
  [/^Trách nhiệm của (.+)$/u, s => upper(s) + " phải chịu trách nhiệm gì?"],
  [/^Thẩm quyền của (.+)$/u, s => upper(s) + " có thẩm quyền đến đâu?"],
  [/^Thẩm quyền (.+)$/u, s => "Ai có quyền " + s + "?"],
  [/^Thời hạn (.+)$/u, s => "Thời hạn để " + s + " là bao lâu?"],
  [/^Điều kiện (.+)$/u, s => "Muốn " + s + " thì phải đáp ứng điều kiện gì?"],
  [/^Hồ sơ (.+)$/u, s => "Để " + s + ", tôi cần chuẩn bị những giấy tờ nào?"],
  [/^Thủ tục (.+)$/u, s => "Nếu muốn " + s + " thì tôi phải làm thủ tục thế nào?"],
  [/^Trình tự (.+)$/u, s => "Cần thực hiện các bước nào để " + s + "?"],
  [/^Nguyên tắc (.+)$/u, s => "Khi " + s + " thì phải tuân theo nguyên tắc nào?"],
  [/^Các trường hợp (.+)$/u, s => "Khi nào thì " + s + "?"],
  [/^Các hành vi bị nghiêm cấm trong (.+)$/u, s => "Khi " + s + " thì những hành vi nào bị cấm?"],
];

export function makeQuestion(heading, key) {
  const roll = Number.parseInt(seed("form|" + key).slice(0, 8), 16);
  let query = prompts[roll % prompts.length](heading);
  let wording = "template";
  for (const [pattern, render] of transformations) {
    const subject = heading.match(pattern)?.[1];
    if (!subject) continue;
    query = render(subject);
    wording = "reordered";
    break;
  }
  const style = roll % 11;
  let noise = "standard";
  if (style < 2) {
    query = normalizeLegal(query) + "?";
    noise = "unaccented";
  } else if (style === 2) {
    // One dropped keystroke. Avoid modifying dates or identifiers.
    const token = [...query.matchAll(/\p{L}{5,}/gu)].at(-1);
    if (token) {
      const at = token.index + 2;
      query = query.slice(0, at) + query.slice(at + 1);
      noise = "typo";
    }
  }
  return { query, wording, noise };
}

const familyOf = title => normalizeLegal(title).replace(/ (?:so )?\d+ \d{4} qh\d+$/, "").replace(/ (?:nam )?\d{4}$/, "");
const eligible = row => row.status === "effective" && row.effectiveDate && row.effectiveDate <= SNAPSHOT && /\/QH\d+$/i.test(row.symbol);

// Keep the documents used by the original hand-tuned examples out of the reserved split.
const priorExamples = new Set([
  "95942", "36870", "185659", "146648", "46746", "161263", "27325", "165913", "136042",
  "167755", "187043", "186600", "166269", "179252", "172799", "170620", "d55c5d20-60c5-11f1-a900-9784efb0f1fb",
]);

export function buildCases(rows, topics) {
  const docs = new Map(rows.map(row => [row.id, row]));
  const pool = [];
  const headingCounts = new Map();
  for (const [id, article, raw] of topics) {
    const row = docs.get(id);
    if (!row || !eligible(row) || !/^Điều \d+[a-z]?$/iu.test(article)) continue;
    const heading = cleanHeading(raw);
    if (!heading) continue;
    const normalized = normalizeLegal(heading);
    headingCounts.set(normalized, (headingCounts.get(normalized) ?? 0) + 1);
    const key = seed(id + "|" + article);
    const expected = { id, symbol: row.symbol, title: row.title, article, heading, sourceUrl: row.sourceUrl };
    pool.push({
      key, ...makeQuestion(heading, key), expected,
      domain: domainOf(row.title), family: familyOf(row.title), normalized,
    });
  }

  const compare = (a, b) => a.key.localeCompare(b.key);
  const queries = new Set();
  const families = new Map();
  for (const item of pool.sort(compare)) {
    if (headingCounts.get(item.normalized) !== 1) continue;
    const query = normalizeLegal(item.query);
    if (queries.has(query)) continue;
    queries.add(query);
    const group = families.get(item.family) ?? [];
    group.push(item);
    families.set(item.family, group);
  }
  const groups = [...families].map(([family, items]) => ({ key: seed("family|" + family), items })).sort(compare);
  const result = { development: [], holdout: [] };
  for (const { items } of groups) {
    const reserved = result.holdout.length < sizes.holdout && !items.some(item => priorExamples.has(item.expected.id));
    result[reserved ? "holdout" : "development"].push(...items);
  }
  for (const split of modes) {
    if (result[split].length < sizes[split]) throw Error("Insufficient distinct article targets for " + split);
    result[split] = result[split].sort(compare).slice(0, sizes[split]);
  }
  return result;
}

export function attachExcerpts(root, cases) {
  const bytes = readFileSync(join(root, "manifest.json"));
  if (sha(bytes) !== "a0ee93e5b2aacf71a518e8127f503208d21996643a204657a85a89bc72775fbc") {
    throw Error("Unexpected legal manifest");
  }
  const manifest = JSON.parse(bytes);
  const read = file => {
    const data = readFileSync(join(root, file));
    if (sha(data) !== manifest[file].sha256) throw Error(file);
    return data;
  };
  const needed = new Map();
  for (const { expected } of cases) {
    const labels = needed.get(expected.id) ?? [];
    labels.push(expected);
    needed.set(expected.id, labels);
  }
  const shards = new Map();
  for (const line of read("selection.jsonl").toString().trim().split("\n")) {
    const [id, p, i, state] = JSON.parse(line);
    if (state !== "current" || !needed.has(id)) continue;
    const selection = shards.get(p) ?? [];
    selection.push([id, i]);
    shards.set(p, selection);
  }
  for (const [p, selection] of shards) {
    const file = "rag/" + String(p).padStart(3, "0") + ".jsonl.gz";
    const lines = gunzipSync(read(file)).toString().split("\n");
    for (const [id, i] of selection) {
      const doc = JSON.parse(lines[i - 1]);
      for (const label of needed.get(id)) {
        if (doc.id !== id || doc.sourceUrl !== label.sourceUrl || doc.symbol !== label.symbol) throw Error(id);
        const parts = doc.chunks.filter(part => part.article === label.article);
        if (!parts[0]?.text.trim().startsWith(label.heading)) throw Error(id + " " + label.article);
        const part = parts.find(part => part.text.trim() !== label.heading) ?? parts[0];
        label.evidence = {
          file, line: i, clause: part.clause, point: part.point, excerpt: part.text.slice(0, 400),
          truncated: part.text.length > 400, articleChunks: parts.length,
        };
      }
      needed.delete(id);
    }
  }
  if (needed.size) throw Error("Missing documents in ZIP");
}

export function score(expected, prediction) {
  const correct = prediction.ids[0] === expected.id;
  const index = correct ? prediction.articles.indexOf(expected.article) : -1;
  return {
    noMatch: !prediction.ids.length,
    documentTop1: correct,
    articleTop1: index === 0,
    articleTop3: index >= 0 && index < 3,
  };
}

export function summarize(results) {
  const counts = { noMatch: 0, documentTop1: 0, articleTop1: 0, articleTop3: 0 };
  for (const row of results) {
    for (const metric of Object.keys(counts)) counts[metric] += Number(row[metric]);
  }
  const times = results.map(row => row.ms).sort((a, b) => a - b);
  const percentile = p => Number(times[Math.ceil(times.length * p) - 1].toFixed(3));
  const percent = Object.fromEntries(Object.entries(counts).map(([k, v]) => [k, Number((100 * v / results.length).toFixed(2))]));
  return { n: results.length, counts, percent, p50ms: percentile(0.5), p95ms: percentile(0.95) };
}

const group = (results, field) => Object.fromEntries(
  [...new Set(results.map(row => row[field]))].sort().map(k => [k, summarize(results.filter(row => row[field] === k))]),
);

function metadataCoverage(rows) {
  let correct = 0;
  const failed = [];
  for (const row of rows) {
    const query = "Văn bản tại " + row.sourceUrl + " quy định nội dung gì?";
    const { ids } = resolveReference(parseReference(query), rows);
    if (ids?.length === 1 && ids[0] === row.id) correct++;
    else failed.push(row.id);
  }
  return { documents: rows.length, correct, failed };
}

function writeLines(file, rows) {
  const data = rows.map(row => JSON.stringify(row)).join("\n") + "\n";
  writeFileSync(file, data);
  return sha(data);
}

async function evaluate(prefix, cases, docs) {
  const questions = cases.map(({ key, query }) => ({ key, query, asOf: SNAPSHOT }));
  const questionsHash = writeLines(prefix + ".questions.jsonl", questions);
  const labelsHash = writeLines(prefix + ".labels.jsonl", cases.map(({ key, domain, wording, noise, expected }) =>
    ({ key, domain, wording, noise, expected, reviewStatus: "unreviewed" })));
  const predictions = [];
  const start = performance.now();
  for (const { key, query } of questions) {
    const before = performance.now();
    const scope = subjectScope(query);
    const foreign = /\b(?:nuoc ngoai|nguoi ngoai quoc|nhap canh|xuat canh|thi thuc|visa)\b/.test(normalizeLegal(query));
    const titles = new Map();
    for (const { id, title, normalized } of docs) {
      if (!foreign && /\bnguoi nuoc ngoai\b/.test(normalized)) continue;
      if (!scope || scope.test(normalized)) titles.set(id, title);
    }
    const hit = await headingTarget(query, new Set(titles.keys()), undefined, titles);
    predictions.push({ key, ids: hit?.ids ?? [], articles: hit?.articles ?? [], ms: performance.now() - before });
  }
  const elapsedMs = Math.round(performance.now() - start);
  writeLines(prefix + ".predictions.jsonl", predictions);
  const results = cases.map(({ domain, noise, wording, expected }, i) => ({
    domain, noise, wording, ms: predictions[i].ms, ...score(expected, predictions[i]),
  }));
  return {
    questionsHash, labelsHash, elapsedMs, documents: new Set(cases.map(item => item.expected.id)).size,
    families: new Set(cases.map(item => item.family)).size,
    ...summarize(results), byDomain: group(results, "domain"), byNoise: group(results, "noise"), byWording: group(results, "wording"),
  };
}

async function main() {
  const { values: { out, zip, split } } = parseArgs({ options: {
    out: { type: "string" }, split: { type: "string", default: "development" }, zip: { type: "string" },
  } });
  if (!out || ![...modes, "all"].includes(split)) throw Error("Expected --out <private directory> [--split development|holdout|all] [--zip <extracted directory>]");
  process.env.LEGAL_SEMANTIC_SEARCH = "false";
  const file = name => readFileSync("server/assets/legal/" + name + "-20260723.json.gz");
  const catalog = file("catalog");
  const { entries } = JSON.parse(gunzipSync(catalog));
  const { topics } = await researchIndex();
  const cases = buildCases(entries, topics);
  const selected = split === "all" ? modes : [split];
  const docs = entries.filter(eligible).map(({ id, title }) => ({ id, title, normalized: normalizeLegal(title) }));
  const report = {
    source: SOURCE, license: "https://creativecommons.org/licenses/by/4.0/", snapshot: SNAPSHOT, generator: "quality-20260723-v1",
    evaluation: "Lexical headingTarget only. Synthetic questions derived from indexed headings. No legal review, database or generated answers.",
    catalogHash: sha(catalog), researchHash: sha(file("research")), headingCount: topics.length,
    candidateDocuments: docs.length, excerpts: !!zip, metadataByUrl: metadataCoverage(entries), splits: {},
  };
  mkdirSync(out, { recursive: true });
  const dir = mkdtempSync(join(out, "quality-"));
  console.log(dir, "URL", report.metadataByUrl.correct, "/", entries.length);
  if (zip) attachExcerpts(zip, selected.flatMap(name => cases[name]));
  for (const name of selected) {
    const stats = await evaluate(join(dir, name), cases[name], docs);
    report.splits[name] = stats;
    console.log(name, stats.n, stats.counts, stats.p50ms, stats.p95ms, stats.elapsedMs);
  }
  report.peakRssKiB = process.resourceUsage().maxRSS;
  writeFileSync(join(dir, "report.json"), JSON.stringify(report, null, 2) + "\n");
  if (report.metadataByUrl.failed.length || entries.length !== 53204) process.exitCode = 1;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) await main();
