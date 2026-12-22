import { Router, type RequestHandler } from "express";
import type { AuthenticatedRequest } from "../middleware/auth";
import { hasCompleteFeatures } from "../service/erp-features";
import { isAssistantVisualTool } from "../../src/shared/assistant-visual-tools";

const requireVisualTools: RequestHandler = async (req, res, next) => {
  try {
    if (await hasCompleteFeatures((req as AuthenticatedRequest).user?.companyCode)) return next();
    res.status(403).json({ success: false, code: "ERP_ASSISTANT_VISUAL_TOOLS_UNAVAILABLE",
      message: "Tạo biểu đồ, slide và sơ đồ tư duy bằng AI cần gói Toàn diện còn hiệu lực." });
  } catch (error) { next(error); }
};

export const visualToolsGuard = Router();
visualToolsGuard.use(["/studio/charts", "/studio/slides", "/studio/mindmaps"], requireVisualTools);

export const notebookOutputGuard: RequestHandler = (req, res, next) => {
  // Older clients send the output template without the structured output kind.
  const legacyVisual = /^Từ nội dung phân tích, tạo (biểu đồ|sơ đồ tư duy|slide)(?:\s|$)/iu.test(req.body.instructions);
  if (legacyVisual || isAssistantVisualTool(req.body.outputKind)) return requireVisualTools(req, res, next);
  next();
};
