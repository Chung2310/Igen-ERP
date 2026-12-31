import { readFile } from "node:fs/promises";
import { gunzip } from "node:zlib";
import { promisify } from "node:util";

type Snapshot = {
  links:Record<string,[string,string][]>;
  partial:Record<string,string[]>;
  flags:Record<string,Record<string,[string,string|null][]>>;
};
export function buildRelations(snapshot:Snapshot) {
  const related=new Map<string,Map<string,"guidance"|"change">>();
  const add=(target:string,id:string,kind:"guidance"|"change")=>{
    const list=related.get(target) ?? new Map();
    list.set(id,kind);
    related.set(target,list);
  };
  for(const [id,links] of Object.entries(snapshot.links)) {
    for(const [other,label] of links) {
      if(label==="Quy định chi tiết, hướng dẫn thi hành" || label==="Hướng dẫn áp dụng") add(other,id,"guidance");
      if(label==="Văn bản HD, QĐ chi tiết") add(id,other,"guidance");
      if(["Sửa đổi, bổ sung","Bãi bỏ","Thay thế","Đình chỉ thi hành","Văn bản bị hết hiệu lực 1 phần"].includes(label)) add(other,id,"change");
      if(["Văn bản bổ sung","Văn bản sửa đổi","Văn bản quy định hết hiệu lực 1 phần","Văn bản quy định hết hiệu lực"].includes(label)) add(id,other,"change");
    }
  }
  return {...snapshot,related};
}
let cached:Promise<ReturnType<typeof buildRelations>>|undefined;
export function relations() {
  return cached ??= readFile("server/assets/legal/relations-20260723.json.gz")
    .then(bytes=>promisify(gunzip)(bytes))
    .then(bytes=>buildRelations(JSON.parse(bytes.toString())))
    .catch(()=>{
      console.warn("[Legal] Relation hints unavailable. Keeping live article restrictions.");
      return buildRelations({links:{},partial:{},flags:{}});
    });
}

export const snapshotId=(id:string)=>id.replace(/^partial:/,"");

// Scope is supplied by the live review record. The index cannot grant access.
export async function articleReview(id:string,available:string[],approved:string[]) {
  const data=await relations();
  const key=snapshotId(id);
  const known=new Set(data.partial[key] ?? []);
  const scope=new Set(approved);
  return [...new Set(available)].map(article=>{
    const references=data.flags[key]?.[article] ?? [];
    const state=scope.has(article) ? "approved" : !known.has(article) ? "unknown"
      : references.length ? "check_change" : "pending";
    return {article,state,references};
  });
}
