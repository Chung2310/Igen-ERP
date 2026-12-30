import type { Request } from "express";
import { isMeetingSyncRequest } from "./rate-limit-meetings";

// Match exact routes and the request ID format enforced by the assistant.
// Conversation state can also deliver an already requested file, so keep
// session reads on a separate, bounded budget from lightweight polling.
const uuid = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i;
const base = "/api/v1/chatbot/assistant/";

export function chatbotRateClass(req: Pick<Request, "method" | "originalUrl" | "body">) {
  const path = req.originalUrl.split("?")[0].toLowerCase();
  if (req.method === "POST" && path === base + "turns" &&
      req.body?.mode === "qa" && req.body.legalMode === true && typeof req.body.text === "string" &&
      !("schemaVersion" in req.body) && !req.body.attachment && !req.body.attachmentRefs) return "legal";
  if (req.method === "GET" && path.startsWith(base)) {
    const route = path.slice(base.length).replace(/\/$/, "");
    const parts = route.split("/");
    if (uuid.test(parts[1] ?? "")) {
      if (parts[0] === "turns" && parts.length === 3 && parts[2] === "status") return "progress";
      if (parts[0] === "jobs" && parts.length === 2) return "progress";
      if (parts[0] === "conversations" && parts.length === 2) return "session";
    }
    if (["conversations", "settings", "projects", "workflows"].includes(route)) return "session";
  }
  return isMeetingSyncRequest(req) ? "meeting" : "expensive";
}
