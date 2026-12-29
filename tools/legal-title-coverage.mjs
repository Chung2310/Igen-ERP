// node --import tsx tools/legal-title-coverage.mjs
// Metadata resolution only. Does not measure the correctness of generated answers.
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { parseReference, resolveReference } from "../server/modules/legal-reference/services/legal-target.ts";
import { verifiedAuthority } from "../server/modules/legal-reference/services/legal-authority.ts";

const rows = JSON.parse(gunzipSync(readFileSync("server/assets/legal/catalog-20260723.json.gz"))).entries;
const stats = { total: rows.length, corrected: 0, byTitle: 0, ambiguous: 0, unparsed: 0, wrong: 0, byLink: 0 };
for (const row of rows) {
  const authority = verifiedAuthority(row.symbol, row.title);
  if (authority && (authority.issuingAuthority !== row.issuingAuthority || authority.jurisdiction !== row.jurisdiction)) {
    stats.corrected++;
  }
  const ref = parseReference("Văn bản “" + row.title + "” quy định gì?");
  if (!ref.title || ref.sourceUrl || ref.symbols.length) stats.unparsed++;
  else {
    const target = resolveReference(ref, rows);
    if (target.ambiguous) stats.ambiguous++;
    else if (target.ids?.length === 1 && target.ids[0] === row.id) stats.byTitle++;
    else stats.wrong++;
  }
  const direct = resolveReference(parseReference("Văn bản tại " + row.sourceUrl + " quy định gì?"), rows);
  if (direct.ids?.length === 1 && direct.ids[0] === row.id) stats.byLink++;
}
console.log(stats);
if (stats.unparsed || stats.wrong || stats.byLink !== rows.length) process.exitCode = 1;
