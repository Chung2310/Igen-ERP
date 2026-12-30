import { expect, it } from "vitest";
import { isMeetingSyncRequest } from "./rate-limit-meetings";

const base = "/api/v1/chatbot/assistant/meetings";
const current = base + "/fe23b51a-e71b-4fc6-aac0-70d2d5fc2210";
const sync = (originalUrl: string, method = "POST", action?: string) =>
  isMeetingSyncRequest({ method, originalUrl, body: { action } });

it("separates ongoing recording traffic from the paid chatbot quota", () => {
  expect(sync(current + "/chunks")).toBe(true);
  expect(sync(current + "/chunks?recover=1")).toBe(true);
  expect(sync(current, "GET")).toBe(true);
  expect(sync(base, "GET")).toBe(true);
  for (const action of ["heartbeat", "resume", "finish", "leave", "cancel"]) {
    expect(sync(current, "POST", action)).toBe(true);
  }
});

it("keeps starts, AI retries, unrelated calls and invalid paths on the regular limiter", () => {
  expect(sync(base)).toBe(false);
  expect(sync(current, "POST", "retry")).toBe(false);
  expect(sync(current + "/chunks/other")).toBe(false);
  expect(sync(base + "/other/chunks")).toBe(false);
  expect(sync("/api/v1/chatbot/assistant/turn?next=" + current)).toBe(false);
});
