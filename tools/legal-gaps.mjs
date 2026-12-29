// First run tools/legal-audit.mjs on the extracted archive, then:
// node --import tsx tools/legal-gaps.mjs <audit directory>
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { deepStrictEqual } from "node:assert";
import { headingTarget, normalizeLegal, subjectScope } from "../server/modules/legal-reference/services/legal-research.ts";
import { score, summarize } from "./legal-quality.mjs";

// Hand-written situations. These are retrieval relevance labels, not legal advice.
const cases = [
  ["Cư trú", "Tôi ở trọ tỉnh khác để đi làm thì khi nào phải đăng ký tạm trú?", "146648", 27],
  ["Cư trú", "Chủ nhà cho nhập hộ khẩu vào nhà thuê thì cần điều kiện gì?", "146648", 20],
  ["Cư trú", "Tạm trú của tôi sắp hết hạn, xin gia hạn cần nộp gì?", "146648", 28],
  ["Hộ tịch", "Con mới sinh, ai phải đi làm giấy khai sinh cho bé?", "46746", 15],
  ["Hộ tịch", "Bố mất thì gia đình phải đi khai tử trong bao lâu?", "46746", 33],
  ["Hành chính", "Tôi muốn khiếu nại quyết định hành chính thì còn bao nhiêu ngày để làm đơn?", "27325", 9],
  ["Hành chính", "Tôi đã gửi khiếu nại lần đầu, bao lâu thì được giải quyết?", "27325", 28],
  ["Giấy tờ", "Tôi đang ở Việt Nam, làm hộ chiếu phổ thông lần đầu ở đâu?", "139880", 15],
  ["Giấy tờ", "Mấy tuổi thì tôi phải đi đổi thẻ căn cước?", "165958", 21],
  ["Dân sự", "Cây của nhà bên đổ đè hỏng ô tô, ai phải đền?", "95942", 604],
  ["Dân sự", "Tôi đã nhận tiền cọc bán nhà rồi đổi ý thì có phải trả gấp đôi không?", "95942", 328],
  ["Gia đình", "Sau khi bố mẹ chia tay, tòa giao con cho ai nuôi khi ly hôn?", "36870", 81],
  ["Gia đình", "Vợ chồng tôi muốn nhận con nuôi trong nước thì cần đáp ứng điều kiện nào?", "25699", 14],
  ["Gia đình", "Nghe tiếng hàng xóm đánh vợ thì tôi báo bạo lực gia đình ở đâu?", "167755", 19],
  ["Y tế", "Người bệnh muốn từ chối điều trị và tự ra viện có được không?", "168125", 13],
  ["Y tế", "Bệnh nhân có quyền xem thông tin trong hồ sơ bệnh án của mình không?", "168125", 12],
  ["Tiêu dùng", "Cửa hàng phải bảo hành hàng hóa tôi mua như thế nào?", "161263", 30],
  ["Công chứng", "Mẹ tôi nằm viện, có thể nhờ công chứng viên đến tận nơi được không?", "172799", 46],
  ["Giáo dục", "Bao nhiêu tuổi thì con tôi được vào lớp một?", "136042", 28],
  ["Giao thông", "Bằng lái xe của tôi bị trừ điểm thì khi nào được phục hồi điểm?", "170620", 58],
  ["Việc làm", "Thất nghiệp thì mỗi tháng tôi nhận được bao nhiêu tiền trợ cấp?", "179273", 39],
  ["Xây dựng", "Tôi xây nhà ở riêng lẻ có được miễn giấy phép xây dựng không?", "185659", 43],
  ["Xây dựng", "Nhà xây xong bị nứt, bên thi công có trách nhiệm bảo hành công trình không?", "185659", 64],
  ["Dữ liệu", "Tôi đã đồng ý cho ứng dụng xử lý dữ liệu cá nhân, giờ muốn rút lại thì sao?", "179252", 10],
  ["Dữ liệu", "Dữ liệu điện tử có thể được coi như bản gốc trong trường hợp nào?", "165913", 10],
  ["Tư pháp", "Người nào được trợ giúp pháp lý miễn phí?", "122827", 7],
  ["Trọng tài", "Khi nào tòa có thể hủy phán quyết trọng tài thương mại?", "25700", 68],
];

const dir = process.argv[2];
if (!dir) throw Error("Supply the output directory from tools/legal-audit.mjs");
process.env.LEGAL_SEMANTIC_SEARCH = "false";
const read = path => JSON.parse(gunzipSync(readFileSync(path)));
const { entries } = read("server/assets/legal/catalog-20260723.json.gz");
const { topics, report, links } = read(join(dir, "research.json.gz"));
const bundled = read("server/assets/legal/research-20260723.json.gz");
deepStrictEqual(topics, bundled.topics);
const docs = new Map(entries.map(row => [row.id, row]));
const laws = entries.filter(row => /\/QH\d+$/i.test(row.symbol) && !/nghị quyết/iu.test(row.title));
const amendments = laws.filter(row => /\bsua doi\b/.test(normalizeLegal(row.title)));
const amendedIds = new Set(amendments.map(row => row.id));
function nameOf(title) {
  return normalizeLegal(title).replace(/^(?:bo )?luat /, "").replace(/ (?:so )?\d+ \d{4} qh\d+$/, "").replace(/ (?:nam )?\d{4}$/, "");
}
const parents = laws.filter(row => !amendedIds.has(row.id));
const records = [];
const explicitReferences = [];
for (const [id, article, heading] of topics) {
  if (!/^(?:sửa đổi|bổ sung)/iu.test(heading)) continue;
  const symbol = heading.match(/của (?:bộ )?luật .{2,80}? số (\d+\/\d{4}\/QH\d+)\b/iu)?.[1];
  // A 120-character truncated heading may also cut the legislature number.
  if (!symbol || (heading.length === 120 && heading.endsWith(symbol))) continue;
  const matches = entries.filter(row => row.symbol.toUpperCase().replace(/^(?:LUẬT )?SỐ\s+/u, "") === symbol.toUpperCase());
  explicitReferences.push({ id, article, heading, source: docs.get(id).sourceUrl, symbol, matches: matches.map(row => ({ id: row.id, title: row.title, source: row.sourceUrl })),
    onlyResolutions: matches.length > 0 && matches.every(row => /nghị quyết/iu.test(row.title)) });
}
for (const [id, article, heading] of topics) {
  if (!amendedIds.has(id) || heading.length >= 120 || !/^sửa đổi/iu.test(heading)) continue;
  const target = heading.match(/của ((?:bộ )?luật [^“”:;]+)(?:[“”:;]|$)/iu)?.[1];
  if (!target || /\bvà (?:bộ )?luật /iu.test(target)) continue;
  const key = nameOf(target);
  if (!key || key === "co lien quan") continue;
  const symbol = target.match(/\b\d+\/\d{4}\/QH\d+\b/iu)?.[0];
  const matches = parents.filter(row => symbol ? row.symbol.toUpperCase() === symbol.toUpperCase() : nameOf(row.title) === key);
  const row = docs.get(id);
  records.push({ id, article, heading, symbol: row.symbol, source: row.sourceUrl, key, matched: matches.map(r => r.symbol),
    linked: matches.some(r => links[id]?.some(([other]) => other === r.id)) });
}
const missing = records.filter(record => !record.matched.length);
const names = items => new Set(items.map(item => item.key)).size;
const represented = new Set(records.map(r => r.id));
const gaps = {
  explicitReferences: explicitReferences.length,
  absentBySymbol: [...new Set(explicitReferences.filter(r => !r.matches.length).map(r => r.symbol))],
  onlyResolutionsBySymbol: [...new Set(explicitReferences.filter(r => r.onlyResolutions).map(r => r.symbol))],
  candidateLaws: laws.length, amendmentTitles: amendments.length, amendmentsWithParsedTargets: represented.size,
  unresolvedAmendments: amendments.filter(row => !represented.has(row.id)).map(r => r.symbol),
  targetHeadings: records.length, distinctTargetNames: names(records), unmatchedHeadings: missing.length,
  unmatchedNames: names(missing), matchedWithoutLink: records.filter(r => r.matched.length && !r.linked).length,
};

const active = entries.filter(row => row.status === "effective" && row.effectiveDate && row.effectiveDate <= "2026-07-23" && /\/QH\d+$/i.test(row.symbol));
const results = [];
for (const [domain, query, id, number] of cases) {
  const article = "Điều " + number;
  const heading = topics.find(t => t[0] === id && t[1] === article)?.[2];
  if (!heading) throw Error(id + article);
  const start = performance.now();
  const scope = subjectScope(query);
  const titles = new Map(active.filter(row => !scope || scope.test(normalizeLegal(row.title))).map(row => [row.id, row.title]));
  const hit = await headingTarget(query, new Set(titles.keys()), undefined, titles);
  const ms = performance.now() - start;
  const expected = { id, article, heading, symbol: docs.get(id).symbol, source: docs.get(id).sourceUrl };
  const prediction = { ids: hit?.ids ?? [], articles: hit?.articles ?? [] };
  results.push({ domain, query, expected, prediction, ms, ...score(expected, prediction) });
}
const byDomain = Object.fromEntries([...new Set(results.map(row => row.domain))].map(k => [k, summarize(results.filter(r => r.domain === k))]));
const summary = {
  source: "Vietnamese Legal Documents, Thịnh Ngô, CC BY 4.0, 23/07/2026, https://huggingface.co/datasets/th1nhng0/vietnamese-legal-documents",
  limits: "Amendment heading heuristics only. Unmatched names and missing explicit links require review. Offline lexical headingTarget only, no generated answers. Hand-authored labels are unreviewed.",
  report, gaps, domains: Object.keys(byDomain).length, retrieval: summarize(results),
};
writeFileSync(join(dir, "gaps.json"), JSON.stringify({ ...summary, records, explicitReferences, byDomain, results }, null, 2));
console.log(summary);
