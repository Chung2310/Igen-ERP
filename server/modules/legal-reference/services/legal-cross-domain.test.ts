import { beforeAll, afterAll, expect, it, vi } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";
import { findLegalMatches, legalAnswerSources } from "../router";
import { sharedCatalog } from "./legal-seed";
import { researchIndex } from "./legal-research";
import { balanceSubjects, pairedTarget } from "./legal-paired";
import { naturalTarget } from "./legal-natural";
import { parseReference, resolveReference } from "./legal-target";

vi.mock("../../../middleware/auth", () => ({ requirePermission: () => () => {} }));
vi.mock("../../../service/openrouter.service", () => ({ openrouterChat: vi.fn() }));

// Targets come from the pinned headings. Check evidence selection, not LLM output.
const cases: [string, string, number][] = [
  ["Người bệnh từ chối điều trị và xin ra viện trái chỉ định phải đáp ứng yêu cầu gì về cam kết?","15/2023/QH15",13],
  ["Quy định nào điều chỉnh vấn đề giao dịch dân sự vô hiệu do không tuân thủ quy định về hình thức?","91/2015/QH13",129],
  ["Di sản một bên được thừa kế riêng trong thời kỳ hôn nhân có thuộc khối tài sản riêng không?","52/2014/QH13",43],
  ["Bị đơn xuất trình thỏa thuận trọng tài, trong trường hợp nào Tòa án vẫn có thể thụ lý tranh chấp?","54/2010/QH12",6],
  ["Thỏa thuận trọng tài xác lập qua trao đổi thư điện tử có đáp ứng yêu cầu về hình thức không?","54/2010/QH12",16],
  ["Thỏa thuận trọng tài do người không có thẩm quyền xác lập thì có căn cứ tuyên vô hiệu không?","54/2010/QH12",18],
  ["Đề nghị tra cứu quy định về trình tự khiếu nại?","02/2011/QH13",7],
  ["Khi số hóa văn bản giấy, thông điệp dữ liệu chuyển đổi phải đáp ứng điều kiện nào?","20/2023/QH15",12],
  ["Đề nghị tra cứu quy định về thẩm quyền đăng ký kết hôn và nội dung Giấy chứng nhận kết hôn?","60/2014/QH13",17],
  ["Đăng ký nhận cha con cần chứng cứ gì và có bắt buộc các bên cùng có mặt không?","60/2014/QH13",25],
  ["Đề nghị tra cứu quy định về gửi giữ di chúc và công bố di chúc được lưu giữ?","46/2024/QH15",61],
  ["Những căn cứ nào cho phép cơ quan đăng ký đầu tư chấm dứt hoạt động của dự án đầu tư?","143/2025/QH15",36],
  ["Người nộp thuế nợ tiền thuế quá hạn trong trường hợp nào bị cưỡng chế thi hành quyết định hành chính?","108/2025/QH15",48],
  ["Căn cứ pháp lý về cấp học và độ tuổi của giáo dục phổ thông?","43/2019/QH14",28],
  ["Quy định nào điều chỉnh vấn đề quyền của người học?","43/2019/QH14",83],
  ["Tôi đến ở nhà thuê tại một xã khác nơi thường trú để làm việc. Tôi có phải đăng ký tạm trú không?","68/2020/QH14",27],
  ["Tôi ở nhà thuê tại một xã khác nơi thường trú để làm việc trong 10 ngày. Theo Điều 27 Luật Cư trú, tôi có phải đăng ký tạm trú không?","68/2020/QH14",27],
  ["Theo Điều 16 của Luật Hộ tịch, thủ tục đăng ký khai sinh ra sao?","60/2014/QH13",16],
  ["Điều 4 Luật Bảo vệ quyền lợi người tiêu dùng quy định gì?","19/2023/QH15",4],
  ["Tôi muốn rút khiếu nại thì làm sao?","02/2011/QH13",10],
  ["Khiếu nại lần đầu được giải quyết trong bao lâu?","02/2011/QH13",28],
  ["Tôi phải đăng ký khai tử ở đâu?","60/2014/QH13",32],
  ["Đăng ký khai tử trong thời hạn bao lâu?","60/2014/QH13",33],
  ["Xin gia hạn tạm trú cần hồ sơ gì?","68/2020/QH14",28],
  ["Khi nào bị xóa đăng ký tạm trú?","68/2020/QH14",29],
  ["Muốn công chứng di chúc thì làm thế nào?","46/2024/QH15",58],
  ["Có thể gửi giữ di chúc ở đâu?","91/2015/QH13",641],
  ["Dừng xe đỗ xe trên đường phải làm sao?","36/2024/QH15",18],
  ["Miễn giảm học phí được quy định thế nào?","43/2019/QH14",85],
  ["Luật nào quy định về giáo dục đại học?","125/2025/QH15",1],
  ["Bảo vệ dữ liệu cá nhân được quy định trong luật nào?","91/2025/QH15",1],
  ["Luật nào điều chỉnh giao dịch điện tử?","20/2023/QH15",1],
  ["Văn bản nào quy định về bảo hiểm tiền gửi?","111/2025/QH15",1],
  ["Luật nào về quản lý thuế?","108/2025/QH15",1],
  ["Luật nào quy định về hợp tác xã?","17/2023/QH15",1],
  ["Luật nào quy định về phòng chống bạo lực gia đình?","13/2022/QH15",1],
  ["Thời hiệu khiếu nại là bao lâu?","02/2011/QH13",9],
  ["Đăng ký thường trú cần hồ sơ gì?","68/2020/QH14",21],
  ["Thủ tục đăng ký khai sinh như thế nào?","60/2014/QH13",16],
  ["Người tiêu dùng có những quyền gì?","19/2023/QH15",4],
  ["Tiêu chuẩn bổ nhiệm công chứng viên là gì?","46/2024/QH15",10],
  ["Vượt xe và nhường đường cho xe xin vượt thế nào?","36/2024/QH15",14],
  ["Giá trị pháp lý của thông điệp dữ liệu là gì?","20/2023/QH15",8],
  ["Quyền của hợp tác xã là gì?","17/2023/QH15",9],
  ["Nguyên tắc quản lý thuế là gì?","108/2025/QH15",6],
  ["Điều kiện đăng ký tạm trú là gì?","68/2020/QH14",27],
  ["Sự đồng ý của chủ thể dữ liệu cá nhân được quy định thế nào?","91/2025/QH15",9],
];

let mongo: MongoMemoryServer;
const date = new Date("2026-12-29");
beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  const db = mongoose.connection.db!;
  await db.collection<{ _id: string; status: string }>("legal_seed_jobs")
    .insertOne({ _id: "seed-20260723", status: "completed" });
  const { rows } = await sharedCatalog();
  const catalog = new Map(rows.map((row) => [row.id, row]));
  const { topics } = await researchIndex();
  const chunks = topics.map(([id, article, text], i) => ({
    ...catalog.get(id)!, _id: id + ":" + i, article, text, vector: Buffer.alloc(384),
  }));
  const parts = db.collection<typeof chunks[number]>("legal_seed_20260723");
  await parts.insertMany(chunks);
  const consumer = rows.find((row) => row.symbol === "19/2023/QH15")!;
  await db.collection<{ _id: string }>("legal_seed_20260723").insertMany(
    Array.from({ length: 11 }, (_, index) => ({
      ...consumer, _id: consumer.id + ":" + (10000 + index), article: "Điều 4",
      clause: String(index + 1), text: "Nội dung ngắn " + (index + 1), vector: Buffer.alloc(384),
    })),
  );
  await parts.createIndex({ text: "text" }, { default_language: "none" });
}, 90000);

afterAll(async () => {
  await mongoose.disconnect();
  await mongo?.stop();
});

it.each([
  ["quy định mới về tạm trú và thường trú", "68/2020/QH14", ["Điều 20","Điều 27","Điều 22","Điều 28"]],
  ["quy định về thường trú và tạm trú", "68/2020/QH14", ["Điều 20","Điều 27"]],
  ["quy định mới về đăng ký khai sinh và khai tử", "60/2014/QH13", ["Điều 16","Điều 34"]],
  ["quyền và nghĩa vụ của người tiêu dùng", "19/2023/QH15", ["Điều 4","Điều 5"]],
])("keeps both subjects in evidence for %s", async (query, symbol, articles) => {
  const evidence = legalAnswerSources(query, await findLegalMatches(query, new Date("2026-12-29"), {}));
  const selected = evidence.filter(m => m.symbol === symbol).map(m => m.article);
  expect(selected).toEqual(expect.arrayContaining(articles));
  expect(evidence.every(m => m.issuingAuthority === "Quốc hội")).toBe(true);
});

it("never substitutes another document for an unknown law or conflicting edition", async () => {
  for (const query of ["Điều 27 Luật Chưa Có Trong Kho", "Điều 27 Luật Cư trú năm 1992"]) {
    expect(await findLegalMatches(query,date,{})).toEqual([]);
  }
  expect(await findLegalMatches("Điều 27 Luật Cư trú", date, {jurisdiction:"local"})).toEqual([]);
});

it("requires both topics and checks the amending law is eligible", async () => {
  const query = "quy định mới về tạm trú và thường trú";
  const titles = new Map([["146648", "Luật Cư trú số 68/2020/QH14"]]);
  expect((await pairedTarget(query, titles))?.amendment).toBeUndefined();
  expect(await pairedTarget(query + " tại Vĩnh Long", titles)).toBeUndefined();
  expect(await pairedTarget(query + " cho người nước ngoài", titles)).toBeUndefined();
  titles.set("185923", "Luật sửa đổi, bổ sung");
  const pair = (await pairedTarget(query, titles))!;
  expect(pair.amendment).toEqual({ id: "185923", article: "Điều 4" });
  const part = (article: string, clause: string, text: string, point = "") =>
    ({ article, clause, point, text, score: 1, symbol: "sample" });
  const base = [part("Điều 20", "1", "A"), part("Điều 20", "2", "old"), part("Điều 27", "1", "B")];
  const changes = [part("Điều 4", "4", "Sửa đổi, bổ sung một số khoản của Điều 20 như sau:"),
    part("Điều 4", "4", "Sửa đổi, bổ sung khoản 2 như sau: mới", "a")];
  expect(balanceSubjects(pair, base, changes).map(m => m.text)).toEqual(["B","A", ...changes.map(m => m.text)]);
  expect(balanceSubjects(pair, base.slice(0, 2), changes)).toEqual([]);
  expect(balanceSubjects(pair, base, []).map(m => m.text)).toContain("old");
});

it("includes all eleven short clauses and excludes nearby articles for a natural list question", async () => {
  const query = "Người tiêu dùng có những quyền gì?";
  const evidence = legalAnswerSources(query, await findLegalMatches(query, date, {}));
  expect(evidence.every((row) => row.article === "Điều 4" && row.symbol === "19/2023/QH15")).toBe(true);
  expect(evidence.map((row) => Number(row.clause)).filter(Boolean).sort((a, b) => a - b))
    .toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
});

it.each(cases)("retrieves evidence across domains for %s", async (query, symbol, number) => {
  const matches = await findLegalMatches(query, date, {});
  const evidence = legalAnswerSources(query, matches);
  expect(evidence.some((row) => row.symbol === symbol && row.article === "Điều " + number)).toBe(true);
  expect(evidence.every((row) => row.symbol === symbol)).toBe(true);
});

it("avoids silently choosing between editions and respects scope and time", async () => {
  const { rows } = await sharedCatalog();
  const law = rows.find((r) => r.symbol === "20/2023/QH15")!;
  const q = "Luật nào điều chỉnh giao dịch điện tử?";
  expect(naturalTarget(q, [law, { ...law, id: "other" }], date, {}).ambiguous).toBe(true);
  expect(naturalTarget(q, rows, date, { jurisdiction: "local" }).ids).toEqual([]);
  expect(naturalTarget(q, rows, new Date("2000-01-01"), {}).ids).toEqual([]);
});

it("keeps nested quotes in titles and asks for clarification on duplicate titles", () => {
  const row = { title: 'Quyết định phê duyệt “Dự án” và "Kế hoạch"', symbol: "11/QĐ", id: "x",
    issuingAuthority: "Cơ quan", jurisdiction: "central" };
  const ref = parseReference("Văn bản “" + row.title + "” quy định gì?");
  expect(resolveReference(ref, [row]).ids).toEqual(["x"]);
  expect(resolveReference(ref, [row, { ...row, id: "y" }]).ambiguous).toBe(true);
});
