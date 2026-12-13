import { FBConversationModel } from "../model/fb-messenger.model.ts";
import { ZaloConversationModel } from "../model/zalo-messenger.model.ts";
import { TikTokConversationModel } from "../model/tiktok-messenger.model.ts";

export type HumanResumeChannel = "facebook" | "zalo" | "tiktok";

export async function scheduleHumanAutoResume(input: {
  channel: HumanResumeChannel;
  platformId: string;
  conversationId: string;
  messageId: string;
  messageAt: Date;
  dueAt: Date;
}) {
  const scope = input.channel === "facebook" ? { pageId: input.platformId }
    : input.channel === "zalo" ? { oaId: input.platformId }
      : { businessAccountId: input.platformId };
  const model: any = input.channel === "facebook" ? FBConversationModel
    : input.channel === "zalo" ? ZaloConversationModel : TikTokConversationModel;
  const result = await model.updateOne({
    _id: input.conversationId,
    ...scope,
    $or: [
      { lastHumanReplyAt: null },
      { lastHumanReplyAt: { $lt: input.messageAt } },
      { lastHumanReplyAt: input.messageAt, aiResumeSourceMessageId: { $ne: input.messageId } },
    ],
  }, {
    $set: {
      lastHumanReplyAt: input.messageAt,
      aiPausedUntil: input.dueAt,
      aiResumeStatus: "pending",
      aiResumeAt: input.dueAt,
      aiResumeSourceMessageId: input.messageId,
      aiResumeAttempts: 0,
    },
    $unset: { aiResumeLeaseToken: 1, aiResumeLeaseUntil: 1 },
  });
  return result.modifiedCount > 0;
}
