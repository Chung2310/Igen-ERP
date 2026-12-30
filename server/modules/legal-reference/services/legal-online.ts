import mongoose from "mongoose";
import { ministry, request, SourceUnavailable } from "./legal-official";
import { blockedSourceIds, ministryDirectory, sharedCatalog } from "./legal-seed";
import { reviewRecords } from "./legal-approved";
import { eligible } from "./legal-natural";
import { expandLegal, normalizeLegal } from "./legal-research";
import { normalizeSymbol, parseReference } from "./legal-target";
import { extractLegalText, splitLegalStructure, scoreLegalMatch } from "./legal-reference.service";
import { relatedClauses } from "./legal-related-clauses";
import { date } from "./legal-review";

type Entry=Awaited<ReturnType<typeof ministryDirectory>>[number];
type Filters={jurisdiction?:string;field?:string;authority?:string};
const publicId=/^(?:\d{1,12}|[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12})$/i;
const stamp=(v:unknown)=>typeof v==="string" && /^\d{4}-\d\d-\d\d(?:T00:00:00(?:\.0+)?)?$/.test(v) && date(v.slice(0,10)) ? v.slice(0,10) : "";
const key=(s:unknown)=>typeof s==="string"?s.normalize("NFC").trim().toUpperCase().replace(/\s+/g," "):"";

// Never send the raw question, a supplied URL or any customer identifier.
// Search locally for identifiers. Only the public document ID leaves the server.
export async function readOfficialPassages(row:Entry,day:string,query:string,read:(url:string)=>Promise<string>) {
  if (!publicId.test(row.id) || row.sourceUrl!==ministry+row.id || !row.issueDate || row.status!=="effective") return [];
  const payload=JSON.parse(await read(ministry+row.id));
  const doc=payload?.data;
  if(payload?.success!==true || !doc || String(doc.id)!==row.id || doc.status!=="Publish" ||
    (doc.lang && doc.lang!=="vi") || doc.docGroup!=="VBQPPL" || doc.isConsolidatedDocument || doc.hasClauseRelation ||
    doc.effStatus?.code!=="CHL" || doc.effStatus?.name!=="Còn hiệu lực" ||
    !key(row.symbol) || key(doc.docNum)!==key(row.symbol) || stamp(doc.issueDate)!==row.issueDate ||
    !key(row.issuingAuthority) || key(doc.agencyName)!==key(row.issuingAuthority) ||
    doc.documentIssues?.length!==1 || key(doc.documentIssues[0].agencyName)!==key(row.issuingAuthority) ||
    !stamp(doc.effFrom) || stamp(doc.effFrom)!==row.effectiveDate || row.effectiveDate>day || row.issueDate>row.effectiveDate ||
    (doc.effTo && stamp(doc.effTo)<=day) || !doc.hasContent || String(doc.documentContent?.id)!==row.id ||
    typeof doc.documentContent.content!=="string") return [];
  const chunks=splitLegalStructure(await extractLegalText(Buffer.from(doc.documentContent.content),"official.html"));
  const ref=parseReference(query);
  const term=expandLegal(query);
  const pool=chunks.map(chunk=>{
    const score=scoreLegalMatch(term,chunk.text,row.title);
    return {...chunk,referenceId:row.id,sourceUrl:row.sourceUrl,symbol:row.symbol,title:typeof doc.title==="string" && doc.title.trim() ? doc.title.slice(0,500) : row.title,
      issueDate:row.issueDate,effectiveDate:row.effectiveDate,issuingAuthority:row.issuingAuthority,
      field:row.field,status:row.status,versionNumber:1,score,keywordScore:score,embeddingScore:0,online:true};
  });
  const ranked=pool.filter(s=>s.article && s.text.trim() && (ref.articles?.length ?
    ref.articles.includes(s.article) : s.score>=0.35)).sort((a,b)=>b.score-a.score).slice(0,ref.articles?.length ? 5 : 3);
  return ranked.concat(relatedClauses(ranked,pool)).slice(0,5);
}

const titleWords = new WeakMap<Entry,Set<string>>();
const words=(s:string)=>new Set(normalizeLegal(s).split(" ").filter(w=>w.length>1 && !/^(?:cac|nhung|theo|quy|dinh|cho|ve|viec|luat|nay|nhat|moi|cua|toi|co|khong|duoc|can|phai|nam|khi|bao|nhieu|dieu|van|ban|thu|tuc|huong|dan)$/.test(w)));
export function publicCandidates(rows:Entry[],query:string,day:string,filters:Filters) {
  const ref=parseReference(query);
  if(ref.multipleLinks || ref.symbols.length>1 || ref.code || ref.title) return [];
  const terms=words(expandLegal(query));
  const pinned=ref.symbols.length || ref.sourceUrl;
  if(!pinned && (terms.size<2 || ref.articles?.length)) return [];
  const ranked=rows.flatMap(row=>{
    if(row.status!=="effective" || !row.issueDate || row.issueDate>day || !eligible(row,day,filters) ||
      (row.jurisdiction==="local" && !ref.sourceUrl && !filters.authority) ||
      (ref.sourceUrl && row.sourceUrl!==ref.sourceUrl) ||
      (ref.issueDate && row.issueDate!==ref.issueDate) ||
      (ref.symbols.length && normalizeSymbol(row.symbol)!==normalizeSymbol(ref.symbols[0]))) return [];
    if(pinned) return [{row,score:1}];
    let title=titleWords.get(row);
    if(!title) { title=words(row.title); titleWords.set(row,title); }
    const count=[...terms].filter(w=>title!.has(w)).length;
    return count>=Math.max(2,Math.ceil(terms.size*0.55)) ? [{row,score:count/terms.size+count/(title.size+1)}] : [];
  }).sort((a,b)=>b.score-a.score || b.row.effectiveDate.localeCompare(a.row.effectiveDate));
  if(pinned && ranked.length!==1) return [];
  return ranked.slice(0,3).map(x=>x.row);
}

let pausedUntil=0;
const pending=new Map<string,Promise<string>>();
async function officialRead(url:string) {
  const existing=pending.get(url);
  if(existing) return existing;
  if(Date.now()<pausedUntil || pending.size>=8) throw new Error("Nguồn đang bận");
  const task=request(url,undefined,AbortSignal.timeout(4500)).catch(error=>{
    if(error instanceof SourceUnavailable && error.retryMs) pausedUntil=Date.now()+error.retryMs;
    throw error;
  }).finally(()=>pending.delete(url));
  pending.set(url,task);
  return task;
}

export async function onlineEvidence(query:string,day:string,filters:Filters) {
  if(process.env.LEGAL_ONLINE_LOOKUP==="false" || !mongoose.connection.db ||
    day!==new Date(Date.now()+7*3600000).toISOString().slice(0,10)) return [];
  const rows=await ministryDirectory();
  const seeds=publicCandidates(rows,query,day,filters);
  const more=await discoverOfficialIds(query,rows,seeds,day,filters).catch(()=>[]);
  const candidates=[...new Map([...seeds.slice(0,1),...more,...seeds].map(row=>[row.id,row])).values()].slice(0,3);
  if(parseReference(query).symbols.length && candidates.length!==1) return [];
  if(!candidates.length) return [];
  const catalog=await sharedCatalog();
  const blocked=await blockedSourceIds(candidates.map(r=>r.id));
  const results=await Promise.all(candidates.map(async row=>{
    if(blocked.has(row.id) || catalog.versions.has(row.id) || catalog.rows.some(r=>r.symbol===row.symbol &&
       (r.status!=="effective" || r.sourceUrl!==row.sourceUrl || r.effectiveDate!==row.effectiveDate))) return [];
    const held=await reviewRecords().findOne({$or:[{symbol:row.symbol},{sourceUrl:row.sourceUrl}]},{projection:{_id:1},maxTimeMS:1500});
    if(held) return [];
    return readOfficialPassages(row,day,query,officialRead).catch(()=>[]);
  }));
  return results.flat().sort((a,b)=>b.score-a.score).slice(0,6);
}

let boxPaused=0;
const boxRequests=new Map<string,Promise<Entry[]>>();
// Discover additional IDs with a public phrase only. APIBox results are
// pointers, never evidence. The Ministry must independently confirm each one.
export async function discoverOfficialIds(query:string,rows:Entry[],seeds:Entry[],day:string,filters:Filters) {
  const apiKey=process.env.APIBOX_API_KEY?.trim();
  if(!apiKey || Date.now()<boxPaused || filters.jurisdiction==="local") return [];
  const ref=parseReference(query);
  if(ref.sourceUrl || ref.title || ref.code || ref.symbols.length>1 || (ref.symbols.length && seeds.length)) return [];
  const terms=words(expandLegal(query));
  let phrase=ref.symbols[0] && /^\d{1,4}\/\d{4}\/[a-zđ0-9-]{2,16}$/i.test(ref.symbols[0]) ? ref.symbols[0] : "";
  if(!ref.symbols.length && terms.size>=2) {
    // Match consecutive words of an indexed public title. Never forward raw chat.
    for (const row of seeds.length ? seeds : rows) {
      if(row.jurisdiction==="local") continue;
      const tokens=normalizeLegal(row.title).split(" ");
      for(let i=0;i<tokens.length-1;i++) {
        if(!terms.has(tokens[i]) || !terms.has(tokens[i+1])) continue;
        let j=i+2;
        while(j<tokens.length && j<i+6 && terms.has(tokens[j])) j++;
        const span=tokens.slice(i,j).join(" ");
        if(/^[a-z ]{5,70}$/.test(span) && span.length>phrase.length) phrase=span;
      }
      if(!seeds.length && phrase) break;
    }
  }
  if(!phrase || boxRequests.size>=4) return [];
  let task=boxRequests.get(phrase);
  if(!task) {
    task=(async()=>{
      const {requestApiBox,normalizeApiBoxDocument,ApiBoxHttpError}=await import("./apibox-sync.service");
      try {
        const params=new URLSearchParams({q:phrase,scope:"tw",status:"Còn hiệu lực",page_size:"6"});
        const result=await requestApiBox("search?"+params,apiKey,(url,init)=>fetch(url,{...init,signal:AbortSignal.timeout(2800)}));
        if(!Array.isArray(result.items)) return [];
        const found:Entry[]=[];
        for(const item of result.items.slice(0,6)){
          if(!item || !publicId.test(String(item.id))) continue;
          const d=normalizeApiBoxDocument(item);
          if(!d.issueDate || !d.effectiveDate || !d.issuingAuthority || !d.symbol || !d.title ||
             d.status!=="effective" || d.requiresRelationReview || !/^(?:Chính phủ|Quốc hội|Thủ tướng Chính phủ|Bộ .+)$/u.test(d.issuingAuthority)) continue;
          found.push({id:String(item.id),title:d.title,symbol:d.symbol,issueDate:d.issueDate,effectiveDate:d.effectiveDate,
            issuingAuthority:d.issuingAuthority,field:d.field || "",status:d.status,jurisdiction:d.jurisdiction,sourceUrl:ministry+item.id});
        }
        return found;
      } catch(error) {
        if(error instanceof ApiBoxHttpError && [401,402,403,429].includes(error.status)) {
          const after=error.retryAfter || "";
          boxPaused=Math.max(Date.now()+60000,(/^\d+$/.test(after)?Date.now()+Number(after)*1000:Date.parse(after))||0);
        }
        return [];
      }
    })().finally(()=>boxRequests.delete(phrase));
    boxRequests.set(phrase,task);
  }
  return publicCandidates(await task,query,day,filters);
}
