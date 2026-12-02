import { describe, expect, it } from "vitest";
import { isStudioVideoReadRequest } from "./rate-limit-video";

describe("studio video rate limit", () => {
  it("keeps status and content reads outside the paid-work quota", () => {
    expect(isStudioVideoReadRequest({ method: "GET", originalUrl: "/api/v1/chatbot/assistant/studio/videos/job-1" })).toBe(true);
    expect(isStudioVideoReadRequest({ method: "GET", originalUrl: "/api/v1/chatbot/assistant/studio/videos/job-1/content?index=0" })).toBe(true);
    expect(isStudioVideoReadRequest({ method: "POST", originalUrl: "/api/v1/chatbot/assistant/studio/videos" })).toBe(false);
    expect(isStudioVideoReadRequest({ method: "GET", originalUrl: "/api/v1/chatbot/assistant/studio/videos" })).toBe(false);
    expect(isStudioVideoReadRequest({ method: "GET", originalUrl: "/api/v1/chatbot/assistant/studio/images/job-1" })).toBe(false);
  });
});
