import { createHash } from "node:crypto";
import { Router } from "express";
import { model, Schema } from "mongoose";
import Joi from "joi";
import type { AuthenticatedRequest } from "../../shared/middleware/auth";

// Separate from executable campaigns. A cleared draft retains its revision to fence stale tabs.
const PlannerDraft = model("MarketingPlannerDraft", new Schema({
  _id: String,
  revision: { type: Number, required: true },
  snapshot: String,
}, { timestamps: true }));

export const plannerDraftRouter = Router();
const updateSchema = Joi.object({
  scope: Joi.string().length(64).required(),
  revision: Joi.number().integer().min(0).required(),
  snapshot: Joi.string().max(2_000_000).allow(null).required(),
}).required();

function validSnapshot(text: string) {
  try {
    const state = JSON.parse(text);
    return state?.version === 1 && typeof state.prompt === "string" && typeof state.initialBrief === "string"
      && ["quick", "schedule", "media"].includes(state.setupStep)
      && Array.isArray(state.selectedPlatforms) && state.selectedPlatforms.length > 0
      && state.selectedPlatforms.every((p: unknown) => ["Facebook", "TikTok", "Zalo"].includes(String(p)))
      && Array.isArray(state.postingTimes) && Array.isArray(state.videoDrafts);
  } catch { return false; }
}

plannerDraftRouter.use((req, res, next) => {
  const user = (req as AuthenticatedRequest).user;
  if (!user?.companyCode || !user.id) return res.sendStatus(403);
  res.locals.draftKey = createHash("sha256").update(JSON.stringify([user.companyCode, String(user.id)])).digest("hex");
  res.set("Cache-Control", "no-store");
  next();
});

plannerDraftRouter.get("/", async (_req, res, next) => {
  try {
    const row = await PlannerDraft.findById(res.locals.draftKey).select("revision snapshot -_id").lean();
    res.json({ data: { scope: res.locals.draftKey, ...(row ?? { revision: 0, snapshot: null }) } });
  } catch (error) { next(error); }
});

plannerDraftRouter.put("/", async (req, res, next) => {
  const { error } = updateSchema.validate(req.body, { convert: false });
  if (error || (req.body.snapshot !== null && !validSnapshot(req.body.snapshot))) {
    return res.status(400).json({ message: "Bản đang soạn không hợp lệ hoặc quá lớn." });
  }
  const { revision, snapshot } = req.body;
  const key = res.locals.draftKey;
  // An autosave from a tab left open across a login must never follow the new token.
  if (req.body.scope !== key) return res.status(409).json({ message: "Tài khoản đã thay đổi. Hãy tải lại trang." });
  try {
    // Concurrent first saves compete on the unique _id. Later writes compare revisions.
    const result = await PlannerDraft.updateOne({ _id: key, revision },
      { $set: { snapshot }, $inc: { revision: 1 } }, { upsert: revision === 0 });
    if (result.matchedCount || result.upsertedCount) return res.json({ data: { revision: revision + 1 } });
  } catch (err) {
    if ((err as { code?: number }).code !== 11000) return next(err);
  }
  try {
    const current = await PlannerDraft.findById(key).lean();
    if (current && current.snapshot === snapshot) return res.json({ data: { revision: current.revision } });
    res.status(409).json({ message: "Bản đang soạn đã thay đổi ở nơi khác." });
  } catch (err) { next(err); }
});
