/** node --import tsx tools/legal-domain-index.mjs <extracted snapshot> */
import { createHash } from "node:crypto";
import { readFileSync,writeFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync,gzipSync } from "node:zlib";
import { inferDomains, searchDomains } from "../server/modules/legal-reference/services/legal-domains.ts";
const root=process.argv[2];
const catalog=JSON.parse(gunzipSync(readFileSync("server/assets/legal/catalog-20260723.json.gz")));
const manifestBytes=readFileSync(join(root,"manifest.json"));
const hash=b=>createHash("sha256").update(b).digest("hex");
if(hash(manifestBytes)!==catalog.digest) throw Error("Unexpected snapshot");
const manifest=JSON.parse(manifestBytes);
const pending=new Set(),hints={};
for(const row of catalog.entries) {
  const labels=searchDomains(row);
  if(labels.length) hints[row.id]=labels;
  else if(!row.field || row.field==="Chưa phân loại") pending.add(row.id);
}
const total=pending.size;
let inferred=0;
for(let i=0;i<171;i++) {
  const file="rag/"+String(i).padStart(3,"0")+".jsonl.gz";
  const packed=readFileSync(join(root,file));
  if(hash(packed)!==manifest[file].sha256) throw Error(file);
  const data=gunzipSync(packed);
  let start=0;
  while(start<data.length) {
    let end=data.indexOf(10,start);
    if(end<0) end=data.length;
    const id=data.toString("utf8",start,Math.min(start+100,end)).match(/^\{"id":"([^"]+)"/)?.[1];
    const pos=start;
    start=end+1;
    if(!pending.delete(id)) continue;
    const row=JSON.parse(data.toString("utf8",pos,end));
    if(row.status!=="effective") throw Error(id);
    // Only promote a hint repeated across separate articles, never a single citation.
    const mentions=new Map();
    for(const p of row.chunks.slice(0,24)) {
      if(!p.article) continue;
      for(const label of inferDomains(p.text.slice(0,400))) {
        const articles=mentions.get(label) ?? new Set();
        articles.add(p.article);
        mentions.set(label,articles);
      }
    }
    const ranked=[...mentions].filter(([,v])=>v.size>=2).sort((a,b)=>b[1].size-a[1].size);
    if(ranked.length && ranked.length<=3) {
      hints[id]=ranked.map(([label])=>label);
      inferred++;
    }
  }
}
if(pending.size) throw Error("Missing records");
console.log({total,inferred,unassigned:total-inferred});
writeFileSync("server/assets/legal/domains-20260723.json.gz",gzipSync(JSON.stringify({digest:catalog.digest,hints}),{level:9}));
