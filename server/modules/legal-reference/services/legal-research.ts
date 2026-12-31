import { narrativeTerms } from "./legal-narrative";
import { inferDomains, domainOverlap } from "./legal-domains";
import { articleMatch } from "./legal-article-match";
import { spokenHeading, spokenTerms } from "./legal-spoken";
import { semanticHeadings, fuseHeadings } from "./legal-semantic";
import { readFile } from "node:fs/promises";
import { gunzip } from "node:zlib";
import { promisify } from "node:util";

export const normalizeLegal = (s: string) =>
  s
    .normalize("NFD")
    .toLowerCase()
    .replace(/\p{M}/gu, "")
    .replace(/[đð]/g, "d")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

type IndexData = {
  topics: [string, string, string][];
  links: Record<string, [string, string][]>;
  report: Record<string, number>;
};
let pending: Promise<IndexData> | undefined;
export function researchIndex(): Promise<IndexData> {
  return (pending ??= readFile("server/assets/legal/research-20260723.json.gz")
    .then((bytes) => promisify(gunzip)(bytes))
    .then((bytes) => JSON.parse(bytes.toString()) as IndexData)
    .catch((error) => {
      pending = undefined;
      throw error;
    }));
}

const aliases: [RegExp, string][] = [
  [/\b(?:nhap ho khau|nhap khau vao (?:ho|nha))\b/g, "dang ky thuong tru"],
  [/\b(?:khai bao|lam) tam tru\b/g, "dang ky tam tru"],
  [/\b(?:lam giay|lam thu tuc) (khai sinh|khai tu)\b/g, "dang ky $1"],
  [/\b(?:doi y|muon) lay lai don khieu nai\b/g, "rut khieu nai"],
  [/\b(?:lam|thi lam) cong chung vien\b/g, "tieu chuan bo nhiem cong chung vien"],
  [/\b(?:gui|giu ho|giu gium) di chuc\b/g, "nhan luu giu di chuc"],
  [/\b(?:tien coc|dat tien coc)\b/g, "dat coc"],
  [/\b(?:bang lai(?: xe)?|gplx)\b/g, "giay phep lai xe"],
  [/\b(?:ra vien|xuat vien)\b/g, "roi khoi co so kham benh chua benh"],
  [/\b(?:giu ho|giu gium|nho giu)\b/g, "gui giu"],
  [/\bbenh nhan\b/g, "nguoi benh"],
  [/\b(?:nghi ngang|tu y nghi viec|bo viec)\b/g, "don phuong cham dut hop dong lao dong"],
  [/\b(?:duoi viec|cho thoi viec)\b/g, "sa thai cham dut hop dong lao dong"],
  [/\b(?:nghi de|nghi sinh|nghi san)\b/g, "che do thai san"],
  [/\b(?:sang ten dat|sang ten so do|sang ten so hong|mua dat|ban dat)\b/g, "chuyen nhuong quyen su dung dat"],
  [/\b(?:so do|so hong)\b/g, "giay chung nhan quyen su dung dat"],
  [/\b(?:ly di|li di|li hon)\b/g, "ly hon"],
  [/\b(?:bung no|quyt no|khong tra no)\b/g, "nghia vu tra no ben vay"],
  [/\b(?:mo cong ty|lap cong ty)\b/g, "dang ky thanh lap doanh nghiep"],
  [/\bden bu dat\b/g, "boi thuong thu hoi dat"],
  [/\b(?:xay nha|lam nha|cat nha)\b(?! may| xuong| nuoc| hang)/g, "xay dung nha o rieng le"],
  [/\bbhxh\b/g, "bao hiem xa hoi"],
  [/\bbhyt\b/g, "bao hiem y te"],
  [/\b(?:vat|gtgt)\b/g, "gia tri gia tang"],
  [/\btncn\b/g, "thu nhap ca nhan"],
];
export function expandLegal(text: string) {
  const terms = narrativeTerms(normalizeLegal(text));
  if (terms) return normalizeLegal(text + " " + terms);
  const value=aliases.reduce((s, [pattern, value]) => s.replace(pattern, value), normalizeLegal(text));
  if (/\b(?:cho nha|cho can|meo cao|trau huc|bo huc|vat nuoi|suc vat)\b/.test(value)
    && /\b(?:can|cao|huc|gay hai|gay thuong tich|thiet hai)\b/.test(value)
    && /\b(?:den|boi thuong|chiu trach nhiem)\b/.test(value)) {
    return value+" boi thuong thiet hai do suc vat gay ra";
  }
  const damage = /\b(?:den|boi thuong|chiu trach nhiem)\b/.test(value)
    && /\b(?:hong|thiet hai|bi thuong|gay thuong tich)\b/.test(value);
  if (damage && /\bcay\b/.test(value) && /\b(?:do|nga|gay|de)\b/.test(value))
    return value + " boi thuong thiet hai do cay coi gay ra";
  return value;
}
// Restrict semantic candidates to the appropriate field. Avoid accidentally
// applying rules for a special population (e.g. civil servants) to everyone.
export function subjectScope(query: string) {
  const text = expandLegal(query);
  if (/\b(?:vien chuc|cong chuc|quan doi|nuoc ngoai|ngoai quoc|thi thuc|visa|xu phat|muc phat|le phi)\b/.test(text)) return;
  if (/\bthue\b/.test(text.replace(/\bthue (?:nha|tro|phong|can ho|tai san)\b/g, ""))) return;
  // A concrete legal transaction is more specific than a background role
  // (for example spouses can be applicants in an adoption procedure).
  if (/\b(?:nhan con nuoi|nuoi con nuoi)\b/.test(text)) return /nuoi con nuoi/;
  if (/\bbao luc gia dinh\b/.test(text)) return /bao luc gia dinh/;
  if (/\b(?:dang ky|gia han|xoa dang ky) (?:tam|thuong) tru\b/.test(text)
    && !/\b(?:khai sinh|khai tu|can cuoc|ho chieu)\b/.test(text)) return /cu tru/;
  if (/\b(?:khai sinh|khai tu)\b/.test(text) && !/\b(?:thuong tru|tam tru|bao hiem)\b/.test(text)) return /ho tich/;
  if (/\bgiay phep lai xe\b/.test(text) && /\bdiem\b/.test(text)) return /an toan giao thong duong bo/;
  if (/\b(?:hoc sinh|vao lop|nhap hoc)\b/.test(text) && /\btuoi\b/.test(text)) return /luat giao duc\b/;
  if (/\b(?:benh an|kham benh|chua benh|nguoi benh)\b/.test(text) && !/\bbao hiem\b/.test(text))
    return /kham benh chua benh/;
  if (/\bdat coc\b/.test(text) && !/\b(?:dau gia|kinh doanh bat dong san|du an)\b/.test(text)) return /dan su/;
  if (/\bcay coi gay ra\b/.test(text)) return /dan su/;
  if (/\bcong chung\b/.test(text)) return /cong chung/;
  if (/\b(?:thoa thuan trong tai|trong tai thuong mai|hoi dong trong tai)\b/.test(text)) return /trong tai thuong mai/;
  if (/\b(?:gui giu di chuc|luu giu di chuc)\b/.test(text)) return /cong chung|dan su/;
  if (/\b(?:ly hon|vo chong|thoi ky hon nhan|dieu kien ket hon)\b/.test(text)) return /hon nhan va gia dinh/;
  if (/\b(?:tra no|ben vay|vay tien|(?:muon|thue|tang cho|vay) tai san|suc vat gay ra|di chuc|thua ke|giao dich dan su)\b/.test(text)) return /dan su/;
  if (/\b(?:sa thai|cham dut hop dong lao dong)\b/.test(text)) return /^(?:bo luat lao dong|nghi dinh .* lao dong)/;
  if (/\bthai san\b/.test(text)) return /bao hiem xa hoi|bo luat lao dong/;
  if (/\bquyen su dung dat\b/.test(text)) return /dat dai|quyen su dung dat/;
  if (/\b(?:khoi cong xay dung|giay phep xay dung|xay dung nha o rieng le)\b/.test(text))
    return /luat xay dung|giay phep xay dung/;
}

export function asksForList(query: string) {
  return /\b(?:nhung|liet ke|bao gom|gom cac|cac (?:quyen|nghia vu|dieu kien|truong hop|hanh vi))\b/.test(normalizeLegal(query));
}

const stop = new Set(
  "cho toi cua la va khi thi nhu nao duoc khong co the can xin hay tu neu muon hoi nay quy dinh viec vay theo nam sau ve phai voi tai luat dieu khoan phap bao nhieu trong truong hop mot nhung gi".split(
    " ",
  ),
);
function features(s: string) {
  const words = s.split(" ");
  const result = new Set<string>();
  words.forEach((w, i) => {
    if (!w || /^\d+$/.test(w) || stop.has(w)) return;
    result.add(w);
    if (i && !stop.has(words[i - 1])) result.add(words[i - 1] + " " + w);
  });
  return [...result];
}

// Translate the requested aspect into heading vocabulary. Match it only
// alongside a subject from the question. Never synthesize a document or article.
function headingHints(text: string): string[] {
  const cues: string[] = [];
  if (/\b(?:can nop|nop gi|giay to|ho so(?! benh an)|chuan bi gi)\b/.test(text)) cues.push("ho so", "thu tuc");
  if (/\b(?:trach nhiem|ai phai)\b/.test(text)) cues.push("trach nhiem");
  if (/\b(?:can dang ky|phai dang ky|bat buoc|dieu kien|dap ung)\b/.test(text)) cues.push("dieu kien");
  if (/\b(?:khi nao|truong hop nao|can cu nao)\b/.test(text)) cues.push("can cu");
  if (/\b(?:con bao nhieu ngay|thoi hieu|het han khoi kien)\b/.test(text)) cues.push("thoi hieu");
  if (/\b(?:duoc mien|mien giay phep|quy dinh chung)\b/.test(text)) cues.push("quy dinh chung");
  if (/\b(?:o dau|tai nha|tan noi|ngoai tru so|dia diem)\b/.test(text)) cues.push("dia diem");
  if (/\b(?:bao tin|to giac|bao .+ o dau|trinh bao)\b/.test(text)) cues.push("bao tin", "to giac");
  const action = text.match(/\b(?:gui giu|tu choi|rut lai|huy phan quyet|bao hanh|gia han)\b/);
  if (action) cues.push(action[0]);
  if (/\b(?:ai|nguoi nao|doi tuong nao)\b/.test(text)) cues.push("nguoi duoc");
  if (/\b(?:do tuoi|tuoi nao)\b/.test(text)) cues.push("do tuoi");
  if (/\b(?:cham soc|nuoi|giao con)\b/.test(text) && /\bly hon\b/.test(text)) cues.push("nuoi duong");
  if (/\bboi thuong thiet hai\b/.test(text)) cues.push("boi thuong thiet hai");
  if (/\b(?:tru diem|phuc hoi diem|con diem)\b/.test(text)) cues.push("diem cua");
  return cues;
}

// Sparse TF-IDF vectors over legal headings. Build postings once per process.
function buildTopics(index: IndexData) {
  const postings = new Map<string, number[]>(),
    lengths: number[] = [],
    headings: string[] = [],
    wordCounts: number[] = [];
  index.topics.forEach(([, , title], i) => {
    const normalized = normalizeLegal(title);
    headings.push(normalized);
    const terms = features(normalized);
    wordCounts.push(terms.filter(term => !term.includes(" ")).length);
    lengths.push(terms.length);
    for (const term of terms) {
      const list = postings.get(term) ?? [];
      list.push(i);
      postings.set(term, list);
    }
  });
  return { postings, lengths, headings, wordCounts };
}
let vectors: ReturnType<typeof buildTopics> | undefined;
export async function headingTarget(query: string, allowed: Set<string>, preferredIds?: string[], lawTitles?: Map<string, string>) {
  // Use the final, self-contained question for heading scores. The full
  // narrative still determines scope, safety constraints and answer context.
  const last = query.trim().split(/[.!?]\s+|\n+/).at(-1) ?? "";
  const focus = normalizeLegal(last);
  const separate = last !== query.trim() && focus.split(" ").length >= 6
    && !/\b(?:cau hoi tiep|vay|chuyen do|viec do|truong hop nay|nhu the|nhu vay|luc do|noi tren)\b/.test(focus)
    && !/\b(?:ngoai tru|nuoc ngoai|mien|ngoai le|khong|chua|\d+)\b/.test(normalizeLegal(query.slice(0, -last.length)));
  const expanded = spokenTerms(expandLegal(separate ? last : query));
  const data = await researchIndex();
  // A direct heading lookup can include introductory wording. Keep the
  // entire requested subject and require a unique match among eligible laws.
  const raw = normalizeLegal(query);
  const lookup = raw.replace(/^(?:de nghi |xin |cho toi |cho minh |cho em )?(?:hoi ve|tim hieu ve|tra cuu (?:quy dinh )?ve|can cu phap ly ve|quy dinh nao dieu chinh(?: van de)?|dieu luat nao quy dinh ve) /, "")
    .replace(/ (?:duoc quy dinh (?:nhu the nao|ra sao|o dieu nao)|thi xem dieu nao|thi xem o dau)$/, "");
  if (lawTitles && lookup.split(" ").length >= 3) {
    const names = (vectors ??= buildTopics(data)).headings;
    const hits = data.topics.filter(([id],i) => allowed.has(id) && (names[i] === lookup ||
      (names[i].length >= 100 && names[i].startsWith(lookup + " "))));
    if (hits.length === 1) return {ids:[hits[0][0]], articles:[hits[0][1]], listArticle:true};
    // Some indexed headings include the beginning of the article body.
    // Keep competing readings from the same law for downstream assessment.
    const exact=hits.filter(([, ,title])=>normalizeLegal(title)===lookup);
    if (exact.length===1 && hits.every(([id])=>id===exact[0][0])) {
      const repeated=hits.filter(([, ,title])=>normalizeLegal(title).startsWith(lookup+" "+lookup+" "));
      const alternatives=hits.length<=3 ? hits : repeated;
      return {ids:[exact[0][0]],articles:[...new Set([exact[0][1],...alternatives.map(([,a])=>a)])].slice(0,3),listArticle:true};
    }
  }
  const focused = spokenHeading(expanded, data.topics, (vectors ??= buildTopics(data)).headings, allowed);
  if (focused) return focused;
  // In a narrative the question can be much shorter than the background.
  // Only narrow to an exact, unique heading within the already allowed laws.
  const action = expanded.match(/\b(?:co phai|co can|bat buoc phai|co duoc) (.{5,90}?) (?:hay )?khong$/)?.[1];
  if (action && !/\b(?:nguoi nuoc ngoai|ngoai quoc|xu phat|muc phat|mien|ngoai le|va|hoac)\b/.test(expanded)) {
    const titles = new Set(["dieu kien " + action, "dieu kien de " + action]);
    const data = await researchIndex();
    const { headings } = (vectors ??= buildTopics(data));
    const hits = data.topics.filter(([id], i) => allowed.has(id) && titles.has(headings[i]));
    if (hits.length === 1) return { ids:[hits[0][0]], articles:[hits[0][1]], listArticle:true };
  }
  const asksWhere = /\b(?:o dau|co quan nao|noi nao)\b/.test(expanded);
  const asksDuration = /\b(?:bao lau|may ngay|bao nhieu ngay)\b/.test(expanded);
  const cues = headingHints(last !== query.trim() ? spokenTerms(expandLegal(last)) : expanded);
  // A registration attached to a place of origin is background. Only
  // discount it when a different action is explicitly requested later.
  const rankingText = /\b(?:va|hay|hoac|so sanh|phan biet|ca hai|khac nhau|cau hoi tiep)\b/.test(expanded)
    ? expanded
    : expanded.replace(/\bnoi (?:da )?dang ky (tam|thuong) tru\b(?=.+\b(?:can|phai|muon|xin|duoc) dang ky (?!\1 )(?:tam|thuong) tru\b)/, " ");
  const subject = rankingText.replace(/\b(?:o dau|co quan nao|noi nao|bao lau|may ngay|bao nhieu ngay|lam sao|lam the nao|nhu the nao)\b/g, " ")
    .replace(/\s+/g, " ").trim();
  // Context words can swamp a legal phrase in a conversational question.
  // Strip filler for ranking only. Keep the original query for analysis.
  const terms = features(subject.replace(/\b(?:toi|minh|nha toi|bay gio|giup toi|cho hoi|muon|xin hoi|co the|lam gi|nhu vay|dung khong|ra sao|hay khong|de lam|cho be)\b/g, " ").trim());
  const question = " " + subject + " ";
  const requested = expanded.match(/\b(?:can|phai|muon|xin|duoc) (dang ky (?:tam|thuong) tru)\b/)?.[1];
  if (terms.length < 2 || !allowed.size) return;
  const [index,semantic] = await Promise.all([researchIndex(),semanticHeadings(query,allowed)]);
  const { postings, lengths, headings, wordCounts } = (vectors ??= buildTopics(index));
  const scores = new Map<number, number>();
  let total = 0;
  for (const term of terms) {
    const hits = postings.get(term);
    if (!hits) continue;
    const weight = Math.log(1 + index.topics.length / hits.length) * (term.includes(" ") ? 2 : 1);
    total += weight;
    for (const i of hits) if (allowed.has(index.topics[i][0])) scores.set(i, (scores.get(i) ?? 0) + weight);
  }
  const significant = terms.filter((term) => !term.includes(" "));
  const wanted = inferDomains(query);
  const domainWeights=new Map<string,number>();
  if (wanted.length && lawTitles) for (const [id,title] of lawTitles) {
    if (allowed.has(id)) domainWeights.set(id,1+domainOverlap(wanted,{title})/2);
  }
  const priority = new Map<number, number>();
  const exactHeadings = new Set<number>();
  const scope = subjectScope(query);
  const phrases = cues.length ? terms.filter(t => t.includes(" ")).map(t => " " + t + " ") : [];
  const literalQuery=" "+raw+" ";
  const ranked = [...scores]
    .filter(([i, score]) => {
      const title = " " + headings[i] + " ";
      // Reward an uninterrupted heading regardless of the way the request
      // is phrased. Keep normal scope, qualifier and coverage checks in force.
      const literalHeading = wordCounts[i]>=2 && literalQuery.includes(title) && headings[i].split(" ").length>=4 &&
        wordCounts[i]>=significant.length*0.5 &&
        !/\b(?:ngoai le|tru khi|khong|mien|cam|thoi han|bao lau|o dau|bao nhieu|nuoc ngoai|tre em|ngoai tru|hoac|va|\d+)\b/.test(literalQuery.replace(title," "));
      const cue = cues.length ? cues.filter(c => title.includes(" " + c + " ")) : cues;
      const scoped = !!scope;
      const focused = cue.length > 0 && ((scoped && score >= total * 0.1) ||
        phrases.some(p => title.includes(p)));
      // Some headings contain the beginning of the body. A cue in the
      // opening words is stronger evidence than a mention in that excerpt.
      const leading = focused && cue.some(c => title.indexOf(" " + c + " ") <= 32);
      const head = leading && cue.some(c => title.startsWith(" " + c + " "));
      const short = scoped && wordCounts[i] >= 2 && question.includes(title);
      if (!short && !focused && score < total * 0.42) {
        // Preserve a distinctive compound term when the user adds background.
        if (significant.length < 4 || !/\b(?:toi|minh|co the|duoc khong|phai|muon|bao lau|may ngay)\b/.test(expanded) || score < total * 0.25 ||
          !terms.some(term => term.includes(" ") && (postings.get(term)?.length ?? 100) <= 6 &&
            (" " + headings[i] + " ").includes(" " + term + " "))) return false;
      }
      const hits = significant.filter((term) => title.includes(" " + term + " ")).length;
      if (hits < 2 && !(focused && scoped && hits > 0)) return false;
      // Prefer the whole subject over a narrower topic with the same vocabulary.
      const words = wordCounts[i];
      const exact = significant.length >= 3 && hits === significant.length && words === hits;
      if (exact) exactHeadings.add(i);
      const completeHeading = words >= 3 && question.includes(title) && words >= significant.length * 0.6;
      const prefix = significant.length >= 3 && title.startsWith(" " + expanded.replace(/ (?:la gi|nhu the nao)$/, "") + " ");
      const intent = (asksWhere && title.startsWith(" tham quyen ")) || (asksDuration && title.startsWith(" thoi han "));
      const coverage = hits / significant.length;
      const length = intent || focused ? Math.min(lengths[i], 12) : lengths[i];
      const emphasis = focused ? (head ? 6 : leading ? 3 : 1) + cue.length : 1;
      const action = requested && title.includes(" " + requested + " ") ? 2 : 1;
      const objective = short && wordCounts[i] === 2 ? 3 : 1;
      const evidence = focused && leading ? Math.max(coverage, 0.55) : coverage;
      priority.set(i, score * evidence * emphasis * action * objective * (domainWeights.get(index.topics[i][0]) ?? 1)
        * (literalHeading ? 5 : intent ? 3 : exact ? 1.6 : completeHeading ? 3 : prefix ? 1.35 : 1) / Math.sqrt(5 + length));
      return true;
    })
    .sort(([a], [b]) => priority.get(b)! - priority.get(a)!);
  if (lawTitles && !exactHeadings.size) {
    const evidence = await articleMatch(raw, index.topics, headings, allowed);
    if (evidence) {
      // Keep a complementary heading in the same law when the body
      // emphasizes the facts and the heading names the requested remedy.
      const first = ranked[0]?.[0];
      if (first !== undefined && index.topics[first][0] === evidence.ids[0]) {
        const literal = cues.filter(c => (" " + raw + " ").includes(" " + c + " "));
        const direct = ranked.slice(0, 3).find(([i]) => index.topics[i][0] === evidence.ids[0] &&
          literal.some(c => (" " + headings[i] + " ").includes(" " + c + " ")));
        const [best, ...rest] = evidence.articles;
        const heading = index.topics[direct?.[0] ?? first][1];
        evidence.articles = [...new Set([best, heading, index.topics[first][1], ...rest])].slice(0, 3);
      }
      return fuseHeadings(evidence,semantic,index.topics,!!scope);
    }
  }
  // A title match in another document may be weaker than the actual
  // article heading. Require a unique high-coverage match across laws.
  if (preferredIds && ranked.length && !preferredIds.includes(index.topics[ranked[0][0]][0])) {
    const [first, best] = ranked[0];
    const id = index.topics[first][0];
    const heading = " " + headings[first] + " ";
    const title = " " + normalizeLegal(lawTitles?.get(id) ?? "") + " ";
    const fullHeading = wordCounts[first] >= 3 && question.includes(heading);
    if (!fullHeading && best < total * 0.8) return;
    if (!terms.some(t => t.includes(" ") && heading.includes(" " + t + " "))) return;
    if (!significant.every(t => heading.includes(" " + t + " ") ||
      (fullHeading && (t === "tren" || title.includes(" " + t + " "))))) return;
    if (ranked.some(([i]) => index.topics[i][0] !== id && priority.get(i)! >= priority.get(first)! * 0.9)) return;
  }
  if (!ranked.length) return fuseHeadings(undefined,semantic,index.topics,!!subjectScope(query));
  const id = index.topics[ranked[0][0]][0];
  // For a unique matching heading, preserve short clauses which omit the subject.
  if (asksForList(query) && exactHeadings.size === 1 && exactHeadings.has(ranked[0][0])) {
    return { ids: [id], articles: [index.topics[ranked[0][0]][1]], listArticle: true };
  }
  const bestPriority = priority.get(ranked[0][0])!;
  const articles = ranked
    .filter(([i, n]) => index.topics[i][0] === id && (i === ranked[0][0] ||
      (priority.get(i)! >= bestPriority * 0.32 && n >= ranked[0][1] * 0.75)))
    .slice(0, 3)
    .map(([i]) => index.topics[i][1]);
  return fuseHeadings({ ids: [id], articles },semantic,index.topics,!!subjectScope(query));
}

export function verifyCitations<
  T extends { citation: string; text: string; symbol: string; article?: string; effectiveDate?: string },
>(answer: string, sources: T[]) {
  const refs: string[] = answer.match(/\[\d+\]/g) ?? [];
  const used = sources.filter((s) => refs.includes(s.citation));
  if (!used.length || refs.some((ref) => !used.some((s) => s.citation === ref))) return [];
  const evidence = used
    .map(
      (s) => s.symbol + " " + s.article + " " + s.text + " " + (s.effectiveDate?.split("-").reverse().join("/") ?? ""),
    )
    .join(" ");
  const claims: string[] =
    answer.match(/\b\d+\/\d{4}\/[\p{L}\d-]+|Điều\s+\d+[a-z]?|\b\d+(?:[.,]\d+)*\s*(?:%|đồng|triệu|tỷ)/giu) ?? [];
  const normalized = " " + normalizeLegal(evidence.replace(/%/g, " phan tram ")) + " ";
  if (claims.some((c) => !normalized.includes(" " + normalizeLegal(c.replace(/%/g, " phan tram ")) + " "))) return [];
  return used;
}
