import { Schema, model } from "mongoose";

const item = new Schema({
  _id: { type: String, required: true },
  account: { type: String, required: true },
  videoId: { type: String, required: true },
  commentId: { type: String, required: true },
  caption: String,
  author: String,
  text: { type: String, required: true },
  postedAt: { type: Date, required: true },
  status: { type: String, enum: ["open", "sending", "sent", "unknown"], default: "open" },
  reply: String,
  source: { type: String, enum: ["ai", "human", "tiktok"] },
  replyId: String,
  aiFailed: Boolean,
  hidden: Boolean,
  visibilityAt: Number,
}, { timestamps: true });
item.index({ account: 1, postedAt: -1, _id: -1 });
export const TikTokComment = model("TikTokComment", item);

export const TikTokCommentSync = model("TikTokCommentSync", new Schema({
  _id: { type: String, required: true },
  enabledAt: Date,
  startedAt: Date,
}));
