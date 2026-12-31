import { expandLegal, subjectScope } from "./legal-research";
import { inferDomains, domainOverlap } from "./legal-domains";
import type { LegalTarget } from "./legal-seed";

type Document = {
  id: string; symbol?: string; title: string; issueDate?: string; effectiveDate: string; expiryDate?: string | null; jurisdiction: string;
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

export function eligible(row: Document, day: string, filters: Filters) {
  return Boolean(row.effectiveDate) && row.effectiveDate <= day && (!row.expiryDate || row.expiryDate >= day) && ["effective", "partially_effective"].includes(row.status)
    && (!filters.jurisdiction || row.jurisdiction === filters.jurisdiction)
    && (!filters.field || fold(row.field || "").includes(fold(filters.field)))
    && (!filters.authority || fold(row.issuingAuthority).includes(fold(filters.authority)));
}

// A bare subject can be phrased as a request about workers in general.
// Keep any unrecognized qualifier for sector-specific retrieval.
function generalWorkSchedule(text: string) {
  const topic = /\b(?:(?:thoi gio|thoi gian|so gio|gio) lam viec|gio lam|lam viec (?:toi da )?(?:may|bao nhieu) gio)\b/;
  if (!topic.test(text)) return false;
  return !text.replace(topic, " ")
    .replace(/\b(?:nguoi lao dong|nhan vien|cong nhan|doanh nghiep|cong ty|lao dong|phap luat|bo luat|quy dinh|gioi han|thong thuong|binh thuong|toi da|hien hanh|moi nhat|viet nam|bao nhieu|nhu the nao|the nao|ra sao|moi ngay|moi tuan|mot ngay|mot tuan|hien nay|ap dung|tim hieu|chi tiet|giai thich)\b/g," ")
    .replace(/\b(?:luat|xin|hoi|cho|toi|minh|em|muon|biet|ve|theo|trong|cua|voi|doi|duoc|la|gi|chung|cac|va|hay|ngay|tuan|nam|gio|tieng|tai|20\d\d)\b/g," ").trim();
}

// Vocabulary expansion only. Document and article numbers come from data.
export function topicHints(query: string) {
  const text = fold(query);
  if (/\bgiao dich dan su\b/.test(text) && !/\b(?:nha o|dat dai|quyen su dung dat|hau qua|thoi hieu|vo hieu)\b/.test(text)) {
    const form = /\b(?:loi noi|bang mieng|hinh thuc)\b/.test(text);
    if (form || /\b(?:hieu luc|dieu kien|hop le)\b/.test(text)) {
      return [form ? "hinh thuc giao dich dan su" : "dieu kien co hieu luc cua giao dich dan su"];
    }
  }
  if (/\b(?:quan doi|cong an|cong chuc|vien chuc|giao vien|chua thanh nien|thanh toan|tro cap|xu phat)\b/.test(text)) return;
  if (/\b(?:ket hon|dam cuoi|nghi cuoi|lay vo|lay chong)\b/.test(text) && /\b(?:nghi|huong luong)\b/.test(text.replace(/\bde nghi (?=tra cuu|tim|cho biet|giai dap)/g, " "))) {
    return ["nghi viec rieng"];
  }
  if (/\b(?:phep nam|nghi thuong nien|nghi hang nam|nghi phep)\b/.test(text)) {
    return ["nghi hang nam","ngay nghi hang nam"];
  }
  const specificSchedule = /\b(?:thoi vu|gia cong|ham lo|duoi long dat|lai xe|thuyen vien|hang khong|dac thu|ca dem|lam them|tang ca|nghi giua|ban dem|duoi \d+ tuoi)\b/.test(text);
  if (specificSchedule) return;
  const shift = /\b(?:di lam|lam viec|lam|di ca|lam ca) (?:gan |hon )?(?:\d+|tam|chin|muoi|muoi hai) (?:tieng|gio)\b/.test(text)
    && /\b(?:moi ngay|mot ngay|ngay nao cung|moi ca|ngay lam|moi tuan)\b/.test(text)
    && !/\b(?:hoc|bai tap|chay xe|lai xe|tuoi|nghi|ca dem|lam them|tang ca|lam viec nha|thu viec|tien luong|tinh luong|thue|nghe nghiep)\b/.test(text);
  if (generalWorkSchedule(text) || shift || (/\b(?:thoi (?:gian|gio) lam viec|gio lam viec|lam viec (?:toi da )?(?:may|bao nhieu) gio)\b/.test(text)
      && /\b(?:binh thuong|toi da|mot ngay|mot tuan|moi ngay|moi tuan)\b/.test(text)
      && !/\b(?:lam them|tang ca|nghi giua|ban dem)\b/.test(text))) {
    return ["thoi gio lam viec binh thuong","thoi gian lam viec binh thuong"];
  }
}

// Resolve broad "which law" questions from the published catalog rather than
// choosing a decree that happens to contain some of the same words.
const lawNames = new WeakMap<Document[], Map<string, Document[]>>();
function namesFor(rows: Document[]) {
  let names = lawNames.get(rows);
  if (names) return names;
  names = new Map<string, Document[]>();
  for (const row of rows) {
    if (!/\/QH\d+$/i.test(row.symbol ?? "")) continue;
    const title = titleOf(row).trim();
    if (!/^(?:bo )?luat /.test(title) || /\b(?:sua doi|bo sung)\b/.test(title)) continue;
    const key = title.replace(/^(?:bo )?luat /, "").replace(/ (?:so )?\d+ \d{4} qh\d+$/, "").replace(/ (?:nam )?\d{4}$/, "");
    const list = names.get(key) ?? [];
    list.push(row);
    names.set(key, list);
  }
  lawNames.set(rows,names);
  return names;
}

// This is a subject and an application year, not a citation to a law issued
// in that year. Look up the full title independently of the model's phrases.
export function overviewLawName(query: string) {
  const text = fold(query)
    .replace(/^(?:tong hop|tong quan|cap nhat|tra cuu|cho toi hoi) /, "")
    .replace(/ (?:moi nhat |hien hanh |cap nhat )?(?:nam )?(?:19|20)\d{2}(?: moi nhat)?$/, "")
    .replace(/ (?:moi nhat|hien hanh|co gi moi)$/, "");
  return text.match(/^(?:bo )?luat (?:ve )?([a-z ]+)$/)?.[1];
}

export function overviewLaws(name: string, rows: Document[], day: string, filters: Filters) {
  const exact = namesFor(rows).get(name) ?? [];
  return exact.filter(row => row.jurisdiction === "central" && eligible(row,day,filters));
}

function namedLaw(text: string, rows: Document[], day: string, filters: Filters): LegalTarget | undefined {
  const ask = /\b(?:(?:bo )?luat (?:nao|gi)|van ban (?:phap luat )?nao)\b/;
  if (!ask.test(text)) return;
  const subject = text.replace(ask, " ")
    .replace(/\b(?:cho (?:toi|minh) hoi|toi muon biet|duoc quy dinh|quy dinh|dieu chinh|hien nay|hien hanh|ap dung|can cu)\b/g, " ")
    .replace(/\s+/g, " ").trim().replace(/^(?:ve |viec |van de |luat )+/, "")
    .replace(/ (?:theo|trong|tai|boi|la|duoc)$/, "").trim();
  if (!subject || !subject.includes(" ")) return;
  const group = namesFor(rows).get(subject);
  if (!group) return;
  const candidates = group.filter(r => eligible(r, day, filters) && r.status === "effective" && r.jurisdiction === "central");
  if (candidates.length > 1) return { ids: [], ambiguous: true };
  return { ids: candidates.map(r => r.id), articles: ["Điều 1"] };
}

export function naturalTarget(query: string, rows: Document[], date: Date, filters: Filters): LegalTarget {
  const day = date.toISOString().slice(0, 10);
  const normalized = fold(query);
  // An article number and the name of its law form one reference. Never
  // substitute the same article number from a different legal instrument.
  const explicit = query.match(/(?:điều|dieu)\s+\d+[a-z]?\s+(?:(?:của|cua|theo)\s+)?(?:luật|luat)\s+([^,;:?!\n]+)/iu);
  const name = (explicit && fold(explicit[1])) ?? normalized.match(/\bdieu \d+[a-z]? (?:cua |theo )?luat (.+)$/)?.[1]
    ?? normalized.match(/\bluat (.+?) (?:tai )?dieu \d+[a-z]?\b/)?.[1];
  if (name) {
    const catalog = namesFor(rows);
    const key = [...catalog.keys()].filter(k => name === k || name.startsWith(k + " "))
      .sort((a,b)=>b.length-a.length)[0];
    if (!key) return {ids:[]};
    const tail = name.slice(key.length).trim();
    const year = tail.match(/^(?:nam )?(\d{4})\b/)?.[1];
    if (tail && !year && !/^(?:quy dinh|thu tuc|noi|la|co|toi|thi|nhu|hien|ve|duoc|ap dung|cho|nguoi|can|tai|khi|neu|theo|dieu|khoan|diem|nhung|cac|hay|ban|yeu cau|nam)\b/.test(tail)) return {ids:[]};
    const ids = catalog.get(key)!.filter(r => r.jurisdiction === "central" && r.status === "effective" &&
      eligible(r,day,filters) && (!year || r.symbol?.includes("/"+year+"/"))).map(r=>r.id);
    return ids.length > 1 ? {ids:[],ambiguous:true} : {ids,listArticle:true};
  }
  const text = fold(query);
  if (/\b(?:luong toi thieu|luong vung)\b/.test(text) && !/\b(?:xu phat|vi pham|bao hiem|dia ban)\b/.test(text)) {
    // The shared catalog is sorted by descending effective date.
    const row = rows.find(row => row.jurisdiction === "central" && eligible(row, day, filters)
      && /^ nghi dinh .* luong toi thieu /.test(titleOf(row)));
    return { ids: row ? [row.id] : [], phrase: "luong toi thieu" };
  }

  const law = namedLaw(text, rows, day, filters);
  if (law) return law;
  if (/\b(?:luat nao|van ban nao|luat gi)\b/.test(text)) {
    const subject=catalogSubject(query,rows,day,filters);
    if(subject) return subject.ids.length>1 ? {ids:[],ambiguous:true} : {ids:subject.ids,listArticle:true,subjectOverview:true};
  }
  const words = expandLegal(text).replace(/\b(?:bo luat|ve viec(?! lam)|sau nam|truoc nam)\b/g, "").replace(/\bbao nhieu\b/g, "").split(" ");
  const terms = [...new Set(words.filter(word => word.length > 1 && !stop.has(word) && /[a-z]/.test(word)))];
  if (!terms.length) return { ids: [] };
  const pairs = new Set<string>();
  for (let i = 1; i < words.length && pairs.size < 10; i++) {
    if (terms.includes(words[i - 1]) && terms.includes(words[i])) pairs.add(" " + words[i - 1] + " " + words[i] + " ");
  }
  const phrases = [...pairs];
  const domains = inferDomains(query);
  const scope = subjectScope(query);
  const national = !filters.jurisdiction && !filters.authority &&
    !/\b(?:tinh|thanh pho|quan|huyen|dia phuong|ubnd|hdnd|ha noi|ho chi minh)\b/.test(text);
  const candidates: { id: string; score: number }[] = [];
  if (phrases.length) {
    for (const row of rows) {
      if (!eligible(row, day, filters)) continue;
      const title = titleOf(row);
      if (scope && (!scope.test(title.trim()) || (row.jurisdiction === "local" && !filters.jurisdiction))) continue;
      const matches = phrases.reduce((sum, pair) => sum + Number(title.includes(pair)), 0);
      if (matches < Math.ceil(phrases.length / 2)) continue;
      // Prefer the national instrument on equal phrase coverage. A local
      // title remains eligible when the user selected an authority or region.
      const statutory = /^(?:bo )?luat /.test(title.trim()) && !/\b(?:sua doi|bo sung)\b/.test(title);
      const weight = !national ? 0 : row.jurisdiction === "local" ? -0.55 : statutory ? 0.4 : 0;
      candidates.push({ id: row.id, score: matches + weight + domainOverlap(domains,row) });
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  if (candidates.length) {
    return { ids: candidates.slice(0, 5).map(row => row.id), terms };
  }
  if(scope) return {ids:[],terms};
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
    if (!content.includes(" " + target.phrase + " ")) return -1;
    return target.phrase === "luong toi thieu" && /\bvung (?:i{1,3}|iv|[1-4]) \d/.test(content) ? 2 : 1;
  }
  const terms = target.terms!;
  const full = content + fold(title) + " ";
  const count = terms.filter(word => full.includes(" " + word + " ")).length;
  if (count < Math.max(Math.min(2, terms.length), Math.ceil(terms.length / 2))) return -1;
  const bodyMatches = terms.filter(word => content.includes(" " + word + " ")).length;
  return bodyMatches ? bodyMatches / terms.length : -1;
}

// Resolve legal vocabulary to headings in the current catalog, never to a
// particular edition. Article ids are only candidates for a live read.
export function matchTopicHeadings(phrases:string[], entries:readonly (readonly [string,string,string])[], allowed:Set<string>):LegalTarget | undefined {
  const hits=new Map<string,Set<string>>();
  for(const [id,article,heading] of entries){
    if(!allowed.has(id) || !article) continue;
    const label=fold(heading).replace(/^dieu \d+[a-z]? /,"");
    if(!phrases.some(term=>label===term || label.startsWith(term+" "))) continue;
    const articles=hits.get(id) ?? new Set<string>();
    articles.add(article);
    hits.set(id,articles);
  }
  if(hits.size!==1) return;
  const [[id,articles]]=hits;
  return {ids:[id],articles:[...articles],listArticle:true};
}

// Identify an activity's governing act from the words of published titles.
// Do not guess between equally specific titles or overlapping editions.
export function catalogSubject(query:string, rows:Document[], day:string, filters:Filters) {
  const words=" "+expandLegal(query)+" ";
  const keys=[...namesFor(rows).keys()].filter(k=>k.includes(" ") && words.includes(" "+k+" "));
  const specific=keys.filter(k=>!keys.some(other=>k!==other && (" "+other+" ").includes(" "+k+" ")));
  const eligibleKeys=specific.filter(key=>overviewLaws(key,rows,day,filters).length);
  const keysToRank=eligibleKeys.length ? eligibleKeys : specific;
  if(!keysToRank.length) return;
  const [name]=keysToRank.sort((a,b)=>words.indexOf(" "+a+" ")-words.indexOf(" "+b+" "));
  return {name,ids:overviewLaws(name,rows,day,filters).map(row=>row.id)};
}
