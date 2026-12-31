/** Offline source-routing regression. Uses the real catalog, no LLM or network. */
import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { inferDomains } from "../server/modules/legal-reference/services/legal-domains.ts";
import { researchIndex, normalizeLegal, headingTarget } from "../server/modules/legal-reference/services/legal-research.ts";
import { relations } from "../server/modules/legal-reference/services/legal-relations.ts";

process.env.LEGAL_SEMANTIC_SEARCH="false";
const catalog=JSON.parse(gunzipSync(readFileSync("server/assets/legal/catalog-20260723.json.gz"))).entries;
const {hints}=JSON.parse(gunzipSync(readFileSync("server/assets/legal/domains-20260723.json.gz")));
const labels=catalog.map(row=>({id:row.id,official:row.field,domains:hints[row.id] ?? [],titleHints:inferDomains(row.title)}));
const missing=labels.filter(r=>!r.official || r.official==="Chưa phân loại");
const {partial,links,flags}=await relations();
const report={
  documents:catalog.length,missingOfficial:missing.length,inferred:missing.filter(r=>r.domains.length).length,
  unassigned:missing.filter(r=>!r.domains.length).length,
  fromBody:missing.filter(r=>r.domains.length && !r.titleHints.length).length,
  partial:Object.keys(partial).length,articles:Object.values(partial).flat().length,
  withoutArticle:Object.values(partial).filter(a=>!a.length).length,
  flagged:Object.values(flags).reduce((n,v)=>n+Object.keys(v).length,0),
  links:Object.values(links).flat().length,
};
console.log(report);
if(catalog.length!==53204 || report.partial!==4967) throw Error("Incomplete dataset");
const {topics}=await researchIndex();
const allowed=new Set(topics.map(([id])=>id));
const titles=new Map(catalog.filter(row=>allowed.has(row.id)).map(row=>[row.id,row.title]));
const counts=new Map();
for(const [,,text] of topics) {
  const key=normalizeLegal(text);
  counts.set(key,(counts.get(key)??0)+1);
}
// Sample unique, untruncated headings across the full set of indexed laws.
// The questions omit all article numbers, document symbols and source IDs.
const population=topics.filter(([id,,text])=>titles.has(id) && counts.get(normalizeLegal(text))===1 &&
  text.length<97 && normalizeLegal(text).split(" ").length>=4 && !/[0-9;:\n]/.test(text));
const results=[];
for (let i=0;i<Math.min(population.length,1200);i++) {
  const [id,article,topic]=population[Math.floor(i*population.length/Math.min(population.length,1200))];
  for(const [style,query] of [["professional","Căn cứ pháp lý về "+topic+"?"],["casual","Cho mình hỏi về "+topic+" thì xem điều nào?"]]) {
    const hit=await headingTarget(query,allowed,undefined,titles);
    results.push({style,query,id,article,hit,ok:hit?.ids?.[0]===id && hit.articles?.[0]===article});
  }
}
for(const style of ["professional","casual"]) {
  const subset=results.filter(r=>r.style===style);
  console.log(style,subset.filter(r=>r.ok).length,"/",subset.length);
  if(subset.length<1000 || subset.some(r=>!r.ok)) process.exitCode=1;
}
if(process.argv[2]) writeFileSync(process.argv[2],JSON.stringify({report,labels,results}));
