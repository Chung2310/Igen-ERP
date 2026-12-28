import type { LegalTarget } from "./legal-seed";

const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d");
const normalizeSymbol = (s: string) => fold(s).replace(/\s/g, "").replace(/[–—]/g, "-");
type Reference = Pick<LegalTarget, "articles"> & { symbols: string[]; code?: string; year?: string };

export function parseReference(query: string): Reference {
  const [prior, next] = fold(query).split("\ncau hoi tiep: ");
  const text = next ?? prior;
  const symbols = Array.from(text.matchAll(/\b\d+(?:\.\d+)?\s*\/\s*(?:\d{4}\s*\/\s*)?[a-z]+[a-z0-9]*(?:[-–—][a-z0-9]+)*/g),
    match => normalizeSymbol(match[0]));
  const articles = Array.from(text.matchAll(/\bdieu\s+(\d+[a-z]?)\b/g), match => "Điều " + match[1]);
  const code = text.match(/\bbo luat (?:to tung hinh su|to tung dan su|dan su|hinh su|lao dong|hang hai viet nam)\b/);
  const year = code && text.slice(code.index! + code[0].length).match(/^\s+(?:nam\s+)?(\d{4})\b/);
  // A follow-up may replace the article or switch to a different document.
  const inherited = next && !symbols.length && !code ? parseReference(prior) : undefined;
  return {
    symbols: inherited?.symbols ?? symbols,
    articles: articles.length ? articles : inherited?.articles,
    code: code?.[0] ?? inherited?.code,
    year: year?.[1] ?? inherited?.year,
  };
}

export function resolveReference(ref: Reference, rows: { id: string; symbol: string; title: string }[]): LegalTarget {
  const ids = rows.filter(row => {
    if (ref.symbols.length) return ref.symbols.includes(normalizeSymbol(row.symbol));
    const title = fold(row.title).trim();
    return ref.code && (title === ref.code || title.startsWith(ref.code + " so ") || title.startsWith(ref.code + " nam "))
      && (!ref.year || row.symbol.includes("/" + ref.year + "/"));
  }).map(row => row.id);
  return { ids, articles: ref.articles };
}
