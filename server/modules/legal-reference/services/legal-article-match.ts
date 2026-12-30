import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { promisify } from "node:util";
import { gunzip } from "node:zlib";

type Topics = [string, string, string][];
async function loadPairs(topics: Topics, headings: string[]) {
  const data = JSON.parse(
    (
      await promisify(gunzip)(
        await readFile("server/assets/legal/article-terms-20260723.json.gz"),
      )
    ).toString(),
  );
  if (
    data.topicsHash !==
    createHash("sha256").update(JSON.stringify(topics)).digest("hex")
  )
    return;
  const pairs = new Map<string, number[]>(data.pairs);
  // Frequent phrases omitted from body postings can still be distinctive
  // in headings. Preserve their order without dropping short Vietnamese words.
  headings.forEach((heading, i) => {
    const words = heading.split(" ");
    for (let j = 1; j < words.length; j++) {
      const key = words[j - 1] + " " + words[j];
      const rows = pairs.get(key) ?? [];
      if (!rows.includes(i)) rows.push(i);
      pairs.set(key, rows);
    }
  });
  return pairs;
}
let pending: ReturnType<typeof loadPairs> | undefined;

// Use the verified snapshot only for routing. Retrieval still checks the
// selected articles against the live catalog, date and user filters.
export async function articleMatch(
  text: string,
  topics: Topics,
  headings: string[],
  allowed: Set<string>,
) {
  const words = text.split(" ");
  if (words.length < 14 || words.length > 100 || !allowed.size) return;
  const pairs = await (pending ??= loadPairs(topics, headings).catch(
    () => undefined,
  ));
  if (!pairs) return;
  const scores = new Map<
    number,
    { weight: number; count: number; last: number; rare: boolean }
  >();
  const seen = new Set<string>();
  for (let j = 1; j < words.length; j++) {
    const term = words[j - 1] + " " + words[j];
    if (seen.has(term)) continue;
    seen.add(term);
    const hits = pairs.get(term);
    if (!hits) continue;
    const weight = Math.log(1 + topics.length / hits.length);
    for (const i of hits) {
      if (!allowed.has(topics[i][0])) continue;
      const item = scores.get(i) ?? {
        weight: 0,
        count: 0,
        last: -1,
        rare: false,
      };
      const inHeading = (" " + headings[i] + " ").includes(" " + term + " ");
      item.weight +=
        weight * (1 + (inHeading ? 0.8 : 0) + (item.last === j - 1 ? 0.4 : 0));
      item.last = j;
      item.count++;
      item.rare ||= hits.length <= 45 || (inHeading && hits.length <= 160);
      scores.set(i, item);
    }
  }
  const candidates = [...scores]
    .filter(
      ([i, m]) =>
        m.rare &&
        (m.count >= 3 ||
          (m.count === 2 &&
            (" " + text + " ").includes(" " + headings[i] + " "))),
    )
    .sort(([, a], [, b]) => b.weight - a.weight);
  if (!candidates.length) return;
  const [first, best] = candidates[0];
  const id = topics[first][0];
  if (
    best.weight < 20 ||
    candidates.some(
      ([i, m]) => topics[i][0] !== id && m.weight >= best.weight * 0.9,
    )
  )
    return;
  const articles = candidates
    .filter(([i, m]) => topics[i][0] === id && m.weight >= best.weight * 0.65)
    .slice(0, 3)
    .map(([i]) => topics[i][1]);
  return { ids: [id], articles };
}
