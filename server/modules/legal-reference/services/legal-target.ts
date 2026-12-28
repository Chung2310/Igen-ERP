import type { LegalTarget } from "./legal-seed";

const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d");
export const normalizeSymbol = (s: string) => fold(s).trim().replace(/^[\x27\x60’]+/, "")
  .replace(/^(?:(?:nghi quyet|quyet dinh)\s+)?so(?: hieu)?\s*:?\s*(?=\d)/, "").replace(/\s/g, "").replace(/[–—]/g, "-")
  .replace(/ð/g, "d").replace(/[.,]+$/, "");
type Reference = Pick<LegalTarget, "articles"> & { symbols: string[]; code?: string; year?: string };

export function parseReference(query: string): Reference {
  const [prior, next] = fold(query).split("\ncau hoi tiep: ");
  const text = next ?? prior;
  // Older citations can begin with a hyphen or with a department code.
  // Keep a parenthesised suffix: dropping it may select another document.
  const citation = /\b\d+(?:\.\d+)?[a-z]?(?:\s*\/\s*(?:\d{4}\s*\/\s*)?[a-z][a-z0-9]*|(?:-|\s*)(?:tc|qd|tdc|khkt|tctk)(?=\/)|-(?:cp|hdbt|ttg|ct|qd|tt|tc|bt|ub|nd|nq)\b)(?:(?:[-–—/&_]|\.(?=[a-z]))[a-z0-9]+)*(?:\s*\((?:\d{1,2}|[a-z]\d{1,3})\))?/g;
  const prepared = text.replace(/ð/g, "d")
    .replace(/\b\d+(?:\.\d{3})+d\//g, " ")
    .replace(/\b(qd|tt|nq|nd|ct|ttlt)\s*[-–—]\s*(?=[a-z])/g, "$1-");
  const symbols = Array.from(prepared.matchAll(citation), match => normalizeSymbol(match[0]));
  // Explicitly delimited identifiers may contain spaces and parenthesised
  // suffixes. Do not silently resolve a shorter token to a different record.
  const labelled = text.match(/\bso\s*:?\s+([^,;!?\n]{1,80}?),?\s+do\s+[^;\n]{2,160}?\s+ban hanh\b/);
  if (labelled && symbols.length === 1 && /\d/.test(labelled[1]) &&
      !/\b(?:ngay|nam|cua|ve|tai|theo|quy dinh|dieu|khoan)\b/.test(labelled[1])) {
    symbols[0] = normalizeSymbol(labelled[1]);
  }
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

const genericAgency = /^(?:ubnd|hdnd)(?: tinh| thanh pho| huyen| quan| thi xa)?$/;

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
      const exact = group.filter(row => {
        const name = agency(row.issuingAuthority);
        return name.includes(" ") && !genericAgency.test(name) && text.includes(" " + name + " ");
      });
      // A short agency label such as "UBND tỉnh" can be a prefix of the
      // requested issuer. Keep independent names when several are cited.
      const specific = exact.filter(row => !exact.some(other => other !== row &&
        (" " + agency(other.issuingAuthority) + " ").includes(" " + agency(row.issuingAuthority) + " ") &&
        agency(other.issuingAuthority) !== agency(row.issuingAuthority)));
      const named = specific.length ? specific : group.filter(row => {
        const name = agency(row.issuingAuthority);
        const district = name.replace(/^(?:ubnd|hdnd) /, "");
        const place = district.replace(/^(?:tinh|thanh pho|huyen|quan|thi xa) /, "");
        return name && !genericAgency.test(name) && (text.includes(" " + name + " ")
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
