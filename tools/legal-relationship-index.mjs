import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { gzipSync, gunzipSync } from "node:zlib";

// Only identifiers, relation labels and article numbers. No unreviewed text
// is copied into the published search index.
const root=process.argv[2];
const hash=bytes=>createHash("sha256").update(bytes).digest("hex");
const raw=readFileSync(join(root,"manifest.json"));
if(hash(raw)!=="a0ee93e5b2aacf71a518e8127f503208d21996643a204657a85a89bc72775fbc") throw Error("Unexpected snapshot");
const manifest=JSON.parse(raw);
function read(file) {
  const bytes=readFileSync(join(root,file));
  if(hash(bytes)!==manifest[file].sha256) throw Error(file);
  return bytes;
}
const selected=new Map(read("selection.jsonl").toString().trim().split("\n").map(line=>JSON.parse(line))
  .filter(([, , ,bucket])=>["partial","current"].includes(bucket)).map(([id,page,index,bucket])=>[id,{page,index,bucket}]));
const links={},partial={},counts=new Map(),symbols=new Map(),instructions=[];
let documents=0;
for(let page=0;page<171;page++) {
  const data=gunzipSync(read("rag/"+String(page).padStart(3,"0")+".jsonl.gz"));
  let start=0,index=0;
  while(start<data.length) {
    let end=data.indexOf(10,start);
    if(end<0) end=data.length;
    const line=data.toString("utf8",start,end);
    start=end+1;
    index++;
    const id=line.match(/^\{"id":"([^"]+)"/)?.[1];
    const ref=selected.get(id);
    if(!ref) continue;
    if(ref.page!==page || ref.index!==index) throw Error(id);
    const isPartial=ref.bucket==="partial";
    const row=JSON.parse(isPartial ? line : line.split(',"chunks":',1)[0]+"}");
    if(row.status!==(isPartial?"partially_effective":"effective")) throw Error(id);
    symbols.set(id,row.symbol);
    if(isPartial) partial[id]=[...new Set(row.chunks.map(r=>r.article).filter(Boolean))];
    const targets=row.links.filter(([target,label])=>selected.get(target)?.bucket==="partial" &&
      /^(Sửa đổi, bổ sung|Bãi bỏ|Thay thế|Văn bản bị hết hiệu lực 1 phần)$/.test(label)).map(([target])=>target);
    if(targets.length) {
      const parts=isPartial ? row.chunks : JSON.parse(line).chunks;
      for(const part of parts) {
        const lead=part.text.slice(0,500).split(/như sau\s*[:：]|[“"]/iu,1)[0].replace(/^Điều\s+\d+[a-zđ]?[.:]?\s*/iu,"");
        if(!/^(sửa đổi|bổ sung|bãi bỏ|thay thế)/iu.test(lead)) continue;
        const articles=[...lead.matchAll(/điều\s+(\d+[a-zđ]?)(?![\p{L}\d])/giu)].map(m=>"Điều "+m[1].toLowerCase());
        if(articles.length) instructions.push({id,targets,lead,articles,article:part.article});
      }
    }
    for(const [other,label] of row.links) {
      if(!selected.has(other) || other===id || !label) continue;
      counts.set(label,(counts.get(label)??0)+1);
      if(/sửa đổi|bổ sung|hướng dẫn|chi tiết|thay thế|bãi bỏ|hết hiệu lực|đình chỉ|tạm ngưng|đính chính|hợp nhất/i.test(label))
        (links[id]??=[]).push([other,label]);
    }
    documents++;
  }
}
if(documents!==58171 || Object.keys(partial).length!==4967) throw Error("Incomplete snapshot");
console.log({documents,articles:Object.values(partial).flat().length,links:Object.values(links).flat().length},[...counts].sort((a,b)=>b[1]-a[1]).slice(0,30));
// Textual mentions are flags for human review, never evidence of current force.
const flags={};
for(const {id,targets,lead,articles,article} of instructions) {
  const matches=[...new Set(targets)].filter(t=>symbols.get(t) && lead.includes(symbols.get(t)));
  const target=matches.length===1 ? matches[0] : targets.length===1 ? targets[0] : undefined;
  if(!target) continue;
  for(const a of articles) if(partial[target]?.includes(a))
    ((flags[target]??={})[a]??=[]).push([id,article]);
}
console.log("Flagged articles",Object.values(flags).reduce((n,v)=>n+Object.keys(v).length,0));
writeFileSync("server/assets/legal/relations-20260723.json.gz",gzipSync(JSON.stringify({links,partial,flags}),{level:9}));
