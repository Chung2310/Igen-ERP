// node tools/legal-audit.mjs <extracted ZIP directory> <private output directory>
import { readFileSync, writeFileSync, mkdirSync, createWriteStream } from "node:fs";
import { once } from "node:events";
import { join } from "node:path";
import { gzipSync, gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
const [, , root, out] = process.argv;
if (!root || !out) throw Error("Supply extracted ZIP and output directories");
mkdirSync(out, { recursive: true });
// Derived article headings and relationships from Vietnamese Legal Documents,
// Thịnh Ngô, CC BY 4.0, 23/07/2026. Same pinned input as build-legal-catalog.
const raw = readFileSync(join(root, "manifest.json"));
if (createHash("sha256").update(raw).digest("hex") !== "a0ee93e5b2aacf71a518e8127f503208d21996643a204657a85a89bc72775fbc")
  throw Error("Unexpected legal manifest");
const manifest = JSON.parse(raw);
function read(file) {
  const bytes = readFileSync(join(root, file));
  if (createHash("sha256").update(bytes).digest("hex") !== manifest[file].sha256) throw Error(file);
  return bytes;
}
const catalog = JSON.parse(gunzipSync(readFileSync("server/assets/legal/catalog-20260723.json.gz"))).entries;
const ids = new Set(catalog.map((r) => r.id));
const selection = new Map(
  read("selection.jsonl")
    .toString()
    .trim()
    .split("\n")
    .map((x) => JSON.parse(x))
    .filter((r) => r[3] === "current")
    .map(([id, p, i]) => [p * 1000 + i, id]),
);
const report = {
  documents: 0,
  chunks: 0,
  missingText: 0,
  missingUrl: 0,
  missingDate: 0,
  noArticle: 0,
  duplicateContent: 0,
  duplicateSymbols: 0,
  links: 0,
  questions: 0,
};
const seen = new Set(),
  symbols = new Map(),
  hashes = new Set(),
  links = {},
  topics = [];
const questions = createWriteStream(join(out, "questions.jsonl"));
for (let p = 0; p < 171; p++) {
  const data = gunzipSync(read("rag/" + String(p).padStart(3, "0") + ".jsonl.gz"))
    .toString()
    .split("\n");
  for (let i = 0; i < data.length; i++) {
    const id = selection.get(p * 1000 + i + 1);
    if (!id || !data[i]) continue;
    const r = JSON.parse(data[i]);
    if (r.id !== id || !ids.has(id) || seen.has(id)) throw Error(id);
    seen.add(id);
    report.documents++;
    report.chunks += r.chunks.length;
    if (!r.sourceUrl) report.missingUrl++;
    if (!r.effectiveDate) report.missingDate++;
    if (!r.chunks.length || r.chunks.some((c) => !c.text.trim())) report.missingText++;
    if (r.htmlHash && hashes.has(r.htmlHash)) report.duplicateContent++;
    if (r.htmlHash) hashes.add(r.htmlHash);
    const key = r.symbol.toUpperCase().replace(/\s/g, "");
    if (key) symbols.set(key, (symbols.get(key) || 0) + 1);
    const related = (r.links || []).filter(([other]) => other !== id && ids.has(other));
    if (related.length) {
      links[id] = related;
      report.links += related.length;
    }
    const c = r.chunks.find((c) => c.article && c.text.trim()) || r.chunks[0];
    if (!c?.article) report.noArticle++;
    const q =
      (c?.article || "Phạm vi áp dụng") +
      " của văn bản tại " +
      (r.sourceUrl || "“" + r.title + "”") +
      " quy định nội dung gì?";
    if (
      !questions.write(JSON.stringify({ id, query: q, symbol: r.symbol, article: c?.article, url: r.sourceUrl }) + "\n")
    )
      await once(questions, "drain");
    report.questions++;
    if (/\/QH\d+$/i.test(r.symbol) && !/nghị quyết/i.test(r.title)) {
      const used = new Set();
      for (const part of r.chunks) {
        if (!part.article || used.has(part.article)) continue;
        used.add(part.article);
        topics.push([id, part.article, part.text.split(/[.\n]/)[0].slice(0, 120)]);
      }
    }
  }
}
questions.end();
report.duplicateSymbols = [...symbols.values()].filter((x) => x > 1).length;
if (seen.size !== 53204 || report.chunks !== 1886096) throw Error(JSON.stringify(report));
writeFileSync(join(out, "audit.json"), JSON.stringify(report, null, 2));
writeFileSync(join(out, "research.json.gz"), gzipSync(JSON.stringify({ report, links, topics })));
console.log(report, topics.length);
