import type { LegalTarget } from "./legal-seed";
import { matchesField } from "./legal-domains";

const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d");
export const normalizeSymbol = (s: string) => fold(s).trim().replace(/^[\x27\x60’]+/, "")
  .replace(/^(?:(?:nghi quyet|quyet dinh)\s+)?so(?: hieu)?\s*:?\s*(?=\d)/, "").replace(/\s/g, "").replace(/[–—]/g, "-")
  .replace(/ð/g, "d").replace(/[.,]+$/, "");
type Reference = Pick<LegalTarget, "articles"> & { symbols: string[]; code?: string; year?: string; issueDate?: string; title?: string; sourceUrl?: string; multipleLinks?: boolean };

export function parseReference(query: string): Reference {
  const [prior, next] = query.split(/\nc[âa]u h[ỏo]i ti[ếe]p: /i);
  const current = next ?? prior;
  const link = /https?:\/\/[^\s<>"”]+/gi;
  const links = current.match(link);
  const sourceUrl = links?.[0].replace(/[.,;?)]+$/, "");
  const text = fold(current.replace(link, " "));
  // A quoted title and an issuance date identify a document. Neither is
  // the date the user wants to look up, nor a reason to select the latest.
  const quoted = text.match(/\b(?:van ban(?: khong so)?|ten van ban|trich yeu)\s*:?\s*["“]([^\n]+)["”]/);
  const title = quoted?.[1].trim();
  const citationText = quoted ? text.replace(quoted[0], " ") : text;
  const issued = citationText.match(/\b(?:(?:ban hanh|ky)\s+ngay|ngay ban hanh)\s*:?\s*(\d{1,2})[/-](\d{1,2})[/-](\d{4})\b/);
  const issueDate = issued && [issued[3], issued[2].padStart(2, "0"), issued[1].padStart(2, "0")].join("-");
  // Older citations can begin with a hyphen or with a department code.
  // Keep a parenthesised suffix: dropping it may select another document.
  const citation = /\b\d+(?:\.\d+)?[a-z]?(?:\s*\/\s*(?:\d{4}\s*\/\s*)?[a-z][a-z0-9]*|(?:-|\s*)(?:tc|qd|tdc|khkt|tctk)(?=\/)|-(?:cp|hdbt|ttg|ct|qd|tt|tc|bt|ub|nd|nq)\b)(?:(?:[-–—/&_]|\.(?=[a-z]))[a-z0-9]+)*(?:\s*\((?:\d{1,2}|[a-z]\d{1,3})\))?/g;
  const prepared = citationText.replace(/ð/g, "d")
    .replace(/\b\d+(?:\.\d{3})+d\//g, " ")
    .replace(/\b(qd|tt|nq|nd|ct|ttlt)\s*[-–—]\s*(?=[a-z])/g, "$1-");
  const symbols = Array.from(prepared.matchAll(citation), match => normalizeSymbol(match[0]));
  // Explicitly delimited identifiers may contain spaces and parenthesised
  // suffixes. Do not silently resolve a shorter token to a different record.
  const labelled = citationText.match(/\bso(?: hieu)?\s*:?\s+([^;!?\n]{1,80}?),?\s+do\s+[^;\n]{2,160}?\s+ban hanh\b/);
  if (labelled && symbols.length <= 1 && /\d/.test(labelled[1]) &&
      !/\b(?:ngay|nam|cua|ve|tai|theo|quy dinh|dieu|khoan|va|den)\b/.test(labelled[1]) &&
      !/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(labelled[1])) {
    symbols[0] = normalizeSymbol(labelled[1]);
  }
  if (!symbols.length && /\bvan ban khong so\b/.test(text)) symbols.push("khongso");
  const articles = Array.from(citationText.matchAll(/\bdieu\s+(\d+[a-z]?)\b/g), match => "Điều " + match[1]);
  const code = citationText.match(/\bbo luat (?:to tung hinh su|to tung dan su|dan su|hinh su|lao dong|hang hai viet nam)\b/);
  const year = code && citationText.slice(code.index! + code[0].length).match(/^\s+(?:nam\s+)?(\d{4})\b/);
  // A follow-up may replace the article or switch to a different document.
  const inherited = next && !symbols.length && !code ? parseReference(prior) : undefined;
  return {
    multipleLinks: (links?.length ?? 0) > 1 || inherited?.multipleLinks,
    sourceUrl: sourceUrl ?? inherited?.sourceUrl,
    issueDate: issueDate ?? inherited?.issueDate,
    title: title ?? inherited?.title,
    symbols: inherited?.symbols ?? symbols,
    articles: articles.length ? articles : inherited?.articles,
    code: code?.[0] ?? inherited?.code,
    year: year?.[1] ?? inherited?.year,
  };
}

type CatalogRow = { id: string; symbol: string; title: string; issueDate?: string; sourceUrl?: string; issuingAuthority: string; jurisdiction: string };
type ReferenceFilters = { authority?: string; jurisdiction?: string; field?:string };

// Catalog rows are immutable between refreshes. Cache normalization only,
// leaving authority, article and scope choices specific to each question.
// Exact title lookups are frequent for documents without stable numbers.
const titleGroups = new WeakMap<CatalogRow[], Map<string, CatalogRow[]>>();
function byTitle(rows: CatalogRow[], title: string) {
  if (title.endsWith("…")) return rows;
  let groups = titleGroups.get(rows);
  if (!groups) {
    groups = new Map();
    for (const row of rows) {
      const key = catalogTitle(row);
      const group = groups.get(key) ?? [];
      group.push(row);
      groups.set(key, group);
    }
    titleGroups.set(rows, groups);
  }
  return groups.get(title) ?? [];
}
const symbols = new WeakMap<CatalogRow, string>();
const titles = new WeakMap<CatalogRow, string>();
function catalogTitle(row: CatalogRow) {
  let title = titles.get(row);
  if (title === undefined) {
    title = fold(row.title).trim();
    titles.set(row, title);
  }
  return title;
}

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

const bySource = new WeakMap<CatalogRow[], Map<string, CatalogRow[]>>();
function sourceRows(rows:CatalogRow[],url:string){
  let index=bySource.get(rows);
  if(!index){
    index=new Map();
    for(const row of rows){
      if(!row.sourceUrl)continue;
      const list=index.get(row.sourceUrl)??[];
      list.push(row);
      index.set(row.sourceUrl,list);
    }
    bySource.set(rows,index);
  }
  return index.get(url)??[];
}

export function resolveReference(ref: Reference, rows: CatalogRow[], query = "", filters: ReferenceFilters = {}):
  LegalTarget & { ambiguous?: boolean; checkSources?: boolean } {
  if (ref.multipleLinks) return { ids: [], ambiguous: true };
  // Match only published metadata. Never fetch a URL supplied in a question.
  function matchesMetadata(row: CatalogRow) {
    if (ref.sourceUrl && row.sourceUrl !== ref.sourceUrl) return false;
    if (ref.issueDate && ref.issueDate !== row.issueDate) return false;
    if (!ref.title) return true;
    const title = catalogTitle(row);
    return ref.title.endsWith("…") && ref.title.length > 10
      ? title.startsWith(ref.title.slice(0, -1)) : title === ref.title;
  }
  function matchesFilters(row: CatalogRow) {
    return (!filters.jurisdiction || row.jurisdiction === filters.jurisdiction)
      && matchesField(row,filters.field)
      && (!filters.authority || agency(row.issuingAuthority).includes(agency(filters.authority)));
  }
  if (!ref.symbols.length) {
    const ids = (ref.sourceUrl ? sourceRows(rows,ref.sourceUrl) : ref.title ? byTitle(rows, ref.title) : rows).filter(row => {
      if (!matchesMetadata(row) || !matchesFilters(row)) return false;
      if (!ref.code) return Boolean(ref.sourceUrl || ref.title);
      const title = catalogTitle(row);
      return (title === ref.code || title.startsWith(ref.code + " so ") || title.startsWith(ref.code + " nam "))
        && (!ref.year || row.symbol.includes("/" + ref.year + "/"));
    }).map(row => row.id);
    if (!ref.code && ids.length > 1) return { ids: [], ambiguous: true };
    return { ids, articles: ref.articles };
  }
  const groups = new Map([...new Set(ref.symbols)].map(symbol => [symbol, [] as CatalogRow[]]));
  for (const row of rows) groups.get(catalogSymbol(row))?.push(row);
  const ids: string[] = [];
  let checkSources = false;
  const text = " " + agency(query) + " ";
  for (const group of groups.values()) {
    let candidates = group.filter(matchesFilters);
    // Quốc hội can issue a resolution with the same symbol as a law.
    // A single surviving catalogue entry is not proof that its type matches.
    if (groups.size === 1 && ref.code)
      candidates = candidates.filter(row => catalogTitle(row).startsWith(ref.code!));
    if (groups.size === 1 && ref.symbols[0].match(/\/qh\d+$/) && !ref.sourceUrl && !ref.title) {
      const before = fold(query).split(/\d+\s*\/\s*\d{4}\s*\/\s*qh\d+/)[0].trim();
      if (/\bluat(?: so)?[: ]*$/.test(before)) candidates = candidates.filter(row => !/^nghi quyet\b/.test(catalogTitle(row)));
      if (/\bnghi quyet(?: so)?[: ]*$/.test(before)) candidates = candidates.filter(row => !/^(?:bo )?luat\b/.test(catalogTitle(row)));
    }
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

    }
    if (groups.size === 1) candidates = candidates.filter(matchesMetadata);
    if (candidates.length > 1) {
      const sameAgency = candidates.every(row => row.issuingAuthority === candidates[0].issuingAuthority);
      if (!sameAgency || !ref.articles?.length || groups.size > 1) return { ids: [], ambiguous: true };
      checkSources = true;
    }
    if (!candidates.length) return { ids: [] };
    ids.push(...candidates.map(row => row.id));
  }
  return { ids, articles: ref.articles, ...(checkSources && { checkSources }) };
}
