import {normalizeLegal} from "./legal-research";

// Resolve only a direct, same-article reference against an already authorized
// pool. Never infer that the same clause number in a different edition applies.
type Passage = {
  referenceId?: string; sourceUrl:string; symbol:string; versionNumber:number;
  article?:string; clause?:string; point?:string; text:string;
};
export function relatedClauses<T extends Passage>(selected:T[], pool:T[]) {
  const extra:T[]=[];
  for (const row of selected) {
    if (!row.article || !row.sourceUrl || !row.referenceId) continue;
    const same = pool.filter(r=>r.referenceId===row.referenceId && r.versionNumber===row.versionNumber &&
      r.symbol===row.symbol && r.article===row.article && r.sourceUrl===row.sourceUrl);
    const add=(clause:string, point?:string)=>{
      const hit=same.find(r=>r.clause===clause && (r.point||"")===(point||""));
      if(hit && ![...selected,...extra].some(r=>r.referenceId===hit.referenceId && r.article===hit.article &&
          r.clause===hit.clause && r.point===hit.point && r.text===hit.text)) extra.push(hit);
    };
    if(row.point && row.clause) add(row.clause);
    for(const [,point,clause] of row.text.toLowerCase().matchAll(/(?:điểm\s+([a-zđ])\s+)?khoản\s+(\d+[a-z]?)\s+điều\s+này/gu)){
      add(clause);
      if(point) add(clause,point);
    }
    if(extra.length>=6) break;
  }
  return extra.slice(0,6);
}

// A matching exception can be stored in a point whose parent contains
// the obligation. Keep the pair together regardless of lexical hit order.
export function activityExceptions<T extends Passage>(pool:T[],focus:string) {
  const term=normalizeLegal(focus);
  if(term.split(" ").length<2) return [];
  const key=(row:T)=>JSON.stringify([row.referenceId,row.sourceUrl,row.symbol,row.versionNumber,row.article,row.clause]);
  const rules=new Map(pool.filter(r=>r.referenceId && r.sourceUrl && r.article && r.clause && !r.point &&
    /\b(?:phai|khong duoc|chi duoc)\b.+\btru (?:cac )?truong hop sau(?: day)?$/.test(normalizeLegal(r.text)))
    .map(r=>[key(r),r]));
  return pool.flatMap(point=>{
    const rule=rules.get(key(point));
    return rule && point.point && (" "+normalizeLegal(point.text)+" ").includes(" "+term+" ") ? [{rule,point}] : [];
  });
}

type CurrentPassage = Passage & {citation:string;status:string;effectiveDate?:string;issueDate?:string;researchDates?:string[]};

// Narrow, source-only rendering of a complete obligation with an explicit
// exception list. Never infer eligibility from an individual list item.
export function prerequisiteSummary<T extends CurrentPassage>(rule:T,point:T,day:string,focus:string) {
  if(!activityExceptions([rule,point],focus).length || ![rule,point].every(row=>
    row.status==="effective" && row.effectiveDate && row.effectiveDate<=day &&
    (!row.issueDate || row.issueDate<=day) && row.researchDates?.length===1 && row.researchDates[0]===day)) return;
  const match=rule.text.trim().match(/^Trước khi ([\p{L} ]{3,80}), ([\p{L} ]{3,50}) phải có ([\p{L} ]{3,80}),? trừ các trường hợp sau đây:$/u);
  if(!match || /\b(?:khong|neu|khi co|tru khi|chi khi|nhung|tuy nhien|hoac|theo|thay the|bo sung|sua doi|bai bo)\b/.test(normalizeLegal(match.slice(1).join(" ")))) return;
  const [,action,actor,requirement]=match;
  const base="Nếu không thuộc trường hợp ngoại lệ, "+actor+" phải có "+requirement+" trước khi "+action+" "+rule.citation+".";
  const subject=point.text.match(/[\p{L}\p{M}]+/gu) ?? [];
  const words=normalizeLegal(focus).split(" ");
  const start=subject.findIndex((_,i)=>normalizeLegal(subject.slice(i,i+words.length).join(" "))===words.join(" "));
  if(start<0) return;
  const label=subject.slice(start,start+words.length).join(" ");
  const tail=normalizeLegal(point.text).split(words.join(" ")).at(-1) ?? "";
  if(!/\b(?:co|voi|khi|neu)\b.*\b(?:duoi|tren|toi da|toi thieu|tu|khong qua)\b/.test(tail)) return;
  const measures=Array.from(point.text.slice(point.text.toLocaleLowerCase("vi").indexOf(label.toLocaleLowerCase("vi"))+label.length)
    .matchAll(/(?:có|với) ([\p{L} ]{3,40}?) (?:dưới|trên|tối đa|tối thiểu|không quá) \d+/giu),m=>m[1]);
  if(/\bkhu vuc\b/.test(tail)) measures.push("vị trí");
  const ask=measures.length ? " Bạn cho biết thêm về "+measures.slice(0,3).join(", ")+" để đối chiếu được không?" : "";
  return base+"\n\nCó ngoại lệ liên quan đến “"+label+"”, nhưng chỉ biết loại này thì chưa đủ để kết luận "+point.citation+"."+ask;
}
