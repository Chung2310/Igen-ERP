import { afterEach, expect, it, vi } from "vitest";
import { geminiMarketingService } from "./gemini/marketing.service";
import { campaignKnowledgeScope, loadCampaignKnowledge, withCampaignKnowledge } from "./campaign-knowledge";
import { CandidateSelectionService } from "./candidate-selection.service";

const mocks = vi.hoisted(() => ({
  search: vi.fn(), findPage: vi.fn(), generate: vi.fn(), updateSlot: vi.fn(async () => ({ matchedCount: 1 })),
}));
vi.mock("../../knowledge/service/ai-knowledge.service", () => ({ aiKnowledgeService: { searchRelevantContext: mocks.search } }));
vi.mock("../../shared/model/social-integration.model", () => ({ SocialIntegrationModel: { findOne: mocks.findPage } }));
vi.mock("./agents/campaign-utils", () => ({ loadAgentSkill: () => "" }));
vi.mock("../../shared/service/gemini/core", () => ({
  Type: { ARRAY: "array", STRING: "string", OBJECT: "object", INTEGER: "integer", BOOLEAN: "boolean" },
  safeParseJson: JSON.parse, generateText: mocks.generate, GEMINI_HEAVY_MODEL: "test",
}));
vi.mock("../../shared/service/gemini.service", async () => ({
  geminiService: (await import("./gemini/marketing.service")).geminiMarketingService,
}));
vi.mock("../../shared/service/wallet.service", () => ({
  API_COSTS: { CAMPAIGN_CONTENT_PREMIUM: 1 },
  walletService: {
    reserveBalance: async () => ({ reserved: true }), settleReservation: async () => ({ settled: true }),
    releaseReservation: vi.fn(),
  },
}));
vi.mock("../model/marketing-campaign.model", () => ({ MarketingCampaignModel: { updateOne: vi.fn() } }));
vi.mock("../model/marketing-campaign-slot.model", () => ({ MarketingCampaignSlotModel: { updateOne: mocks.updateSlot } }));
vi.mock("../model/marketing-content.model", () => ({
  MarketingContentModel: { find: () => ({ sort: () => ({ limit: () => ({ select: () => ({ lean: async () => [] }) }) }) }) },
}));
vi.mock("../model/marketing-candidate.model", () => ({
  MarketingCandidateModel: { findOne: async () => null, updateMany: vi.fn(), create: async (data: object) => ({ ...data, save: vi.fn() }) },
}));

const brief = "tạo chiến dịch có thương hiệu của doanh nghiệp và marketing các sản phẩm";
it("keeps the valid slot when the model returns only one of seven posts twice", async () => {
  vi.stubEnv("OPENROUTER_API_KEY", "test-only");
  const onePost = { text: JSON.stringify({
    campaignTitle: "Bình Trúc", contentPillars: ["Sản phẩm"],
    slots: [{ scheduledDate: "2030-04-04", scheduledTime: "09:00", topicBrief: "Cách giữ nhiệt" }],
  }) };
  mocks.generate.mockResolvedValueOnce(onePost).mockResolvedValueOnce(onePost);
  const fillMissingTopic = vi.fn(async (index: number) => ({
    pillar: "Sử dụng", objective: "Hướng dẫn", topicBrief: "Góc nhìn " + index,
  }));
  const plan = await geminiMarketingService.generateScheduledCampaign({
    prompt: brief, startDate: "2030-04-01", endDate: "2030-04-07",
    postingTimes: ["09:00"], postsPerDay: 1, channels: ["Facebook", "TikTok", "Zalo"], fillMissingTopic,
  });
  expect(mocks.generate).toHaveBeenCalledTimes(2);
  const [first, retry] = mocks.generate.mock.calls.map(call => call[2]);
  expect(first.timeoutMs).toBe(240_000);
  expect(retry.timeoutMs).toBe(first.timeoutMs);
  expect(retry.deadlineAt).toBeGreaterThan(first.deadlineAt);
  expect(retry.deadlineAt).toBeLessThanOrEqual(Date.now() + 360_000);
  expect(mocks.generate.mock.calls[1][1]).not.toContain("2030-04-04");
  expect(mocks.generate.mock.calls[1][2].responseSchema.properties.slots).toMatchObject({ minItems: 6, maxItems: 6 });
  expect(fillMissingTopic).toHaveBeenCalledTimes(6);
  expect(plan.slots.map(slot => slot.topicBrief)).toEqual([
    "Góc nhìn 0", "Góc nhìn 1", "Góc nhìn 2", "Cách giữ nhiệt", "Góc nhìn 4", "Góc nhìn 5", "Góc nhìn 6",
  ]);
  expect(plan.slots[4]).toMatchObject({ scheduledDate: "2030-04-05", channel: "TikTok", mediaType: "video" });
  expect(plan.slots[5]).toMatchObject({ scheduledDate: "2030-04-06", channel: "Zalo", mediaType: "image" });
});

it("retries only the incomplete batch, preserving channel rotation, dates and campaign strategy", async () => {
  vi.stubEnv("OPENROUTER_API_KEY", "test-only");
  const batch = (count: number, title: string) => ({ text: JSON.stringify({
    campaignTitle: title, contentPillars: ["Bình Trúc"],
    slots: Array.from({ length: count }, (_, i) => ({ topicBrief: title + i })),
  }) });
  mocks.generate.mockResolvedValueOnce(batch(7, "Mộc")).mockResolvedValueOnce(batch(0, "Sai"))
    .mockResolvedValueOnce(batch(4, "Trúc"));
  const progress = vi.fn(async () => {});
  const plan = await geminiMarketingService.generateScheduledCampaign({
    prompt: brief, startDate: "2030-04-01", endDate: "2030-04-11",
    postingTimes: ["09:00"], postsPerDay: 1, channels: ["Facebook", "Zalo", "TikTok"], report: progress,
  });
  expect(mocks.generate.mock.calls.every(([, , config]) => config.fallbackOnForbidden === true)).toBe(true);
  expect(plan.campaignTitle).toBe("Mộc");
  expect(plan.slots).toHaveLength(11);
  expect(plan.slots[10]).toMatchObject({ channel: "Zalo", scheduledDate: "2030-04-11", topicBrief: "Trúc3" });
  expect(mocks.generate.mock.calls[2][1]).toContain("Mộc6");
  expect(progress).toHaveBeenLastCalledWith(expect.stringMatching(/thử lại.*11/));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

it("uses Page-scoped brand and product facts in planning, writing and scoring a single post", async () => {
  mocks.findPage.mockReturnValue({ select: () => ({ lean: async () => ({ username: "page-A" }) }) });
  const scope = await campaignKnowledgeScope("ACME", "Facebook", "integration-id");
  expect(mocks.findPage).toHaveBeenCalledWith({ companyCode: "ACME", platform: "Facebook", _id: "integration-id" });
  mocks.search.mockImplementation(async ({ documentTypes }) => ({
    contextText: documentTypes.includes("company_profile") ? "Thương hiệu Mộc Lam"
      : documentTypes.includes("product") ? "Bình Trúc giữ nhiệt 6 giờ" : "",
  }));
  const knowledge = await loadCampaignKnowledge(scope, brief);
  for (const [query] of mocks.search.mock.calls) {
    expect(query).toMatchObject({ companyCode: "ACME", pageId: "page-A", purpose: "marketing", channel: "facebook" });
  }
  const plan = withCampaignKnowledge(brief, knowledge);
  expect(plan).toContain("Mộc Lam");
  expect(plan).toContain("Bình Trúc");
  vi.stubEnv("OPENROUTER_API_KEY", "test-only");
  mocks.generate.mockResolvedValueOnce({ text: JSON.stringify({
    campaignTitle: "Mộc Lam", contentPillars: ["Sản phẩm"], slots: [{ topicBrief: "Giới thiệu Bình Trúc", studioImagePrompt: "Bình Trúc trên bàn", studioVideoPrompt: "Cận cảnh mở nắp" }],
  }) });
  const strategy = await geminiMarketingService.generateScheduledCampaign({
    prompt: plan, startDate: "2026-12-20", endDate: "2026-12-20",
    postingTimes: ["09:00"], postsPerDay: 1, channels: ["Facebook"],
  });
  expect(strategy.slots).toHaveLength(1);
  expect(strategy.slots[0]).toMatchObject({ studioImagePrompt: "Bình Trúc trên bàn", studioVideoPrompt: "Cận cảnh mở nắp" });
  const grounded = "Mộc Lam giới thiệu Bình Trúc giữ nhiệt 6 giờ. Mang cà phê nóng đi làm mỗi sáng!";
  mocks.generate.mockImplementation(async (_model, prompt, config) => {
    const scoring = config.responseSchema.required.includes("matchesBusinessBrief");
    const matches = prompt.includes(grounded);
    const result = scoring
      ? { matchesBusinessBrief: matches, fidelity: matches ? 20 : 25, objective: 15, platform: 15, hook: 15, conversion: 10, readability: 10, novelty: 10 }
      : { title: "Thử ngay", outline: "Giới thiệu", mediaPrompt: "Bottle", bodyText: prompt.includes("BẮT BUỘC: story") ? grounded : "Hãy khám phá các sản phẩm tuyệt vời của chúng tôi ngay hôm nay!" };
    return { text: JSON.stringify(result) };
  });
  const winner = await CandidateSelectionService.write(
    { ...strategy.slots[0], approvedSlideScript: "Slide 1 – Cà phê sáng cùng Bình Trúc", _id: "slot", companyCode: "ACME", platform: "Facebook", mediaType: "image" } as unknown as Parameters<typeof CandidateSelectionService.write>[0],
    { _id: "campaign", sourceBrief: brief, candidateCount: 2, minimumScore: 70 } as unknown as Parameters<typeof CandidateSelectionService.write>[1],
    "Xu hướng trên mạng", undefined, knowledge,
  );
  expect(mocks.generate).toHaveBeenCalledTimes(5);
  for (const [, , config] of mocks.generate.mock.calls.slice(1)) {
    expect(config).toMatchObject({ timeoutMs: 300_000, timeoutPerModel: true, maxRetries: 1, beforeAttempt: expect.any(Function) });
  }
  for (const [, prompt] of mocks.generate.mock.calls) expect(prompt).toContain(plan);
  expect(winner.bodyText).toBe(grounded + "\n\n#ThửNgay");
  expect(winner.score).toBe(95);
  for (const [, prompt] of mocks.generate.mock.calls.slice(1)) expect(prompt).toContain("Cà phê sáng cùng Bình Trúc");
});

it("does not use a Facebook Page for TikTok or invent missing knowledge", async () => {
  mocks.search.mockResolvedValue({ contextText: "" });
  const scope = await campaignKnowledgeScope("ACME", "TikTok", "account");
  expect(scope).toEqual({ companyCode: "ACME", channel: "tiktok", purpose: "marketing", pageId: undefined });
  expect(withCampaignKnowledge(brief, await loadCampaignKnowledge(scope, brief))).toBe(brief);
});

it("allows faithful generic copy when relevant business knowledge is unavailable", async () => {
  const bodyText = "Trước khi chọn thiết bị, hãy xác định nhu cầu sử dụng và những tính năng cần thiết. So sánh theo nhu cầu thực tế để chọn giải pháp phù hợp.";
  mocks.generate.mockImplementation(async (_model, prompt, config) => {
    const scoring = config.responseSchema.required.includes("matchesBusinessBrief");
    if (scoring) return { text: JSON.stringify({
      matchesBusinessBrief: false, fidelity: 23, objective: 13, platform: 14, hook: 12, conversion: 9, readability: 10, novelty: 9,
    }) };
    return { text: JSON.stringify({ title: "Chọn theo nhu cầu", outline: "Xác định nhu cầu rồi so sánh tính năng", bodyText, mediaPrompt: "A clean product comparison scene", voiceScript: "" }) };
  });
  const winner = await CandidateSelectionService.write(
    { _id: "slot-no-knowledge", companyCode: "ACME", lockId: "lock", lockExpiresAt: new Date(Date.now() + 60_000), status: "writing",
      platform: "Facebook", mediaType: "image", topicBrief: "Giới thiệu thương hiệu — gợi mở cách chọn thiết bị phù hợp theo nhu cầu, tránh hứa hẹn kết quả không có căn cứ.", objective: "Chia sẻ hướng dẫn" } as unknown as Parameters<typeof CandidateSelectionService.write>[0],
    { _id: "campaign", companyCode: "ACME", createdBy: "user", sourceBrief: "Chia sẻ cách chọn thiết bị phù hợp cho nhu cầu hàng ngày.",
      candidateCount: 2, minimumScore: 70, qualityMode: "budget" } as unknown as Parameters<typeof CandidateSelectionService.write>[1],
    "Xu hướng sử dụng thiết bị", undefined, "",
  );
  expect(winner.bodyText).toBe(bodyText + "\n\n#ChọnTheoNhuCầu");
  expect(winner.selected).toBe(true);
  expect(mocks.generate).toHaveBeenCalled();
  expect(mocks.generate.mock.calls.some(([, prompt]) => prompt.includes("KHO TRI THỨC KHÔNG CÓ DỮ LIỆU LIÊN QUAN"))).toBe(true);
  expect(mocks.generate.mock.calls.some(([, prompt]) => prompt.includes("Không trả false chỉ vì brief thiếu tên thương hiệu"))).toBe(true);
  const writingPrompt = mocks.generate.mock.calls.find(([, prompt, config]) => !config.responseSchema.required.includes("matchesBusinessBrief"))?.[1] || "";
  const scoringPrompt = mocks.generate.mock.calls.find(([, prompt, config]) => config.responseSchema.required.includes("matchesBusinessBrief"))?.[1] || "";
  expect(writingPrompt).toContain("Topic brief là ghi chú lập kế hoạch");
  expect(scoringPrompt).toContain("Hướng chủ đề của slot");
  expect(scoringPrompt).toContain("gợi mở cách chọn thiết bị phù hợp");
  expect(scoringPrompt).toContain("Không trừ điểm fidelity vì bài bỏ qua tuyên bố");
});

it("keeps each Studio request attached to its scheduled post even if AI reorders the response", async () => {
  vi.stubEnv("OPENROUTER_API_KEY", "test-only");
  const { studioPromptSpec, resolveStudioPrompts } = await import("../../../../../shared/marketing-suite/campaign-studio-prompt");
  const { defaultStudioPlan } = await import("../../../../../shared/marketing-suite/campaign-studio");
  const plans = [
    defaultStudioPlan(1, "image", "1:1"),
    { post: 2, tool: "chart", ratio: "original", chartType: "Biểu đồ cột" } as const,
    { post: 3, tool: "edit-image", ratio: "original", mode: "change-background" } as const,
    defaultStudioPlan(4, "infographic", "9:16"),
    defaultStudioPlan(5, "video", "9:16"),
  ];
  const times = ["08:00", "09:00", "10:00", "11:00", "12:00", "13:00"];
  const slots = times.map((scheduledTime, i) => ({
    scheduledDate: "2026-12-20", scheduledTime, topicBrief: "Chủ đề " + i,
    studioImagePrompt: "Hình " + i, studioVideoPrompt: "Phim " + i,
  }));
  mocks.generate.mockResolvedValueOnce({ text: JSON.stringify({ campaignTitle: "Mộc Lam", contentPillars: ["A"], slots: slots.reverse() }) });
  const strategy = await geminiMarketingService.generateScheduledCampaign({
    prompt: "Giới thiệu sản phẩm", startDate: "2026-12-20", endDate: "2026-12-20",
    postingTimes: times, postsPerDay: times.length, channels: ["Facebook"],
    studioRequests: [...plans.map(plan => studioPromptSpec(plan)!), null],
  });
  const prompt = JSON.stringify(mocks.generate.mock.calls[0]);
  for (const term of ["Tạo ảnh 1:1", "Biểu đồ cột", "nền mới", "infographic 9:16", "Tạo video 9:16"]) expect(prompt).toContain(term);
  expect(strategy.slots.map(slot => [slot.studioImagePrompt, slot.studioVideoPrompt])).toEqual([
    ["Hình 0", ""], ["Hình 1", ""], ["Hình 2", ""], ["Hình 3", ""], ["", "Phim 4"], ["", ""],
  ]);
  expect(resolveStudioPrompts(plans[1], "So sánh").studioImagePrompt).toContain("Biểu đồ cột");
  expect(resolveStudioPrompts({ ...plans[1], prompt: "Giữ nguyên" }, "So sánh", "AI").studioImagePrompt).toBe("Giữ nguyên");
});

it.each(["Hướng dẫn pha trà", ""])("assigns slide scripts by post after AI reorders slots with brief %j", async brief => {
  vi.stubEnv("OPENROUTER_API_KEY", "test-only");
  const times = ["09:00", "10:00"];
  const slots = times.map((scheduledTime,i)=>({
    scheduledDate:"2026-12-20", scheduledTime, topicBrief:"Chủ đề "+i, slideScript:"Kịch bản "+i,
  }));
  mocks.generate.mockResolvedValueOnce({text:JSON.stringify({campaignTitle:"Mộc Lam",contentPillars:["A"],slots:slots.reverse()})});
  const result = await geminiMarketingService.generateScheduledCampaign({
    prompt:"Giới thiệu", startDate:"2026-12-20",endDate:"2026-12-20",postingTimes:times,postsPerDay:2,channels:["Facebook"],
    slideRequests:new Map([[2,{brief,style:"Quiz",ratio:"9:16"}]]),
  });
  expect(JSON.stringify(mocks.generate.mock.calls[0])).toContain(brief || "Nếu slide.brief để trống");
  expect(result.slots.map(slot=>slot.slideScript)).toEqual([undefined,"Kịch bản 1"]);
});

it.each([true, false])("uses planned styles in structured captions without extra model calls (single %s)", async singlePost => {
  vi.stubEnv("OPENROUTER_API_KEY", "test-only");
  const slots = [
    { scheduledDate: "2030-04-01", scheduledTime: "09:00", writingStyle: "FAB", topicBrief: "Tính năng" },
    { scheduledDate: "2030-04-02", scheduledTime: "09:00", writingStyle: "BAB", topicBrief: "Trước và sau" },
  ].slice(0, singlePost ? 1 : 2);
  mocks.generate.mockResolvedValueOnce({ text: JSON.stringify({ campaignTitle: "IGEN", slots: [...slots].reverse() }) });
  const plan = await geminiMarketingService.generateScheduledCampaign({
    singlePost, prompt: "Giới thiệu IGEN", startDate: slots[0].scheduledDate, endDate: slots[slots.length - 1].scheduledDate,
    postingTimes: ["09:00"], postsPerDay: 1, channels: ["Facebook"],
  });
  expect(plan.slots.map(s => s.writingStyle)).toEqual(slots.map(s => s.writingStyle));
  for (const slot of plan.slots) {
    mocks.generate.mockResolvedValueOnce({ text: JSON.stringify({
      title: "IGEN", blocks: [{ type: "hook", text: "Hẹn khách lúc nào?", emoji: "📅" }],
      hashtags: ["IGEN"], outline: "Tư vấn", mediaPrompt: "Scene", voiceScript: "Lời đọc",
    }) });
    const draft = await geminiMarketingService.generateCampaignCandidate({
      ...slot, sourceBrief: "Giới thiệu IGEN", campaignTitle: "IGEN", businessKnowledgeAvailable: true,
      platform: slot.channel, variant: "story",
    });
    expect(draft).toMatchObject({ title: "Hẹn khách lúc nào?", bodyText: "📅 Hẹn khách lúc nào?\n\n#IGEN", mediaPrompt: "Scene", voiceScript: "Lời đọc" });
    const [, prompt, cfg] = mocks.generate.mock.calls.at(-1)!;
    expect(prompt).toContain("Phong cách chính của bài là " + slot.writingStyle);
    expect(cfg.responseSchema.required).toContain("blocks");
    expect(cfg.responseSchema.required).not.toContain("bodyText");
  }
  expect(mocks.generate).toHaveBeenCalledTimes(1 + slots.length);
});
