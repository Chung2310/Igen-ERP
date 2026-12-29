import { normalizeLegal, researchIndex } from "./legal-research";

export const pairedEvidence = Symbol("pairedEvidence");
type Part = { article?: string; clause?: string; point?: string; text: string; score: number; symbol: string };
type Pair = { id: string; articles: string[]; amendment?: { id: string; article: string } };

// Match coordinated subjects against parallel headings in the same published law.
// Don't drop qualifiers such as a named locality, a fine or a special population.
export async function pairedTarget(query: string, titles: Map<string, string>): Promise<Pair | undefined> {
  const normalized = normalizeLegal(query);
  if (!normalized.includes(" va ") || !titles.size) return;
  const subject = normalized
    .replace(/^(?:cho (?:toi|minh) hoi |toi muon biet )?/, "")
    .replace(/^(?:quy dinh|quy tac|thong tin)(?: moi(?: nhat)?| hien hanh)? (?:ve )?/, "")
    .replace(/ (?:nhu the nao|la gi|hien nay|moi nhat)$/, "");
  const parts = subject.split(" va ");
  if (parts.length !== 2 || parts[0] === parts[1]) return;
  const obligations = subject.match(/^quyen va nghia vu cua (.+)$/);
  const prefix = subject.match(/^(dieu kien|ho so|thu tuc|tham quyen) /)?.[1];
  const topics = obligations ? ["quyen cua " + obligations[1], "nghia vu cua " + obligations[1]]
    : parts.map(p => p.replace(/^(?:dieu kien |ho so |thu tuc |tham quyen )?(?:dang ky )?/, ""));
  if (topics.some(t => t.split(" ").length < 2)) return;
  const index = await researchIndex();
  const candidates = new Map<string, Map<string, string[]>>();
  for (const [id, article, name] of index.topics) {
    if (!titles.has(id)) continue;
    const heading = normalizeLegal(name);
    for (const [i, topic] of topics.entries()) {
      const key = obligations ? (heading === topic ? "paired" : "") :
        ["dieu kien", "thu tuc", "ho so", "tham quyen"].find(k =>
          (!prefix || prefix === k) && (heading === k + " dang ky " + topic ||
            heading === k + " " + topic || (k === "thu tuc" && heading.startsWith("ho so thu tuc dang ky " + topic + " ")) ||
            (k === "ho so" && heading.startsWith("ho so thu tuc dang ky " + topic + " ")))) ?? "";
      if (!key) continue;
      const groups = candidates.get(id) ?? new Map<string, string[]>();
      const articles = groups.get(key) ?? ["", ""];
      if (!articles[i]) articles[i] = article;
      groups.set(key, articles);
      candidates.set(id, groups);
    }
  }
  const pairs: Pair[] = [];
  for (const [id, groups] of candidates) {
    const articles = ["paired", "dieu kien", "thu tuc", "ho so", "tham quyen"]
      .flatMap(key => groups.get(key)?.every(Boolean) ? groups.get(key)! : []);
    if (articles.length) pairs.push({ id, articles: [...new Set(articles)].slice(0, 4) });
  }
  if (pairs.length !== 1 || pairs[0].articles.length < 2) return;
  const pair = pairs[0];
  const name = normalizeLegal(titles.get(pair.id)!).replace(/ so \d+ \d+ qh\d+$/, "");
  const related = index.topics.filter(([id, , heading]) => titles.has(id) && id !== pair.id &&
    normalizeLegal(heading) === "sua doi bo sung mot so dieu cua " + name &&
    index.links[id]?.some(([other]) => other === pair.id));
  if (related.length === 1) pair.amendment = { id: related[0][0], article: related[0][1] };
  return pair;
}

export function balanceSubjects<T extends Part>(pair: Pair, base: T[], amendments: T[]) {
  const replaced = new Set<string>();
  const updates: T[] = [];
  for (const parent of amendments) {
    if (!parent.clause || parent.point) continue;
    const match = normalizeLegal(parent.text).match(/^sua doi bo sung mot so khoan cua dieu (\d+[a-z]?) nhu sau$/);
    if (!match) continue;
    const article = "Điều " + match[1];
    if (!pair.articles.includes(article)) continue;
    const edits = amendments.filter(m => m.clause === parent.clause && m.point &&
      /^sua doi bo sung khoan \d+ nhu sau /.test(normalizeLegal(m.text)));
    if (!edits.length) continue;
    updates.push(parent, ...edits);
    // Keep subordinate list items alongside the amended clause introduction.
    const children = amendments.filter(m => m.clause === parent.clause && m.point && !edits.includes(m));
    updates.push(...children);
    for (const edit of edits) {
      const clause = normalizeLegal(edit.text).match(/^sua doi bo sung khoan (\d+)/)?.[1];
      replaced.add(article + ":" + clause);
    }
  }
  const groups = pair.articles.map(article => base.filter(m => m.article === article &&
    !replaced.has(article + ":" + m.clause)).sort((a, b) =>
      Number(Boolean(a.point)) - Number(Boolean(b.point)) ||
      Number(!a.clause) - Number(!b.clause) ||
      (a.clause || "").localeCompare(b.clause || "", "vi", { numeric: true }) || b.score - a.score));
  if (groups.slice(0, 2).some(group => !group.length)) return [];
  const result: T[] = [];
  for (let n = 0; n < 20; n++) {
    for (const group of groups) if (group[n]) result.push(group[n]);
    if (n === 0) result.push(...updates);
  }
  return result.slice(0, 20).map(m => ({ ...m, [pairedEvidence]: true as const }));
}
