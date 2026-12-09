import assert from "node:assert/strict";
import { test } from "node:test";
import { ObjectId } from "mongodb";
import { buildBudgetPlan, clarificationInput, dedupeBudgetQuestions, mergeBudgetPlanAfterClarification, recalculationInput, recomputeBudgetPlanTotals, validMissingProducts } from "./budget-planner.js";
import type { CatalogItem } from "./types.js";

const tile: CatalogItem = {
  _id: new ObjectId(), companyId: "example", sku: "GACH-01", name: "Gạch lát nền", description: "", unit: "m²", price: 200_000,
  currency: "VND", active: true, createdAt: new Date(), updatedAt: new Date(),
};

test("uses catalog price and known floor area to compare with the budget", () => {
  const result = buildBudgetPlan({ description: "Lát nền phòng 25 m²", area: 25, budget: 10_000_000 }, [tile],
    { items: [{ sku: tile.sku, basis: "floor_area", quantity: 999, reason: "Lát nền" }] }, []);
  assert.equal(result.lines[0]?.quantity, 25);
  assert.equal(result.total, 5_000_000);
  assert.equal(result.difference, 5_000_000);
});

test("leaves the total open when quantity or required products are unknown", () => {
  const result = buildBudgetPlan({ description: "Sửa phòng", budget: 10_000_000 }, [tile],
    { items: [{ sku: tile.sku, basis: "unknown", quantity: 25 }] }, ["Nhân công lát nền"]);
  assert.equal(result.lines[0]?.quantity, null);
  assert.equal(result.total, null);
  assert.deepEqual(result.missingProducts, ["Nhân công lát nền"]);
  assert.ok(result.questions.length > 0);
});

test("does not calculate from conflicting areas", () => {
  const result = buildBudgetPlan({ description: "Lát nền phòng diện tích 20 m²", area: 25, budget: 10_000_000 }, [tile],
    { items: [{ sku: tile.sku, basis: "floor_area" }] }, []);
  assert.equal(result.total, null);
  assert.match(result.questions.join(" "), /Diện tích/);
});

test("does not compare a VND budget with a different catalog currency", () => {
  const result = buildBudgetPlan({ description: "Lát nền phòng diện tích 25 m²", budget: 10_000_000 }, [{ ...tile, currency: "USD" }],
    { items: [{ sku: tile.sku, basis: "floor_area" }] }, []);
  assert.equal(result.total, null);
  assert.equal(result.difference, null);
  assert.match(result.questions.join(" "), /quy đổi/);
});

test("does not block a complete floor proposal with optional AI questions", () => {
  const result = buildBudgetPlan({ description: "Lát nền phòng diện tích 25 m²", budget: 10_000_000 }, [tile],
    { items: [{ sku: tile.sku, basis: "floor_area" }], questions: ["Có cần sửa hệ thống điện không?"] }, []);
  assert.equal(result.total, 5_000_000);
  assert.deepEqual(result.questions, []);
});

test("rejects generic or already priced missing products", () => {
  const cement = { ...tile, name: "Xi măng bao PCB30 FICO", sku: "XM-01" };
  assert.deepEqual(validMissingProducts([
    "Xi măng cho bê tông và xây tô", "Vật liệu hoàn thiện khác như thiết bị vệ sinh", "Máy phát điện dự phòng",
  ], [cement]), ["Máy phát điện dự phòng"]);
});

test("calculates estimated quantities using catalog prices and records assumptions", () => {
  const result = buildBudgetPlan({ description: "Xây tòa nhà với ngân sách 8 tỷ", budget: 8_000_000_000 }, [tile],
    { assumedArea: 100, assumedFloors: 4, items: [{ sku: tile.sku, basis: "estimated", quantity: 420, quantityNote: "Ước tính theo 400 m² sàn qua 4 tầng" }] }, []);
  assert.equal(result.lines[0]?.quantity, 420);
  assert.equal(result.lines[0]?.lineTotal, 84_000_000);
  assert.equal(result.total, 84_000_000);
  assert.equal(result.provisional, true);
  assert.deepEqual(result.scenario, { area: 100, floors: 4 });
  assert.match(result.assumptions[0] ?? "", /100 m²/);
});

test("does not turn a waste allowance into a confirmed quantity", () => {
  const result = buildBudgetPlan({ description: "Xây tòa nhà với ngân sách 8 tỷ", budget: 8_000_000_000 }, [tile],
    { items: [{ sku: tile.sku, basis: "estimated", quantity: 420, quantityNote: "400 m² sàn và 5% hao hụt vật tư" }] }, []);
  assert.equal(result.lines[0]?.quantity, null);
  assert.equal(result.lines[0]?.lineTotal, null);
  assert.ok(result.questions?.some((question) => question.includes("không cộng hao hụt")));
});

test("rejects ungrounded estimates and conflicting area inputs", () => {
  const noReason = buildBudgetPlan({ description: "Xây tòa nhà", budget: 1_000_000_000 }, [tile],
    { items: [{ sku: tile.sku, basis: "estimated", quantity: 100 }] }, []);
  assert.equal(noReason.lines[0]?.quantity, null);
  const conflict = buildBudgetPlan({ description: "Lát nền diện tích 20 m²", area: 25, budget: 10_000_000 }, [tile],
    { items: [{ sku: tile.sku, basis: "estimated", quantity: 25, quantityNote: "Dựa trên diện tích được nêu" }] }, []);
  assert.equal(conflict.lines[0]?.quantity, null);
});

test("shows a priced selected-items total while leaving the budget comparison open", () => {
  const result = buildBudgetPlan({ description: "Xây tòa nhà", budget: 1_000_000_000 }, [tile],
    { items: [{ sku: tile.sku, basis: "estimated", quantity: 100, quantityNote: "Ước tính theo quy mô sơ bộ" }], questions: ["Diện tích thực tế?"] }, ["Nhân công chưa có giá"]);
  assert.equal(result.total, 20_000_000);
  assert.equal(result.difference, null);
  assert.equal(recomputeBudgetPlanTotals({ ...result, total: null }).total, 20_000_000);
});

test("only compares budget after questions, missing products and assumptions are resolved", () => {
  const base = buildBudgetPlan({ description: "Lát nền phòng diện tích 25 m²", budget: 10_000_000 }, [tile],
    { items: [{ sku: tile.sku, basis: "floor_area" }], assumptions: ["Chưa gồm hao hụt"] }, []);
  assert.equal(recomputeBudgetPlanTotals(base).difference, null);
  assert.equal(recomputeBudgetPlanTotals({ ...base, assumptionConfirmations: [true] }).difference, 5_000_000);
  assert.equal(recomputeBudgetPlanTotals({ ...base, assumptionConfirmations: [true], missingProducts: ["Keo dán gạch"] }).difference, null);
});

test("reanalyzes clarified input while retaining manually confirmed products and quantities", () => {
  const input = { description: "Lát nền phòng", budget: 10_000_000 };
  const previous = buildBudgetPlan(input, [tile], { items: [{ sku: tile.sku, basis: "estimated", quantity: 20, quantityNote: "Ước lượng 20 m² sàn phòng" }] }, []);
  previous.lines[0].quantityNote = "Số lượng do người dùng xác nhận";
  previous.lines[0].quantityBasis = "measured";
  previous.lines.push({ ...previous.lines[0], catalogItemId: "manual", sku: "KEO-01", name: "Keo dán gạch", quantity: 2, unitPrice: 100_000, lineTotal: 200_000, reason: "Bổ sung cho hạng mục: Keo dán gạch" });
  previous.resolvedMissingProducts = ["Keo dán gạch"];
  previous.assumptions = ["Nền phẳng"];
  previous.assumptionConfirmations = [true];
  const answer = { question: "Diện tích lát nền?", answer: "30 m²" };
  const expanded = clarificationInput(input, [answer]);
  assert.match(expanded.description, /Diện tích 30 m²/);
  assert.match(expanded.description, /Câu hỏi đã được xác nhận: Diện tích lát nền\?/);
  assert.match(expanded.description, /Câu trả lời: 30 m²/);
  assert.equal(expanded.area, 30);
  assert.equal(input.description, "Lát nền phòng");
  const proposed = buildBudgetPlan({ ...input, description: "Lát nền phòng diện tích 30 m²" }, [tile],
    { items: [{ sku: tile.sku, basis: "floor_area" }], assumptions: ["Nền phẳng"] }, ["Keo dán gạch"]);
  const merged = mergeBudgetPlanAfterClarification(previous, proposed, answer);
  assert.equal(merged.lines.find((line) => line.sku === tile.sku)?.quantity, 20);
  assert.equal(merged.lines.find((line) => line.sku === "KEO-01")?.lineTotal, 200_000);
  assert.deepEqual(merged.missingProducts, []);
  assert.deepEqual(merged.clarifications, [answer]);
  assert.deepEqual(merged.assumptionConfirmations, [true]);
  const savedInput = recalculationInput(input, previous);
  assert.match(savedInput.description, /Gạch lát nền \(SKU GACH-01\): 20 m²/);
  assert.match(savedInput.description, /Nền phẳng/);
  const recalculated = mergeBudgetPlanAfterClarification(previous, proposed);
  assert.equal(recalculated.lines.find((line) => line.sku === "KEO-01")?.quantity, 2);
  assert.deepEqual(recalculated.clarifications, []);
});

test("applies every completed clarification in one recalculation", () => {
  const input = { description: "Lắp đèn và camera", budget: 10_000_000 };
  const questions = ["Cần bao nhiêu bóng đèn?", "Camera lắp ở khu vực nào?"];
  const previous = buildBudgetPlan(input, [tile], { items: [{ sku: tile.sku, basis: "estimated", quantity: 1, quantityNote: "Một hạng mục" }] }, []);
  previous.questions = questions;
  const answers = [
    { question: questions[0]!, answer: "12 bóng đèn" },
    { question: questions[1]!, answer: "Cổng chính và bãi xe" },
  ];
  const adjustedInput = recalculationInput(input, previous, answers);
  assert.match(adjustedInput.description, /12 bóng đèn/);
  assert.match(adjustedInput.description, /Cổng chính và bãi xe/);
  const proposed = buildBudgetPlan({ ...input, description: adjustedInput.description }, [tile], { items: [{ sku: tile.sku, basis: "estimated", quantity: 12, quantityNote: "12 bóng đèn" }] }, []);
  const merged = mergeBudgetPlanAfterClarification(previous, proposed, answers);
  assert.deepEqual(merged.questions, []);
  assert.deepEqual(merged.clarifications, answers);
});

test("removes repeated budget questions even when the wording changes", () => {
  const questions = [
    "Diện tích từng tầng, số phòng và sơ đồ mặt bằng hoặc vị trí dự kiến lắp đèn, Wi-Fi và camera?",
    "Cần đèn ở những khu vực nào, trong nhà hay ngoài trời, và có yêu cầu về loại đèn hoặc ánh sáng không?",
    "Wi-Fi hiện có modem/router và đường mạng ở các tầng chưa? Nhà có sẵn dây mạng không?",
    "Cần camera ở những vị trí nào, trong nhà hay ngoài trời; có cần ghi hình liên tục và lưu trữ trong bao lâu không?",
    "Nhà có diện tích từng tầng, bao nhiêu phòng và sơ đồ mặt bằng hoặc vị trí dự kiến lắp thiết bị không?",
    "Cần đèn ở khu vực nào, trong nhà hay ngoài trời, và có yêu cầu loại đèn hoặc màu ánh sáng không?",
    "Nhà đã có modem/router, đường mạng hoặc dây mạng giữa các tầng chưa?",
    "Dự kiến lắp camera ở những vị trí nào, trong nhà hay ngoài trời, và cần lưu hình trong bao lâu?",
  ];
  assert.equal(dedupeBudgetQuestions(questions).length, 4);
  const followupQuestions = [
    "Diện tích từng phòng, chiều cao trần và kiểu trần/lắp đèn (ốp trần hay âm trần) là bao nhiêu? Có yêu cầu màu ánh sáng hoặc độ sáng không?",
    "Nhà có modem và đường truyền Internet chưa? Vui lòng cho biết diện tích/sơ đồ các tầng và vị trí modem để chọn hệ Wi-Fi phù hợp.",
    "Camera muốn kết nối có dây hay Wi-Fi, và cần lưu video trong bao lâu?",
    "Diện tích và sơ đồ từng tầng, vị trí modem Internet hiện có là gì để chọn số lượng và vị trí điểm phát Wi-Fi?",
    "Camera cần lưu video trong bao lâu? Vui lòng xác nhận có thể đi dây mạng/PoE và cho phép dùng đầu ghi Hikvision với camera Dahua sau khi kiểm tra tương thích.",
    "Sân có diện tích khoảng bao nhiêu và có vị trí lắp đặt nhận đủ ánh nắng cho đèn năng lượng mặt trời không?",
  ];
  const dedupedFollowups = dedupeBudgetQuestions(followupQuestions);
  assert.equal(dedupedFollowups.length, 4, dedupedFollowups.join("\n---\n"));
  assert.equal(dedupeBudgetQuestions(["Khu vực nào cần phủ Wi-Fi?", "Modem/router đang đặt ở vị trí nào?"]).length, 2);
});

test("drops an answered question and keeps a distinct unanswered clarification", () => {
  const sourceQuestion = "Wi-Fi hiện có modem/router và đường mạng ở các tầng chưa? Nhà có sẵn dây mạng không?";
  const previous = buildBudgetPlan({ description: "Lắp Wi-Fi", budget: 1_000_000 }, [tile], { items: [{ sku: tile.sku, basis: "estimated", quantity: 1, quantityNote: "Một thiết bị" }] }, []);
  previous.questions = [sourceQuestion];
  const unanswered = "Diện tích và sơ đồ từng tầng, vị trí modem Internet hiện có là gì để chọn số lượng điểm phát Wi-Fi?";
  const proposed = { ...previous, questions: ["Nhà có modem và đường truyền Internet chưa?", unanswered] };
  const merged = mergeBudgetPlanAfterClarification(previous, proposed, { question: sourceQuestion, answer: "Nhà mới chưa có gì." });
  assert.deepEqual(merged.questions, [unanswered]);
});

test("derives a provisional light and camera estimate from confirmed room and placement details", () => {
  const lamp = { ...tile, sku: "LAMP-01", name: "Bóng đèn LED trong nhà", unit: "cái", price: 100_000 };
  const camera = { ...tile, sku: "CAM-01", name: "Camera IP", unit: "cái", price: 1_000_000 };
  const input = { description: "Lắp đèn, Wi-Fi và camera cho nhà 3 tầng", budget: 10_000_000 };
  const clarifications = [
    { question: "Diện tích từng tầng, số phòng và sơ đồ mặt bằng?", answer: "Tầng 1 có 1 phòng khách, 1 phòng ăn, 1 nhà vệ sinh. Tầng 2 có 3 phòng ngủ, 1 nhà vệ sinh. Tầng 3 có 1 phòng đọc sách, 1 phòng kho, 1 phòng giặt." },
    { question: "Cần đèn ở khu vực nào?", answer: "Mỗi phòng trong nhà cần ít nhất 2 đèn. Phòng khách cần 5 đèn. Sân nhà cần 4 đèn." },
    { question: "Cần camera ở những vị trí nào?", answer: "Sân, phòng khách, nhà ăn, hành lang tầng 2." },
  ];
  const clarified = clarificationInput(input, clarifications);
  const result = buildBudgetPlan(clarified, [lamp, camera], {
    items: [
      { sku: lamp.sku, basis: "unknown", quantity: null, reason: "Chiếu sáng trong nhà và sân" },
      { sku: camera.sku, basis: "unknown", quantity: null, reason: "Giám sát các vị trí khách nêu" },
    ],
  }, []);

  assert.equal(result.lines.find((line) => line.sku === lamp.sku)?.quantity, 27);
  assert.equal(result.lines.find((line) => line.sku === lamp.sku)?.quantityBasis, "estimated");
  assert.equal(result.lines.find((line) => line.sku === camera.sku)?.quantity, 4);
  assert.equal(result.lines.find((line) => line.sku === camera.sku)?.quantityBasis, "estimated");
  assert.equal(result.total, 6_700_000);
  assert.equal(result.difference, null);
  assert.equal(result.provisional, true);
  assert.ok(result.assumptions.some((assumption) => assumption.includes("23 đèn trong nhà") && assumption.includes("cộng 4 đèn sân")));
  assert.ok(result.assumptions.some((assumption) => assumption.includes("1 camera mỗi vị trí")));
  assert.deepEqual(result.questions, []);

  const yardLamp = { ...lamp, sku: "YARD-01", name: "Đèn năng lượng mặt trời sân vườn" };
  const separated = buildBudgetPlan(clarified, [lamp, yardLamp], {
    items: [{ sku: lamp.sku, basis: "unknown" }, { sku: yardLamp.sku, basis: "unknown" }],
  }, []);
  assert.equal(separated.lines.find((line) => line.sku === lamp.sku)?.quantity, 23);
  assert.equal(separated.lines.find((line) => line.sku === yardLamp.sku)?.quantity, 4);
});

test("supports PC products without construction fields or floor-area assumptions", () => {
  const cpu = { ...tile, sku: "CPU-AM5", name: "CPU AM5", unit: "cái", price: 4_500_000 };
  const result = buildBudgetPlan({ description: "Lắp một bộ PC làm việc", budget: 15_000_000 }, [cpu],
    { assumedArea: 100, assumedFloors: 3, items: [{ sku: cpu.sku, basis: "estimated", quantity: 1, quantityNote: "Một CPU cho một bộ PC" }] }, []);
  assert.equal(result.lines[0]?.quantity, 1);
  assert.equal(result.lines[0]?.lineTotal, 4_500_000);
  assert.equal(result.difference, 10_500_000);
  assert.equal(result.scenario, undefined);
  assert.deepEqual(result.assumptions, []);

  const invalidFloorBasis = buildBudgetPlan({ description: "Lắp một bộ PC làm việc", budget: 15_000_000 }, [cpu],
    { assumedArea: 100, assumedFloors: 3, items: [{ sku: cpu.sku, basis: "floor_area", quantity: 100 }] }, []);
  assert.equal(invalidFloorBasis.lines[0]?.quantity, null);
  assert.deepEqual(validMissingProducts(["CPU", "RAM", "Mainboard"], [cpu]), ["RAM", "Mainboard"]);
  const pcRepair = buildBudgetPlan({ description: "Sửa chữa máy tính văn phòng", budget: 15_000_000 }, [cpu],
    { assumedArea: 100, assumedFloors: 3, items: [{ sku: cpu.sku, basis: "estimated", quantity: 1, quantityNote: "Một CPU thay thế cho máy tính" }] }, []);
  assert.equal(pcRepair.scenario, undefined);
});

test("does not report a PC build as within budget when its PSU is below the GPU recommendation", () => {
  const gpu = { ...tile, sku: "GPU-01", name: "Card đồ họa 8GB 1080p", description: "Nguồn đề xuất 550W", unit: "cái", price: 6_300_000 };
  const psu = { ...tile, sku: "PSU-01", name: "Nguồn ATX 500W", description: "", unit: "cái", price: 1_150_000 };
  const result = buildBudgetPlan({ description: "Lắp một bộ PC chơi game 1080p", budget: 20_000_000 }, [gpu, psu],
    { items: [gpu, psu].map((item) => ({ sku: item.sku, basis: "estimated", quantity: 1, quantityNote: "Một linh kiện cho một bộ PC" })) }, []);
  assert.equal(result.total, 7_450_000);
  assert.equal(result.difference, null);
  assert.match(result.questions.join(" "), /550W/);
});
