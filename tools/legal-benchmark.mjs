// node --import tsx tools/legal-benchmark.mjs
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import {
  headingTarget,
  subjectScope,
  normalizeLegal,
} from "../server/modules/legal-reference/services/legal-research.ts";
import { semanticHeadings } from "../server/modules/legal-reference/services/legal-semantic.ts";
const rows = JSON.parse(gunzipSync(readFileSync("server/assets/legal/catalog-20260723.json.gz"))).entries;
const cases = [
  ["Bên vay bùng nợ thì xử lý thế nào?", "95942", 466],
  ["Tôi cho mượn tiền nhưng họ không trả nợ", "95942", 466],
  ["Giao dịch dân sự vô hiệu thì có hậu quả gì?", "95942", 131],
  ["Muốn đơn phương chấm dứt thực hiện hợp đồng", "95942", 428],
  ["Chó nhà hàng xóm cắn tôi thì ai phải đền?", "95942", 603],
  ["Di chúc viết tay thế nào mới hợp pháp?", "95942", 630],
  ["Thời hiệu thừa kế là bao lâu?", "95942", 623],
  ["Vợ chồng ly dị thì chia tài sản ra sao?", "36870", 59],
  ["Khi chưa ly hôn có chia tài sản chung được không?", "36870", 38],
  ["Hai vợ chồng cùng muốn ly hôn thì sao?", "36870", 55],
  ["Muốn kết hôn cần đáp ứng điều kiện gì?", "36870", 8],
  ["Ai có quyền yêu cầu ly hôn?", "36870", 51],
  ["Muốn khởi công xây dựng cần điều kiện gì?", "185659", 48],
  ["Quy định chung về giấy phép xây dựng", "185659", 43],
  ["Làm nhà cần xin giấy phép gì?", "185659", 43],
];
const additional = [
  ["Ai thuộc hàng thừa kế theo pháp luật?", "95942", 651],
  ["Tôi có quyền từ chối nhận di sản không?", "95942", 620],
  ["Di chúc có những hình thức nào?", "95942", 627],
  ["Các bên lập hợp đồng thuê tài sản là gì?", "95942", 472],
  ["Cho mượn tài sản thì giao kết loại hợp đồng gì?", "95942", 494],
  ["Tặng cho tài sản là hợp đồng như thế nào?", "95942", 457],
  ["Vợ chồng đăng ký kết hôn thế nào?", "36870", 9],
  ["Đâu là tài sản chung của vợ chồng?", "36870", 33],
  ["Tài sản riêng của vợ chồng gồm những gì?", "36870", 43],
  ["Cha mẹ có nghĩa vụ cấp dưỡng cho con không?", "36870", 110],
];
for (const sample of [cases, additional]) {
  let before = 0,
    after = 0,
    raw = 0;
  for (const [q, id, num] of sample) {
    const scope = subjectScope(q);
    const allowed = new Set(
      rows
        .filter(
          (r) =>
            r.status === "effective" && /\/QH\d+$/i.test(r.symbol) && (!scope || scope.test(normalizeLegal(r.title))),
        )
        .map((r) => r.id),
    );
    const article = "Điều " + num;
    const hit = (t) => (t?.ids[0] === id && t.articles.includes(article) ? 1 : 0);
    process.env.LEGAL_SEMANTIC_SEARCH = "false";
    const a = hit(await headingTarget(q, allowed));
    process.env.LEGAL_SEMANTIC_SEARCH = "true";
    const b = hit(await headingTarget(q, allowed));
    const dense = await semanticHeadings(q, allowed);
    const c = Number(dense.slice(0, 3).some((r) => r[0] === id && r[1] === article));
    before += a;
    after += b;
    raw += c;
    console.log(num, a, b, c, JSON.stringify(dense.slice(0, 2)));
  }
  console.log({ before, after, raw, total: sample.length });
}
