import { expandLegal, normalizeLegal } from "./legal-research";
import { inferDomains, domainOverlap } from "./legal-domains";

type Hit = {
  title: string;
  text: string;
  symbol: string;
  score: number;
  issuingAuthority: string;
  referenceId?: string;
};
export function rankNatural<T extends Hit>(query: string, terms: string[], hits: T[], national: boolean) {
  if (!terms.length || hits.length < 2) return hits.sort((a, b) => b.score - a.score);
  const words = expandLegal(query).split(" ");
  const domains = inferDomains(query);
  const relevant = new Set(terms);
  const pairs = [
    ...new Set(
      words.slice(1).flatMap((w, i) => (relevant.has(w) && relevant.has(words[i]) ? [words[i] + " " + w] : [])),
    ),
  ];
  // A conjunction or a stop word can separate every retained term.
  const features = pairs.length ? pairs : [...relevant];
  const ranked = hits.map((hit) => {
    const title = " " + normalizeLegal(hit.title) + " ";
    const body = " " + normalizeLegal(hit.text) + " ";
    const coverage = (text: string) =>
      features.filter((p) => text.includes(" " + p + " ")).length / features.length;
    const focus = coverage(title);
    const bodyMatch = coverage(body);
    const source = normalizeLegal(hit.symbol + " " + hit.issuingAuthority);
    const local = /\b(?:ubnd|hdnd|uy ban nhan dan|hoi dong nhan dan)\b/.test(source);
    const statute = /\/QH\d+$/i.test(hit.symbol) && /^(?:bo )?luat /.test(title.trim());
    // A recent local title can repeat the entire question. Give a national
    // statute precedence only when its text or title actually covers the topic.
    const weight = !national ? 0 : local ? -0.7
      : statute && Math.max(focus, bodyMatch) >= 0.5 ? 0.45 : 0;
    const domain = bodyMatch > 0 ? domainOverlap(domains,hit) : 0;
    return { hit, rank: hit.score + focus * 0.65 + bodyMatch * 0.9 + weight + domain };
  });
  return ranked.sort((a, b) => b.rank - a.rank).map((r) => r.hit);
}
