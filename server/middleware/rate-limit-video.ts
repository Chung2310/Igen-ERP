import type { Request } from "express";

/** Reading an existing video job must not consume the quota for starting paid work. */
export function isStudioVideoReadRequest(req: Pick<Request, "method" | "originalUrl">): boolean {
  if (req.method !== "GET") return false;
  return /^\/api\/v1\/chatbot\/assistant\/studio\/videos\/[^/]+(?:\/content)?$/.test(req.originalUrl.split("?")[0]);
}
