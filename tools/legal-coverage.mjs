// node --import tsx tools/legal-coverage.mjs <audit directory>
import { parseReference, resolveReference } from "../server/modules/legal-reference/services/legal-target.ts";
import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { join } from "node:path";
const dir = process.argv[2];
const rows = JSON.parse(gunzipSync(readFileSync("server/assets/legal/catalog-20260723.json.gz"))).entries;
const seen = new Set(),
  failures = [];
for (const line of readFileSync(join(dir, "questions.jsonl"), "utf8").trim().split("\n")) {
  const item = JSON.parse(line);
  const ref = parseReference(item.query);
  const target = resolveReference(ref, rows, item.query, {});
  if (
    seen.has(item.id) ||
    item.query.length > 500 ||
    target.ids?.length !== 1 ||
    target.ids[0] !== item.id ||
    (item.article && !target.articles?.includes(item.article))
  )
    failures.push(item);
  seen.add(item.id);
}
writeFileSync(join(dir, "failed.json"), JSON.stringify(failures));
console.log({ documents: seen.size, missing: rows.filter((r) => !seen.has(r.id)).length, failures: failures.length });
if (failures.length || seen.size !== rows.length) process.exitCode = 1;
