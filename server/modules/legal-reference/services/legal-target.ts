import type { LegalTarget } from "./legal-seed";

const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d");
const normalizeSymbol = (s: string) => fold(s).replace(/\s/g, "").replace(/[–—]/g, "-");
type Reference = Pick<LegalTarget, "articles"> & { symbols: string[]; code?: string; year?: string };

export function parseReference(query: string): Reference {
  const [prior, next] = fold(query).split("\ncau hoi tiep: ");
  const text = next ?? prior;
  const symbols = Array.from(text.matchAll(/\b\d+(?:\.\d+)?\s*\/\s*(?:\d{4}\s*\/\s*)?[a-z]+[a-z0-9]*(?:[-–—/&][a-z0-9]+)*/g),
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

type CatalogRow = { id: string; symbol: string; title: string; issuingAuthority: string; jurisdiction: string };
type ReferenceFilters = { authority?: string; jurisdiction?: string };

// Catalog rows are immutable between refreshes. Cache normalization only,
// leaving authority, article and scope choices specific to each question.
const symbols = new WeakMap<CatalogRow, string>();
function catalogSymbol(row: CatalogRow) {
  let symbol = symbols.get(row);
  if (symbol === undefined) {
    symbol = normalizeSymbol(row.symbol);
    symbols.set(row, symbol);
  }
  return symbol;
}

function agency(value: string) {
  return fold(value).replace(/[^a-z0-9]+/g, " ").trim()
    .replace(/\buy ban nhan dan\b/g, "ubnd").replace(/\bhoi dong nhan dan\b/g, "hdnd")
    .replace(/\btp\b/g, "thanh pho");
}

export function resolveReference(ref: Reference, rows: CatalogRow[], query = "", filters: ReferenceFilters = {}):
  LegalTarget & { ambiguous?: boolean; checkSources?: boolean } {
  if (!ref.symbols.length) {
    const ids = rows.filter(row => {
      const title = fold(row.title).trim();
      return ref.code && (title === ref.code || title.startsWith(ref.code + " so ") || title.startsWith(ref.code + " nam "))
        && (!ref.year || row.symbol.includes("/" + ref.year + "/"));
    }).map(row => row.id);
    return { ids, articles: ref.articles };
  }
  const groups = new Map([...new Set(ref.symbols)].map(symbol => [symbol, [] as CatalogRow[]]));
  for (const row of rows) groups.get(catalogSymbol(row))?.push(row);
  const ids: string[] = [];
  let checkSources = false;
  const text = " " + agency(query) + " ";
  for (const group of groups.values()) {
    let candidates = group.filter(row => (!filters.jurisdiction || row.jurisdiction === filters.jurisdiction)
      && (!filters.authority || agency(row.issuingAuthority).includes(agency(filters.authority))));
    if (group.length > 1) {
      const named = group.filter(row => {
        const name = agency(row.issuingAuthority);
        const district = name.replace(/^(?:ubnd|hdnd) /, "");
        const place = district.replace(/^(?:tinh|thanh pho|huyen|quan|thi xa) /, "");
        return name && name !== "ubnd" && name !== "hdnd" && (text.includes(" " + name + " ")
          || (district !== name && text.includes(" " + district + " "))
          || (place !== district && /[a-z]/.test(place) && text.includes(" " + place + " ")));
      });
      if (named.length) candidates = candidates.filter(row => named.includes(row));
      // Never mix jurisdictions in the evidence sent to the answer model.
      if (ref.code && groups.size === 1) candidates = candidates.filter(row => fold(row.title).startsWith(ref.code!));
      if (candidates.length > 1) {
        const sameAgency = candidates.every(row => row.issuingAuthority === candidates[0].issuingAuthority);
        if (!sameAgency || !ref.articles?.length || groups.size > 1) return { ids: [], ambiguous: true };
        checkSources = true;
      }
    }
    if (!candidates.length) return { ids: [] };
    ids.push(...candidates.map(row => row.id));
  }
  return { ids, articles: ref.articles, ...(checkSources && { checkSources }) };
}
