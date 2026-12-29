// node --import tsx tools/legal-article-index.mjs <extracted snapshot folder>
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import {
  normalizeLegal,
  researchIndex,
} from "../server/modules/legal-reference/services/legal-research.ts";
import { ranges } from "../server/modules/legal-reference/services/legal-seed-index.ts";

const folder = process.argv[2];
if (!folder) throw Error("Specify the extracted 20260723 snapshot directory");
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const verified = (name, checksum) => {
  const bytes = readFileSync(join(folder, name));
  if (digest(bytes) !== checksum)
    throw Error("Unexpected snapshot file " + name);
  return bytes;
};
const manifest = JSON.parse(
  verified(
    "manifest.json",
    ranges.find(([name]) => name === "manifest.json")[3],
  ),
);
const { topics } = await researchIndex();
const { entries } = JSON.parse(
  gunzipSync(readFileSync("server/assets/legal/catalog-20260723.json.gz")),
);
const laws = new Map(
  entries
    .filter((r) => r.status === "effective" && /\/QH\d+$/i.test(r.symbol))
    .map((r) => [r.id, r.symbol]),
);
const wanted = new Map(
  topics.map(([id, article], i) => [id + "|" + article, i]),
);
const postings = new Map();
let last = "",
  lines = [];
for (const line of verified(
  "selection.jsonl",
  manifest["selection.jsonl"].sha256,
)
  .toString()
  .trim()
  .split("\n")) {
  const [id, page, idx, state] = JSON.parse(line);
  if (!laws.has(id) || state !== "current") continue;
  const file = "rag/" + String(page).padStart(3, "0") + ".jsonl.gz";
  if (file !== last) {
    lines = gunzipSync(verified(file, manifest[file].sha256))
      .toString()
      .split("\n");
    last = file;
  }
  const row = JSON.parse(lines[idx - 1]);
  if (
    row.id !== id ||
    row.symbol !== laws.get(id) ||
    row.status !== "effective"
  )
    throw Error("Invalid record " + id);
  for (const { article, text } of row.chunks) {
    const i = wanted.get(id + "|" + article);
    if (i === undefined) continue;
    const words = normalizeLegal(text).split(" ");
    for (let j = 1; j < words.length; j++) {
      if (!/^[a-z]+$/.test(words[j - 1]) || !/^[a-z]+$/.test(words[j]))
        continue;
      const pair = words[j - 1] + " " + words[j];
      const rows = postings.get(pair) ?? new Set();
      rows.add(i);
      postings.set(pair, rows);
    }
  }
}
// Only term membership, never clause text. Indices are meaningful for one
// exact version of the heading catalog and cannot authorize any document.
const pairs = [...postings]
  .filter(([, ids]) => ids.size <= 350)
  .map(([term, ids]) => [term, [...ids].sort((a, b) => a - b)]);
const buffer = gzipSync(
  JSON.stringify({
    source:
      "Vietnamese Legal Documents, Thịnh Ngô, CC BY 4.0, 23/07/2026, https://huggingface.co/datasets/th1nhng0/vietnamese-legal-documents",
    topicsHash: digest(JSON.stringify(topics)),
    pairs,
  }),
  { level: 9 },
);
console.log(pairs.length, buffer.length);
writeFileSync("server/assets/legal/article-terms-20260723.json.gz", buffer);
