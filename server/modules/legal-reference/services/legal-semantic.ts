export type VectorCandidate = { id: string; index: number; score: number };

export type VectorStatus = {
  available: boolean;
  indexed: number;
  total: number;
  complete: boolean;
  backend: string;
};

const chunkTotal = 1_886_096;
const vectorRoot = "http://127.0.0.1:18345";
const sourceId = /^(?:\d{1,16}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i;

function validCandidate(row: VectorCandidate) {
  return typeof row.id === "string" && sourceId.test(row.id)
    && Number.isSafeInteger(row.index) && row.index >= 0 && row.index < chunkTotal
    && Number.isFinite(row.score) && row.score >= 0.8 && row.score <= 1.001;
}

function vectorEnabled() {
  return process.env.LEGAL_SEMANTIC_SEARCH === "true" && process.env.LEGAL_VECTOR_SEARCH === "true";
}

export async function getVectorStatus(): Promise<VectorStatus> {
  const empty = (backend: string) => ({ available: false, indexed: 0, total: chunkTotal, complete: false, backend });
  if (process.env.LEGAL_SEMANTIC_SEARCH !== "true") return empty("disabled");
  try {
    const response = await fetch(vectorRoot + "/status", {
      redirect: "error",
      signal: AbortSignal.timeout(1200),
    });
    if (!response.ok) return empty("unavailable");
    const row = await response.json();
    if (!row || !["numpy", "qdrant", "headings"].includes(row.backend)
        || row.total !== chunkTotal || !Number.isSafeInteger(row.indexed) || row.indexed < 0 || row.indexed > chunkTotal
        || typeof row.complete !== "boolean" || row.complete !== (row.indexed === chunkTotal)
        || typeof row.available !== "boolean") return empty("unavailable");
    return {
      backend: row.backend,
      available: vectorEnabled() && row.available && row.indexed > 0 && row.backend !== "headings",
      indexed: row.indexed,
      total: chunkTotal,
      complete: row.complete,
    };
  } catch {
    return empty("unavailable");
  }
}

// Vector candidates are only lookup keys. Reapply the live publication, date
// and scope checks in MongoDB before returning any text to the answer model.
export async function vectorCandidates(query: string, allowed: ReadonlySet<string>): Promise<VectorCandidate[]> {
  if (!vectorEnabled() || !allowed.size || !query.trim() || query.length > 500) return [];
  try {
    const response = await fetch(vectorRoot + "/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query }),
      redirect: "error",
      signal: AbortSignal.timeout(1800),
    });
    if (!response.ok) return [];
    const rows: unknown = await response.json();
    if (!Array.isArray(rows)) return [];
    const keys = new Set<string>();
    const result: VectorCandidate[] = [];
    for (const item of rows.slice(0, 120)) {
      if (!Array.isArray(item)) continue;
      const [id, index, score] = item;
      if (!allowed.has(id) || !validCandidate({ id, index, score })) continue;
      const key = id + ":" + index;
      if (keys.has(key)) continue;
      keys.add(key);
      result.push({ id, index, score });
      if (result.length === 40) break;
    }
    return result;
  } catch {
    return [];
  }
}

export function vectorBoosts(rows: readonly VectorCandidate[]): Map<string, number> {
  const scores = new Map<string, number>();
  for (const row of rows.slice(0, 40)) {
    if (!validCandidate(row)) continue;
    const key = row.id + ":" + row.index;
    scores.set(key, Math.max(scores.get(key) ?? 0, Math.min(0.25, (row.score - 0.8) * 2)));
  }
  return scores;
}

export async function chunkBoosts(query: string, id?: string) {
  const boosts = new Map<string, number>();
  if (process.env.LEGAL_SEMANTIC_SEARCH !== "true" || !id || !sourceId.test(id) || query.length > 500) return boosts;
  try {
    const response = await fetch("http://127.0.0.1:18345/chunks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query, id }),
      redirect: "error",
      signal: AbortSignal.timeout(1200),
    });
    if (!response.ok) return boosts;
    const rows: unknown = await response.json();
    if (!Array.isArray(rows)) return boosts;
    for (const row of rows.slice(0, 40)) {
      if (!Array.isArray(row)) continue;
      const [index, score] = row;
      if (!Number.isSafeInteger(index) || index < 0 || !Number.isFinite(score) || score < 0.8 || score > 1.001) continue;
      boosts.set(id + ":" + index, Math.min(0.25, (score - 0.8) * 2));
    }
  } catch {
    // The optional index may still be building.
  }
  return boosts;
}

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

// The pinned topic array is immutable for the lifetime of a snapshot.
const articlesByTopic = new WeakMap<[string, string, string][], Map<string, Set<string>>>();
function indexedArticles(topics: [string, string, string][]) {
  const cached = articlesByTopic.get(topics);
  if (cached) return cached;
  const byDocument = new Map<string, Set<string>>();
  for (const [doc, label] of topics) {
    const articles = byDocument.get(doc) ?? new Set<string>();
    articles.add(label);
    byDocument.set(doc, articles);
  }
  articlesByTopic.set(topics, byDocument);
  return byDocument;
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
  const known = indexedArticles(topics);
  // One vote per article. Duplicate sidecar hits must not crowd out other
  // clauses or override a lexical match simply by being repeated.
  const seen=new Set<string>();
  const eligible = semantic.filter(([id, article,score]) =>
    known.get(id)?.has(article) && Number.isFinite(score) && score>=0.8 && score<=1.001)
    .sort((a,b)=>b[2]-a[2]).filter(([id,article])=>{
      const key=id+"|"+article;
      if(seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  if (!lexical && eligible.length && eligible.some(([id,,score])=>
    id!==eligible[0][0] && score>=eligible[0][2]-0.015)) return;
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
