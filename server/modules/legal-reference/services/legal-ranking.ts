import { expandLegal, normalizeLegal } from "./legal-research";

type Hit = {
  title: string;
  text: string;
  symbol: string;
  score: number;
  issuingAuthority: string;
  referenceId?: string;
};
export function rankNatural<T extends Hit>(query: string, terms: string[], hits: T[], national: boolean) {
  if (terms.length < 2 || hits.length < 2) return hits.sort((a, b) => b.score - a.score);
  const words = expandLegal(normalizeLegal(query)).split(" ");
  const relevant = new Set(terms);
  const pairs = [
    ...new Set(
      words.slice(1).flatMap((w, i) => (relevant.has(w) && relevant.has(words[i]) ? [words[i] + " " + w] : [])),
    ),
  ];
  if (!pairs.length) return hits.sort((a, b) => b.score - a.score);
  const ranked = hits.map((hit) => {
    const title = " " + normalizeLegal(hit.title) + " ";
    const body = " " + normalizeLegal(hit.text) + " ";
    const count = (text: string) => pairs.filter((p) => text.includes(" " + p + " ")).length;
    const focus = count(title) / pairs.length;
    const coverage = count(body) / pairs.length;
    const local = /\b(?:UBND|HĐND)\b|(?:Ủy ban nhân dân|Hội đồng nhân dân)/iu.test(
      hit.symbol + " " + hit.issuingAuthority,
    );
    const weight = national && local ? -0.6 : national && /\/QH\d+$/i.test(hit.symbol) ? 0.25 : 0;
    return { hit, coverage, rank: hit.score + focus * 0.65 + coverage * 0.9 + weight };
  });
  return ranked.sort((a, b) => b.rank - a.rank).map((r) => r.hit);
}
