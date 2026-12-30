import type { Request } from "express";

// Keep new recordings and AI retries in the paid-work bucket.
const meetingPath = /^\/api\/v1\/chatbot\/assistant\/meetings(?:\/([\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12})(\/chunks)?)?$/i;
export function isMeetingSyncRequest(req: Pick<Request, "method" | "originalUrl" | "body">): boolean {
  const match = meetingPath.exec(req.originalUrl.split("?")[0]);
  if (!match) return false;
  if (req.method === "GET") return !match[2];
  return req.method === "POST" && !!match[1] && (!!match[2] ||
    ["heartbeat", "resume", "leave", "finish", "cancel"].includes(req.body?.action));
}
