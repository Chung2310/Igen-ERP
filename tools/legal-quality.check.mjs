import { test } from "node:test";
import assert from "node:assert/strict";
import { gunzipSync } from "node:zlib";
import { readFileSync } from "node:fs";
import { buildCases, cleanHeading, score, summarize } from "./legal-quality.mjs";
import { normalizeLegal, researchIndex } from "../server/modules/legal-reference/services/legal-research.ts";

test("keeps different laws, families and unique article prompts in separate sets", async () => {
  const { entries } = JSON.parse(gunzipSync(readFileSync("server/assets/legal/catalog-20260723.json.gz")));
  const { topics } = await researchIndex();
  const { development, holdout } = buildCases(entries, topics);
  assert.equal(development.length, 4000);
  assert.equal(holdout.length, 1000);
  const all = [...development, ...holdout];
  for (const getKey of [item => item.key, item => item.normalized, item => normalizeLegal(item.query)]) {
    assert.equal(new Set(all.map(getKey)).size, all.length);
  }
  for (const getKey of [item => item.family, item => item.expected.id]) {
    const seen = new Set(development.map(getKey));
    assert.ok(holdout.every(item => !seen.has(getKey(item))));
  }
  assert.ok(new Set(all.map(item => item.domain)).size >= 10);
  assert.ok(all.every(item => item.expected.sourceUrl && item.expected.symbol && !/https?:|\/QH\d|điều \d/iu.test(item.query)));
});

test("skips headings that are generic, clipped or contain provisions", () => {
  for (const title of ["Phạm vi điều chỉnh", "Các điều kiện đối với", "Hiệu lực thi hành", "Thời hạn quy định tại Điều 1"]) {
    assert.equal(cleanHeading(title), undefined);
  }
});

test("article match requires the right document and includes abstentions in denominator", () => {
  const key = { id: "A", article: "Điều 2" };
  const rows = [
    { ids: ["B"], articles: ["Điều 2"] },
    { ids: ["A"], articles: ["Điều 1", "Điều 2"] },
    { ids: [], articles: [] },
    { ids: ["A"], articles: ["Điều 2"] },
  ].map((prediction, ms) => ({ ...score(key, prediction), ms }));
  const result = summarize(rows);
  assert.deepEqual(result.percent, { noMatch: 25, documentTop1: 50, articleTop1: 25, articleTop3: 50 });
  assert.equal(result.p95ms, 3);
});
