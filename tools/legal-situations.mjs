// Read only the 18 public test questions. No credentials or chat history in reports.
import { readFileSync } from "node:fs";
const cases = JSON.parse(readFileSync(new URL("./legal-situations.json", import.meta.url), "utf8"));
const token = process.env.LEGAL_STAGING_TOKEN;
if (!token) throw Error("Missing LEGAL_STAGING_TOKEN");
const results = [];
for (const {query, symbol, article} of cases) {
  const start = performance.now();
  const response = await fetch("https://staging-erp.igentechnology.net/api/v1/legal-reference/search", {
    method:"POST", redirect:"error", signal:AbortSignal.timeout(30000),
    headers:{"Content-Type":"application/json", Authorization:"Bearer " + token},
    body:JSON.stringify({query, asOf:"2026-12-29"}),
  });
  if (!response.ok) throw Error("Search HTTP " + response.status);
  const {matches} = await response.json();
  const top = matches.slice(0,5);
  results.push({query, symbol, article, ms:Math.round(performance.now()-start),
    documentHit:top.some(row => row.symbol === symbol),
    articleHit:top.some(row => row.symbol === symbol && row.article === article),
    actual:top.map(row => [row.symbol,row.article])});
}
console.log(JSON.stringify({n:results.length,documents:results.filter(row=>row.documentHit).length,
  articles:results.filter(row=>row.articleHit).length,results},null,2));
