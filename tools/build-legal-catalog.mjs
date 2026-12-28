// Vietnamese Legal Documents by Thịnh Ngô (CC BY 4.0), 2026-07-23.
// Only metadata from the published subset. No legal text, vectors or enterprise data.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";
import assert from "node:assert/strict";

const root = process.argv[2];
const digest = "a0ee93e5b2aacf71a518e8127f503208d21996643a204657a85a89bc72775fbc";
function verified(name, hash) {
  const data = readFileSync(join(root, name));
  assert.equal(createHash("sha256").update(data).digest("hex"), hash, name);
  return data;
}
const manifest = JSON.parse(verified("manifest.json", digest));
const load = name => verified(name, manifest[name].sha256);
const ids = new Map();
for (const line of load("selection.jsonl").toString().trim().split("\n")) {
  const [id, page, index, bucket] = JSON.parse(line);
  if (bucket === "current") ids.set(page * 1000 + index, id);
}
const entries = [];
let chunks = 0;
for (let page = 0; page < 171; page++) {
  const rows = gunzipSync(load("rag/" + String(page).padStart(3, "0") + ".jsonl.gz")).toString().trimEnd().split("\n");
  for (let i = 0; i < rows.length; i++) {
    const id = ids.get(page * 1000 + i + 1);
    if (!id) continue;
    const row = JSON.parse(rows[i]);
    assert.equal(id, row.id);
    assert.equal(row.status, "effective");
    const { symbol, title, issuingAuthority, field, issueDate, effectiveDate, sourceUrl, status } = row;
    const jurisdiction = row.scope === "Địa phương" ? "local" : /^Bộ\s/i.test(issuingAuthority) ? "ministry" : "central";
    entries.push({ id, symbol, title, issuingAuthority, field: field || "", issueDate, effectiveDate, sourceUrl, status, jurisdiction });
    chunks += row.chunks.length;
  }
}
assert.equal(new Set(entries.map(row => row.id)).size, 53204);
assert.equal(entries.length, 53204);
assert.equal(chunks, 1886096);
mkdirSync("server/assets/legal", { recursive: true });
const data = gzipSync(JSON.stringify({ digest, entries }), { level: 9 });
writeFileSync("server/assets/legal/catalog-20260723.json.gz", data);
console.log(entries.length, chunks, data.length);
