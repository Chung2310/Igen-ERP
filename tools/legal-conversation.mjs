// node --import tsx --max-old-space-size=512 tools/legal-conversation.mjs --out <private directory> --split all
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { gunzipSync } from "node:zlib";
import { parseArgs } from "node:util";
import { buildCases, score, summarize } from "./legal-quality.mjs";
import { clarificationFor } from "../server/modules/legal-reference/services/legal-situation.ts";
import { normalizeLegal, researchIndex } from "../server/modules/legal-reference/services/legal-research.ts";

const hash = data => createHash("sha256").update(data).digest("hex");
const lower = text => text.charAt(0).toLowerCase() + text.slice(1);
const upper = text => text.charAt(0).toUpperCase() + text.slice(1);
const styles = ["story", "unaccented", "typo", "followup", "underspecified"];
const counts = { development: 1600, holdout: 400 };
const stories = [
  "Sáng nay tôi đi làm giấy tờ mà mỗi người hướng dẫn một kiểu.",
  "Bố tôi vừa gọi nhờ tôi tra giúp, ông đọc văn bản mà vẫn chưa hiểu.",
  "Tôi vừa được bên kia gửi cho một loạt giấy tờ, đọc xong vẫn thấy rối.",
  "Hôm qua cả nhà ngồi bàn, người bảo được, người lại nói là không.",
  "Bạn mình gặp một chuyện chưa biết hỏi ai, nhờ mình tìm hiểu giúp.",
  "Chị tôi mới nhận được thông báo mà không biết căn cứ vào đâu.",
  "Tôi đang chuẩn bị cho buổi làm việc ngày mai, còn vướng một việc.",
  "Ở chỗ tôi có hai ý kiến khác nhau nên tôi muốn hỏi cho chắc.",
];
const rewrite = [
  [/^Quyền và nghĩa vụ của (.+)$/u, s => upper(s) + " được làm gì và phải làm gì vậy?"],
  [/^Quyền của (.+)$/u, s => upper(s) + " được hưởng những quyền gì thế?"],
  [/^Nghĩa vụ của (.+)$/u, s => upper(s) + " bắt buộc phải làm những gì?"],
  [/^Trách nhiệm của (.+)$/u, s => upper(s) + " phải đứng ra lo những việc gì?"],
  [/^Thẩm quyền của (.+)$/u, s => upper(s) + " có quyền quyết định những gì?"],
  [/^Thẩm quyền (.+)$/u, s => "Ai được phép " + s + " vậy?"],
  [/^Điều kiện (?:để )?(.+)$/u, s => "Muốn " + s + " thì cần đáp ứng những gì?"],
  [/^Thời hạn (.+)$/u, s => "Cho mình hỏi " + s + " thì được bao lâu?"],
  [/^Hồ sơ (.+)$/u, s => "Muốn " + s + " phải nộp giấy tờ gì vậy?"],
  [/^Thủ tục (.+)$/u, s => "Giờ muốn " + s + " thì mình bắt đầu từ đâu?"],
  [/^Trình tự (.+)$/u, s => "Mình phải qua những bước nào để " + s + "?"],
  [/^Nguyên tắc (.+)$/u, s => "Khi " + s + " thì phải tuân theo những gì?"],
  [/^Các trường hợp (.+)$/u, s => "Khi nào thì " + s + " vậy?"],
  [/^Nội dung (.+)$/u, s => upper(s) + " gồm những phần nào nhỉ?"],
];
function ask(heading) {
  for (const [pattern, render] of rewrite) {
    const match = heading.match(pattern);
    if (match) return { spoken: render(match[1]), reordered: true };
  }
  return { spoken: "Chuyện " + lower(heading) + " thì luật nói sao vậy?", reordered: false };
}

function typo(text) {
  const words = [...text.matchAll(/\p{L}{3,}/gu)].filter(m => m.index > 4);
  const word = words[Math.floor(words.length / 2)] ?? { index: 0 };
  const i = word.index + 1;
  return text.slice(0, i) + text.slice(i + 1);
}

function variants(item) {
  const heading = lower(item.expected.heading);
  const { spoken, reordered } = ask(item.expected.heading);
  const seed = parseInt(item.key.slice(0, 8), 16);
  const story = stories[seed % stories.length];
  const first = ["Tôi đang tìm hiểu về ", "Cho em hỏi chuyện ", "Mình đang vướng ở phần "][seed % 3];
  const next = ["Vụ đó có những quy định nào vậy?", "Vậy mình cần lưu ý những gì?", "Chuyện vừa nói thì luật quy định sao?"][seed % 3];
  const messages = [
    [story + " " + spoken],
    [normalizeLegal("Cho mình hỏi " + heading + " là thế nào nhỉ") + "?"],
    [typo("Mình muốn biết thêm về " + heading + ", bạn giải thích giúp được không?")],
    [first + heading + ".", next],
    ["Em có việc liên quan đến " + heading + ". Như em thì có bị phạt không?"],
  ];
  return styles.map((style, i) => {
    const turns = messages[i];
    const query = turns.length === 1 ? turns[0] : "Câu hỏi trước: " + turns[0] + "\nCâu hỏi tiếp: " + turns[1];
    const expected = style === "underspecified" ? { action: "clarify", missing: "Hành vi cụ thể và hoàn cảnh xảy ra sự việc" } : item.expected;
    return { key: hash(item.key + "|" + style), topic: item.key, family: item.family, domain: item.domain,
      style, wording: reordered ? "reordered" : "template", turns, query, expected };
  });
}

// Preserve the family partitions from the 5k benchmark. Do not use retrieval
// outcomes to decide which cases to include. One topic = five correlated cases.
export function generate(entries, topics) {
  const sets = buildCases(entries, topics);
  const seen = new Set();
  const output = { development: [], holdout: [] };
  for (const [split, size] of Object.entries(counts)) {
    const candidates = sets[split].map(item => ({ item, rewrite: ask(item.expected.heading).reordered }));
    candidates.sort((a,b) => Number(b.rewrite) - Number(a.rewrite) || a.item.key.localeCompare(b.item.key));
    for (const { item } of candidates) {
      const cases = variants(item);
      const keys = cases.map(c => normalizeLegal(c.query));
      if (new Set(keys).size !== styles.length || keys.some(key => seen.has(key))) continue;
      if (cases.some(c => c.query.length > 500)) continue;
      for (const key of keys) seen.add(key);
      output[split].push(...cases);
      if (output[split].length === size * styles.length) break;
    }
    if (output[split].length !== size * styles.length) throw Error("Insufficient unique questions for " + split);
  }
  return output;
}

const jsonl = rows => rows.map(row => JSON.stringify(row)).join("\n") + "\n";
function group(rows, field) {
  return Object.fromEntries([...new Set(rows.map(r => r[field]))].sort().map(key => [key, summarize(rows.filter(r => r[field] === key))]));
}

async function evaluate(items, prefix, candidates, engine) {
  const questions = items.map(({ key, turns, query }) => ({ key, turns, query }));
  const labels = items.map(({ key, topic, family, domain, style, wording, expected }) =>
    ({ key, topic, family, domain, style, wording, expected, reviewStatus: "unreviewed" }));
  const data = jsonl(questions);
  writeFileSync(prefix + ".questions.jsonl", data);
  writeFileSync(prefix + ".labels.jsonl", jsonl(labels));

  const predictions = [];
  const asOf = new Date("2026-07-23T00:00:00.000Z");
  const started = performance.now();
  for (const { key, query } of questions) {
    const before = performance.now();
    const scope = engine.subjectScope(query);
    const foreign = /\b(?:nuoc ngoai|nguoi ngoai quoc|nhap canh|xuat canh|thi thuc|visa)\b/.test(normalizeLegal(query));
    const titles = new Map();
    for (const row of candidates) {
      if (!foreign && /\bnguoi nuoc ngoai\b/.test(row.normalized)) continue;
      if (!scope || scope.test(row.normalized)) titles.set(row.id, row.title);
    }
    const target = engine.naturalTarget(query, candidates, asOf, {});
    const hit = target.articles?.length ? target : await engine.headingTarget(query, new Set(titles.keys()), scope ? undefined : target.ids, titles);
    predictions.push({ key, ids: hit?.ids ?? [], articles: hit?.articles ?? [], ms: performance.now() - before });
  }
  const elapsedMs = Math.round(performance.now() - started);
  writeFileSync(prefix + ".predictions.jsonl", jsonl(predictions));
  const answered = [], incomplete = [];
  for (const [index, label] of labels.entries()) {
    const prediction = predictions[index];
    if (label.expected.action === "clarify") {
      incomplete.push({ ...prediction, clarified: !!clarificationFor(questions[index].query) });
      continue;
    }
    const { domain, style, wording } = label;
    answered.push({ domain, style, wording, ms: prediction.ms, ...score(label.expected, prediction) });
  }
  return {
    questionsHash: hash(data), labelsHash: hash(jsonl(labels)), questions: questions.length, elapsedMs,
    topics: new Set(labels.map(label => label.topic)).size,
    families: new Set(labels.map(label => label.family)).size,
    documents: new Set(items.filter(c => c.expected.id).map(c => c.expected.id)).size,
    retrieval: summarize(answered), byStyle: group(answered, "style"), byDomain: group(answered, "domain"),
    byStoryWording: group(answered.filter(row => row.style === "story"), "wording"),
    underspecified: { n: incomplete.length, returnedDocument: incomplete.filter(p => p.ids.length).length,
      noDocument: incomplete.filter(p => !p.ids.length).length, askedBeforeRetrieval: incomplete.filter(p => p.clarified).length, clarificationAccuracy: null },
  };
}

export async function run(engine) {
  const { values: { out, split } } = parseArgs({ options: {
    out: { type: "string" }, split: { type: "string", default: "development" },
  } });
  if (!out || !["development", "holdout", "all"].includes(split)) throw Error("Expected --out <private directory> [--split development|holdout|all]");
  process.env.LEGAL_SEMANTIC_SEARCH = "false";
  process.env.LEGAL_VECTOR_SEARCH = "false";
  const { entries } = JSON.parse(gunzipSync(readFileSync("server/assets/legal/catalog-20260723.json.gz")));
  const { topics } = await researchIndex();
  const rows = generate(entries, topics);
  const candidates = entries.filter(row => row.status === "effective" && row.effectiveDate && row.effectiveDate <= "2026-07-23"
    && /\/QH\d+$/i.test(row.symbol)).map(row => ({ ...row, normalized: normalizeLegal(row.title) }));
  mkdirSync(out, { recursive: true });
  const dir = mkdtempSync(join(out, "conversation-"));
  const report = {
    source: "Vietnamese Legal Documents, Thịnh Ngô, CC BY 4.0, 23/07/2026, https://huggingface.co/datasets/th1nhng0/vietnamese-legal-documents",
    method: "Unreviewed synthetic variants of indexed headings. Offline naturalTarget and headingTarget on QH candidates only. No database or model. A document hit does not prove an answer or clarification was correct.",
    engineHash: hash([engine.headingTarget, engine.subjectScope, engine.naturalTarget].map(fn => fn.toString()).join("\n")),
    candidates: candidates.length, splits: {},
  };
  console.log(dir);
  for (const name of split === "all" ? Object.keys(counts) : [split]) {
    const stats = await evaluate(rows[name], join(dir, name), candidates, engine);
    report.splits[name] = stats;
    console.log(name, stats.questionsHash, stats.questions, stats.retrieval.counts, stats.underspecified, stats.elapsedMs);
    writeFileSync(join(dir, "report.json"), JSON.stringify(report, null, 2) + "\n");
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const { headingTarget, subjectScope } = await import("../server/modules/legal-reference/services/legal-research.ts");
  const { naturalTarget } = await import("../server/modules/legal-reference/services/legal-natural.ts");
  await run({ headingTarget, subjectScope, naturalTarget });
}
