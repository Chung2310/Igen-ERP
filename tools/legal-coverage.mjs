// node --import tsx tools/legal-coverage.mjs <audit directory>
// node --import tsx --max-old-space-size=384 tools/legal-coverage.mjs --zip <extracted ZIP> --out <private directory>
import { normalizeSymbol, parseReference, resolveReference } from "../server/modules/legal-reference/services/legal-target.ts";
import { createHash } from "node:crypto";
import { createInterface } from "node:readline";
import { createReadStream, createWriteStream, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { once } from "node:events";
import { finished } from "node:stream/promises";
import { gunzipSync } from "node:zlib";
import { join } from "node:path";
import { parseArgs } from "node:util";

const rows = JSON.parse(gunzipSync(readFileSync("server/assets/legal/catalog-20260723.json.gz"))).entries;
const seen = new Set(), failures = [];
function resolve(query) {
  return resolveReference(parseReference(query), rows, query, {});
}

async function checkAudit(dir) {
  const input = createReadStream(join(dir, "questions.jsonl"), "utf8");
  for await (const line of createInterface({ input, crlfDelay: Infinity })) {
    if (!line.trim()) continue;
    const item = JSON.parse(line);
    const target = resolve(item.query);
    if (seen.has(item.id) || item.query.length > 500 || target.ids?.length !== 1 || target.ids[0] !== item.id
      || (item.article && !target.articles?.includes(item.article))) failures.push(item);
    seen.add(item.id);
  }
  writeFileSync(join(dir, "failed.json"), JSON.stringify(failures));
  console.log({ documents: seen.size, missing: rows.filter(r => !seen.has(r.id)).length, failures: failures.length });
  if (failures.length || seen.size !== rows.length) process.exitCode = 1;
}

const sha = data => createHash("sha256").update(data).digest("hex");
function archive(root) {
  const raw = readFileSync(join(root, "manifest.json"));
  if (sha(raw) !== "a0ee93e5b2aacf71a518e8127f503208d21996643a204657a85a89bc72775fbc") throw Error("Unexpected legal manifest");
  const manifest = JSON.parse(raw);
  return file => {
    const data = readFileSync(join(root, file));
    if (sha(data) !== manifest[file].sha256) throw Error(file);
    return data;
  };
}

function groupSizes(key) {
  const groups = new Map();
  for (const row of rows) groups.set(key(row), (groups.get(key(row)) ?? 0) + 1);
  return groups;
}

// Select the input using catalog metadata, before running the resolver.
// A wrong prediction must remain a failure, never become a URL retry.
function questionFactory() {
  const fold = title => title.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d").trim();
  const titles = groupSizes(row => fold(row.title));
  const symbols = groupSizes(row => normalizeSymbol(row.symbol));
  const dated = groupSizes(row => fold(row.title) + "|" + row.issueDate);
  return (row, article) => {
    const ask = ref => article ? article + " của văn bản " + ref + " quy định gì?" : "Văn bản " + ref + " có nội dung gì?";
    const title = "“" + row.title + "”";
    const key = fold(row.title);
    const ambiguous = titles.get(key) > 1;
    if (!ambiguous && ask(title).length <= 500) return { mode: "title", query: ask(title) };
    if (row.issueDate && dated.get(key + "|" + row.issueDate) === 1) {
      const datedTitle = title + " ban hành ngày " + row.issueDate.split("-").reverse().join("/");
      if (ask(datedTitle).length <= 500) return { mode: "titleDate", query: ask(datedTitle) };
    }
    const symbol = normalizeSymbol(row.symbol);
    if (symbols.get(symbol) === 1 && /^\d+[a-z]?\/(?:\d{4}\/)?[a-z]+[a-z0-9-]*$/.test(symbol)) {
      return { mode: "symbol", query: ask("số " + row.symbol) };
    }
    const link = "tại " + row.sourceUrl;
    const full = ask(title + " " + link);
    return { mode: ambiguous ? "duplicateWithUrl" : "longWithUrl", query: full.length <= 500 ? full : ask(link) };
  };
}

async function checkArchive(root, out) {
  const read = archive(root);
  const selection = new Map();
  for (const line of read("selection.jsonl").toString().trim().split("\n")) {
    const [id, p, i, state] = JSON.parse(line);
    if (state === "current") selection.set(p * 1000 + i, id);
  }
  const catalog = new Map(rows.map(row => [row.id, row]));
  const question = questionFactory();
  const report = {
    source: "Vietnamese Legal Documents, Thịnh Ngô, 23/07/2026, https://huggingface.co/datasets/th1nhng0/vietnamese-legal-documents",
    license: "CC BY 4.0 https://creativecommons.org/licenses/by/4.0/",
    method: "Generated metadata questions and short source excerpts. Routing only. No answer generation or legal review.",
    documents: 0, chunks: 0, withoutUrl: 0, withUrl: 0, correctDocument: 0,
    withArticle: 0, correctDocumentAndArticle: 0, noArticle: 0, correctWithoutArticle: 0,
    byMode: {}, failures: 0,
  };
  mkdirSync(out, { recursive: true });
  const dir = mkdtempSync(join(out, "coverage-"));
  const stream = createWriteStream(join(dir, "questions.jsonl"));
  console.log(dir);
  const started = performance.now();
  try {
    for (let p = 0; p < 171; p++) {
      const file = "rag/" + String(p).padStart(3, "0") + ".jsonl.gz";
      const lines = gunzipSync(read(file)).toString().split("\n");
      for (let i = 0; i < lines.length; i++) {
        const id = selection.get(p * 1000 + i + 1);
        if (!id || !lines[i]) continue;
        const row = catalog.get(id);
        const doc = JSON.parse(lines[i]);
        if (!row || seen.has(id) || doc.id !== id || row.sourceUrl !== doc.sourceUrl || row.symbol !== doc.symbol || row.title !== doc.title) {
          throw Error("Unexpected document " + id);
        }
        seen.add(id);
        report.documents++;
        report.chunks += doc.chunks.length;
        const part = doc.chunks.find(c => c.article && c.text.trim()) ?? doc.chunks.find(c => c.text.trim());
        if (!part) throw Error("Missing body " + id);
        const article = part.article || null;
        const { query, mode } = question(row, article);
        const target = resolve(query);
        const match = query.length <= 500 && target.ids?.length === 1 && target.ids[0] === id;
        const passed = match && (!article || target.articles?.includes(article));
        if (query.includes(row.sourceUrl)) report.withUrl++;
        else report.withoutUrl++;
        const group = report.byMode[mode] ??= { documents: 0, passed: 0 };
        group.documents++;
        if (match) report.correctDocument++;
        if (article) {
          report.withArticle++;
          if (passed) report.correctDocumentAndArticle++;
        } else {
          report.noArticle++;
          if (match) report.correctWithoutArticle++;
        }
        const item = {
          id, mode, query, article, title: row.title, symbol: row.symbol, url: row.sourceUrl,
          evidence: { file, line: i + 1, clause: part.clause, point: part.point, excerpt: part.text.slice(0, 400), truncated: part.text.length > 400 },
        };
        if (passed) group.passed++;
        else failures.push({ id, mode, query, article, target });
        if (!stream.write(JSON.stringify(item) + "\n")) await once(stream, "drain");
      }
      if ((p + 1) % 50 === 0) console.log(p + 1, "shards", report.documents, "documents");
    }
  } finally {
    stream.end();
    await finished(stream);
  }
  report.elapsedMs = Math.round(performance.now() - started);
  report.peakRssKiB = process.resourceUsage().maxRSS;
  report.failures = failures.length;
  report.missing = rows.filter(row => !seen.has(row.id)).length;
  writeFileSync(join(dir, "failed.json"), JSON.stringify(failures));
  writeFileSync(join(dir, "report.json"), JSON.stringify(report, null, 2) + "\n");
  console.log(report);
  if (report.failures || report.missing || report.documents !== 53204 || report.chunks !== 1886096) process.exitCode = 1;
}

if (process.argv.length === 3 && !process.argv[2].startsWith("--")) await checkAudit(process.argv[2]);
else {
  const { values: { zip, out } } = parseArgs({ options: { zip: { type: "string" }, out: { type: "string" } } });
  if (!zip || !out) throw Error("Supply audit directory or --zip <extracted ZIP> --out <private directory>");
  await checkArchive(zip, out);
}
