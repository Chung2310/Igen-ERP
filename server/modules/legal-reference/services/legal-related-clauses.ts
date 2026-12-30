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
