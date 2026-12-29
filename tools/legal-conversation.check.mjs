import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { generate } from "./legal-conversation.mjs";
import { normalizeLegal, researchIndex } from "../server/modules/legal-reference/services/legal-research.ts";

const { entries } = JSON.parse(gunzipSync(readFileSync("server/assets/legal/catalog-20260723.json.gz")));
const { topics } = await researchIndex();
const { development, holdout } = generate(entries, topics);
const all = [...development, ...holdout];

test("produces 2,000 topics, each with five unique prompts, no cross-split overlap", () => {
  assert.equal(development.length, 8000);
  assert.equal(holdout.length, 2000);
  assert.equal(new Set(all.map(row => row.topic)).size, 2000);
  assert.equal(new Set(all.map(row => row.key)).size, 10000);
  assert.equal(new Set(all.map(row => normalizeLegal(row.query))).size, 10000);
  for (const field of ["family", "topic"]) {
    const trained = new Set(development.map(row => row[field]));
    assert.ok(holdout.every(row => !trained.has(row[field])));
  }
  assert.ok(new Set(all.map(row => row.domain)).size >= 10);
});

test("requires a real prior turn for follow-ups and no gold article for incomplete requests", () => {
  for (const style of ["story", "unaccented", "typo", "followup", "underspecified"]) {
    const selected = all.filter(row => row.style === style);
    assert.equal(selected.length, 2000);
    for (const { query, turns, expected } of selected) {
      assert.ok(query.length <= 500 && !/https?:|\/QH\d|điều \d/iu.test(query));
      assert.equal(turns.length, style === "followup" ? 2 : 1);
      if (style === "unaccented") assert.match(query, /^[a-z0-9 ?]+$/);
      if (style === "underspecified") {
        assert.equal(expected.action, "clarify");
        assert.equal(expected.article, undefined);
      } else {
        assert.ok(expected.sourceUrl && expected.id && expected.article);
      }
    }
  }
});
