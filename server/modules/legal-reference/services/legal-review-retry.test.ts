import { afterEach, expect, it, vi } from "vitest";
import { reviewLegalAnswer } from "./legal-claims";

const row = { citation: "[1]", text: "Việc đăng ký cần đáp ứng điều kiện.", title: "Luật A", symbol: "01/2026/QH15" };
const analysis = { query: "Tôi có cần đăng ký không?", tasks: ["Kiểm tra điều kiện"], topics: [] };
const check = (retry = false) => reviewLegalAnswer(row.text + " [1]", [row], analysis, retry);

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it("rechecks the same draft after an HTTP 502 and requires a complete verdict", async () => {
  vi.stubEnv("OPENROUTER_API_KEY", "fixture");
  const content = JSON.stringify({
    verdicts: [{ id: 1, status: "supported" }], missingFact: false,
    assessment: { direct: true, complete: true, facts: true, scope: true, exceptions: true },
  });
  const post = vi.fn().mockResolvedValueOnce(new Response("busy", { status: 502 }))
    .mockResolvedValueOnce(Response.json({ choices: [{ message: { content } }] }));
  vi.stubGlobal("fetch", post);
  expect((await check()).used).toEqual([row]);
  expect(post).toHaveBeenCalledTimes(2);
  expect(post.mock.calls[1][1].body).toBe(post.mock.calls[0][1].body);
});

it.each([[403, false], [502, true]] as const)("does not multiply attempts for status %s on repair=%s", async (status, repair) => {
  vi.stubEnv("OPENROUTER_API_KEY", "fixture");
  const post = vi.fn().mockResolvedValueOnce(new Response("unavailable", { status }));
  vi.stubGlobal("fetch", post);
  await expect(check(repair)).rejects.toMatchObject({ status });
  expect(post).toHaveBeenCalledTimes(1);
});
