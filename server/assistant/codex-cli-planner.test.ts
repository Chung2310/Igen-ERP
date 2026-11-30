import { afterEach, describe, expect, it, vi } from "vitest";
import { buildCodexCliArgs, codexCliPlannerChat, summarizeCodexCliFailure } from "./codex-cli-planner";

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("Codex CLI planner invocation", () => {
  it("keeps the dynamic planner schema in the prompt instead of passing it as a strict output schema", () => {
    const plannerArgs = buildCodexCliArgs("planner", undefined, "gpt-6.2-sol");
    expect(plannerArgs).not.toContain("--output-schema");
    expect(plannerArgs).toContain("gpt-6.2-sol");

    const analysisArgs = buildCodexCliArgs("analysis", "response-schema.json");
    expect(analysisArgs).toEqual(expect.arrayContaining(["--output-schema", "response-schema.json"]));
  });

  it("summarizes structured stderr metadata without retaining prompt text", () => {
    const summary = summarizeCodexCliFailure('ERROR: {"type":"error","error":{"message":"private user prompt","type":"invalid_request_error","param":"text.format.schema","code":"invalid_json_schema"},"status":400}');

    expect(summary).toBe("provider_error invalid_request_error invalid_json_schema text.format.schema");
    expect(summary).not.toContain("private user prompt");
  });

  it("classifies sandbox policy denials without returning raw CLI output", () => {
    expect(summarizeCodexCliFailure('CreateProcess rejected: blocked by policy for "private command"'))
      .toBe("sandbox_command_blocked");
  });

  it("sends planner work to the authenticated VPS runner without requiring a container workspace", async () => {
    vi.stubEnv("ASSISTANT_CODEX_CLI_RUNNER_URL", "http://host.docker.internal:8787");
    vi.stubEnv("ASSISTANT_CODEX_CLI_RUNNER_TOKEN", "runner-test-token-with-at-least-32-bytes");
    vi.stubEnv("ASSISTANT_CODEX_CLI_MODEL", "gpt-6.2-sol");
    vi.stubEnv("ASSISTANT_CODEX_CLI_CWD", "");
    const fetchMock = vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      expect(init?.method).toBe("POST");
      expect(new Headers(init?.headers).get("authorization")).toBe("Bearer runner-test-token-with-at-least-32-bytes");
      const body = JSON.parse(String(init?.body || "{}"));
      expect(body).toMatchObject({ task: "planner", responseSchema: { type: "object" }, model: "gpt-6.2-sol" });
      expect(body.prompt).toContain("Which action should I use?");
      return Response.json({ text: '{"actionId":"employee.list","values":{}}' });
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await codexCliPlannerChat({
      model: "gpt-6.2-sol",
      responseSchema: { type: "object" },
      messages: [{ role: "user", content: "Which action should I use?" }],
    } as any);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.text).toBe('{"actionId":"employee.list","values":{}}');
  });
});
