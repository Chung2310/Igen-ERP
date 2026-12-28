import type { LegalTarget } from "./legal-seed";

type Document = {
  id: string; title: string; effectiveDate: string; jurisdiction: string;
  issuingAuthority: string; field: string; status: string;
};
type Filters = { jurisdiction?: string; field?: string; authority?: string };

const fold = (value: string) => value.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "")
  .replace(/đ/g, "d").replace(/[^a-z0-9]+/g, " ").trim();
const stop = new Set("la co cua cho toi duoc mot cac nhung khi nao thi theo tai ve va hay hoi gi trong phai khong voi the nhu sao can xin tu den nhieu nam thang ngay quy dinh luat dieu khoan".split(" "));
const titles = new WeakMap<Document, string>();

function titleOf(row: Document) {
  let title = titles.get(row);
  if (!title) {
    title = " " + fold(row.title) + " ";
    titles.set(row, title);
  }
  return title;
}

function eligible(row: Document, day: string, filters: Filters) {
  return Boolean(row.effectiveDate) && row.effectiveDate <= day && ["effective", "partially_effective"].includes(row.status)
    && (!filters.jurisdiction || row.jurisdiction === filters.jurisdiction)
    && (!filters.field || fold(row.field).includes(fold(filters.field)))
    && (!filters.authority || fold(row.issuingAuthority).includes(fold(filters.authority)));
}

// Only narrow general employment questions to the governing source. Never use
// special-sector leave allowances as a substitute for an absent labour code.
function employmentTopic(text: string) {
  if (/\b(?:luong toi thieu|luong vung)\b/.test(text) && !/\b(?:xu phat|vi pham|bao hiem|dia ban)\b/.test(text)) {
    return { phrase: "luong toi thieu", title: /^ nghi dinh .* luong toi thieu / };
  }
  if (/\b(?:nghi phep nam|phep nam|nghi thuong nien|nghi hang nam|nghi phep)\b/.test(text)
      && !/\b(?:quan doi|cong an|cong chuc|vien chuc|thanh toan|tro cap)\b/.test(text)) {
    return { phrase: "nghi hang nam", title: /^ bo luat lao dong / };
  }
}

export function naturalTarget(query: string, rows: Document[], date: Date, filters: Filters): LegalTarget {
  const day = date.toISOString().slice(0, 10);
  const text = fold(query);
  const topic = employmentTopic(text);
  if (topic) {
    // The shared catalog is sorted by descending effective date.
    const row = rows.find(row => row.jurisdiction === "central" && eligible(row, day, filters)
      && topic.title.test(titleOf(row)));
    return { ids: row ? [row.id] : [], phrase: topic.phrase };
  }

  const words = text.replace(/\bbao nhieu\b/g, "").split(" ");
  const terms = [...new Set(words.filter(word => word.length > 1 && !stop.has(word) && /[a-z]/.test(word)))];
  if (!terms.length) return { ids: [] };
  const pairs = new Set<string>();
  for (let i = 1; i < words.length && pairs.size < 10; i++) {
    if (terms.includes(words[i - 1]) && terms.includes(words[i])) pairs.add(" " + words[i - 1] + " " + words[i] + " ");
  }
  const phrases = [...pairs];
  const candidates: { id: string; score: number }[] = [];
  if (phrases.length) {
    for (const row of rows) {
      if (!eligible(row, day, filters)) continue;
      const title = titleOf(row);
      const score = phrases.reduce((sum, pair) => sum + Number(title.includes(pair)), 0);
      if (score >= Math.ceil(phrases.length / 2)) candidates.push({ id: row.id, score });
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  if (candidates.length) {
    return { ids: candidates.slice(0, 5).map(row => row.id), terms };
  }
  // When the subject only occurs in the body, fetch a bounded sample using
  // one token, then rank against the full question outside MongoDB.
  const anchor = terms.reduce((a, b) => b.length > a.length ? b : a);
  const original = query.toLowerCase().match(/[\p{L}\p{M}]+/gu)?.find(word => fold(word) === anchor);
  return { anchor: original ?? anchor, terms };
}

export function naturalRelevance(target: LegalTarget, body: string, title: string): number {
  if (!target.phrase && !target.terms) return 0;
  const content = " " + fold(body) + " ";
  if (target.phrase) {
    const matches = content.includes(" " + target.phrase + " ")
      || (target.phrase === "nghi hang nam" && content.includes(" nghi phep "));
    if (!matches) return -1;
    return target.phrase === "luong toi thieu" && /\bvung (?:i{1,3}|iv|[1-4]) \d/.test(content) ? 2 : 1;
  }
  const terms = target.terms!;
  const full = content + fold(title) + " ";
  const count = terms.filter(word => full.includes(" " + word + " ")).length;
  if (count < Math.ceil(terms.length / 2)) return -1;
  const bodyMatches = terms.filter(word => content.includes(" " + word + " ")).length;
  return bodyMatches ? bodyMatches / terms.length : -1;
}
