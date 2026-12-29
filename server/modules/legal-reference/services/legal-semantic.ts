type Ranked = [string, string, number];

export async function semanticHeadings(query: string, allowed: Set<string>): Promise<Ranked[]> {
  if (process.env.LEGAL_SEMANTIC_SEARCH !== "true" || !allowed.size || query.length > 500) return [];
  try {
    const response = await fetch("http://127.0.0.1:18345/rank", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query }),
      redirect: "error",
      signal: AbortSignal.timeout(1200),
    });
    if (!response.ok) return [];
    const data: unknown = await response.json();
    if (!Array.isArray(data)) return [];
    return data
      .slice(0, 40)
      .filter(
        (item): item is Ranked =>
          Array.isArray(item) &&
          allowed.has(item[0]) &&
          typeof item[1] === "string" &&
          /^Điều \d+[a-z]?$/i.test(item[1]) &&
          Number.isFinite(item[2]) &&
          item[2] >= 0.8 &&
          item[2] <= 1.001,
      );
  } catch {
    return [];
  }
}

// Only allow published, eligible articles in the pinned heading index.
// Unscoped semantic hits can reorder lexical candidates but never add a new law.
export function fuseHeadings(
  lexical: { ids: string[]; articles: string[] } | undefined,
  semantic: Ranked[],
  topics: [string, string, string][],
  scoped: boolean,
) {
  if (!semantic.length) return lexical;
  const eligible = semantic.filter(([id, article]) => topics.some(([doc, label]) => id === doc && article === label));
  const doc = lexical?.ids[0] ?? (scoped ? eligible[0]?.[0] : undefined);
  if (!doc) return lexical;
  const matches = eligible.filter(([id]) => id === doc);
  if (!matches.length || (!lexical && matches[0][2] < 0.84)) return lexical;
  const scores = new Map<string, number>();
  lexical?.articles.forEach((a, i) => scores.set(a, 1 / (4 + i)));
  matches.slice(0, 3).forEach(([, a, score], i) => {
    if (!scores.has(a) && (!scoped || score < matches[0][2] - 0.02)) return;
    scores.set(a, (scores.get(a) ?? 0) + 1 / (4 + i));
  });
  const articles = [...scores]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([name]) => name);
  return articles.length ? { ids: [doc], articles } : lexical;
}
