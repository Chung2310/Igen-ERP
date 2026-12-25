import { requireFacebookPage, reportFacebookRejection } from "../facebook-page-health";
import { IMarketingCampaignSlot } from "../../../campaign/interface/marketing-campaign-slot.interface.ts";
import { IMarketingCampaign } from "../../../campaign/interface/marketing-campaign.interface.ts";
import { MarketingContentModel } from "../../../campaign/model/marketing-content.model.ts";
import { facebookPostService } from "../facebook-post.service.ts";
import { tiktokService } from "../tiktok.service.ts";
import { resolveFacebookCredentials } from "../../../campaign/service/agents/campaign-utils";
import { marketingCampaignService } from "../../../campaign/service/marketing-campaign.service.ts";
import { recordFacebookPublication } from "../../../campaign/service/facebook-publication.service";
import { assertCampaignMediaReady } from "../../../campaign/service/agents/campaign-media-readiness";

function resolveSlotTargetIntegrationIds(
  slot: IMarketingCampaignSlot,
  campaign: IMarketingCampaign,
): Array<string | undefined> {
  const list = campaign.integrationIdLists?.[slot.platform];
  if (list && list.length > 0) {
    const unique = Array.from(new Set(list.map((id) => String(id)).filter(Boolean)));
    if (unique.length > 0) return unique;
  }
  return [slot.integrationId ? String(slot.integrationId) : undefined];
}

export class PublisherAgentService {
  public static async publish(
    slot: IMarketingCampaignSlot,
    campaign: IMarketingCampaign
  ): Promise<{ status: "published" | "publishing" | "failed"; postId?: string; postUrl?: string }> {
    const content = await MarketingContentModel.findOne({
      _id: slot.marketingContentId,
      companyCode: slot.companyCode,
    });
    if (!content) {
      throw new Error("Không tìm thấy nội dung bài đăng để thực hiện đăng tải.");
    }

    if ((slot.platform === "Zalo" || content.channel === "Zalo") && slot.platform !== content.channel) {
      throw new Error("Kênh của nội dung không khớp với lịch đăng.");
    }
    // 1. Idempotency Check
    if (slot.status === "published" || content.status === "published") {
      if (!(slot.publishedPostId || (slot.platform === "Zalo" ? content.zaloArticleId : slot.platform === "TikTok" ? content.tiktokPostId : content.facebookPostId))) {
        throw new Error("Bài được đánh dấu đã đăng nhưng chưa có mã bài đăng xác nhận từ nền tảng. Cần kiểm tra lại trước khi tiếp tục.");
      }
      console.log(`[PublisherAgent] Slot ${slot._id} or content has already been published. Skipping.`);
      return {
        status: "published",
        postId: slot.publishedPostId || content.zaloArticleId || content.facebookPostId || content.tiktokPostId,
        postUrl: slot.publishedUrl || content.postUrl || content.tiktokShareUrl,
      };
    }
    if (slot.platform === "TikTok" && content.status === "processing" && content.tiktokPublishId) {
      console.log(`[PublisherAgent] TikTok slot ${slot._id} already has publish_id ${content.tiktokPublishId}. Awaiting provider completion.`);
      return { status: "publishing" };
    }
    if (slot.platform === "Facebook" && content.status === "processing" && slot.status === "publishing") {
      return { status: "publishing" };
    }

    // 2. Late Publish Check
    const lateDeadline = new Date(slot.scheduledAt.getTime() + campaign.latePublishWindowMinutes * 60000);
    if (new Date() > lateDeadline) {
      throw new Error("Đã quá cửa sổ cho phép đăng muộn của chiến dịch.");
    }

    // 3. Final media/caption invariant before every platform publish.
    await assertCampaignMediaReady({ campaign, slot, content });

    const targetIntegrationIds = resolveSlotTargetIntegrationIds(slot, campaign);
    if (slot.platform === "Zalo") {
      const { publishArticles } = await import("../../../campaign/service/zalo-article.service");
      const postId = await publishArticles(slot.companyCode, String(slot._id), targetIntegrationIds, content);
      await MarketingContentModel.updateOne({ _id: content._id, companyCode: slot.companyCode },
        { $set: { status: "published", publishedAt: new Date(), zaloArticleId: postId } });
      return { status: "published", postId };
    }

    // 4. Platform specific publishing
    if (slot.platform === "TikTok") {
      console.log(`[PublisherAgent] Publishing slot ${slot._id} to ${targetIntegrationIds.length} TikTok account(s)...`);
      slot.publishRequestedAt = new Date();
      await slot.save();

      const postOptions = slot.tiktokPublishOptions;
      if (!postOptions?.consentAccepted || !postOptions.privacyLevel || !postOptions.videoDurationSeconds) {
        throw new Error("Cần mở màn hình đăng TikTok để chọn quyền riêng tư, xác nhận điều khoản và kiểm tra thời lượng video trước khi đăng.");
      }

      let firstPostId = "";
      let firstPostUrl = "";
      let firstPublishId = "";
      let publishedCount = 0;
      let processingCount = 0;
      let lastError: unknown;

      for (const targetIntegrationId of targetIntegrationIds) {
        try {
          const result = await tiktokService.publishVideo(
            String(content._id),
            postOptions.caption,
            content.videoUrl || "",
            postOptions.privacyLevel,
            undefined,
            undefined,
            undefined,
            targetIntegrationId,
            slot.companyCode,
            postOptions
          );

          if (result.status === "success" && result.data?.success) {
            publishedCount += 1;
            if (!firstPostId) firstPostId = String(result.data.postId || "").trim();
            if (!firstPostUrl) firstPostUrl = String(result.data.shareUrl || "").trim();
          } else {
            processingCount += 1;
            if (!firstPublishId && result.data?.publishId) {
              firstPublishId = String(result.data.publishId);
            }
          }
        } catch (error) {
          lastError = error;
          console.error(`[PublisherAgent] TikTok publish failed for account ${targetIntegrationId || "default"}:`, error);
        }
      }

      if (publishedCount === 0 && processingCount === 0) {
        throw lastError instanceof Error ? lastError : new Error("Đăng TikTok thất bại.");
      }

      if (processingCount === 0 && publishedCount > 0) {
        content.status = "published";
        content.publishedAt = new Date();
        content.tiktokPostId = firstPostId;
        content.tiktokShareUrl = firstPostUrl;
        await content.save();

        slot.status = "published";
        slot.publishedPostId = firstPostId;
        slot.publishedUrl = firstPostUrl;
        await slot.save();

        await marketingCampaignService.syncCampaignStatusAndStats(campaign._id);
        console.log(`[PublisherAgent] Published slot ${slot._id} successfully to ${publishedCount}/${targetIntegrationIds.length} TikTok account(s).`);
        return { status: "published", postId: firstPostId, postUrl: firstPostUrl };
      }

      content.status = "processing";
      if (firstPublishId) {
        content.tiktokPublishId = firstPublishId;
      }
      await content.save();

      console.log(`[PublisherAgent] TikTok publish requested for slot ${slot._id}, awaiting processing/webhook...`);
      return { status: "publishing" };
    } else {
      // Default to Facebook — publish the same post to all selected Facebook Pages
      const targets = await Promise.all(targetIntegrationIds.map(async targetIntegrationId => {
        const credentials = await resolveFacebookCredentials({
          companyCode: slot.companyCode,
          createdBy: campaign.createdBy,
          integrationId: targetIntegrationId,
        });
        const localMock = credentials.isMock && credentials.pageId.startsWith("mock_local_") && process.env.NODE_ENV !== "production";
        if (!localMock) await requireFacebookPage(slot.companyCode, credentials.pageId, credentials.accessToken);
        return { targetIntegrationId, credentials, localMock };
      }));
      const isRetry = !!slot.publishRequestedAt;
      slot.publishRequestedAt = new Date();
      await slot.save();

      await MarketingContentModel.updateOne(
        { _id: content._id, companyCode: slot.companyCode, status: "failed" },
        { $set: { status: "processing" }, $unset: { publishError: 1 } }
      );

      let firstPostId = "";
      let firstPostUrl = "";
      let publishedCount = 0;
      let processingCount = 0;
      let lastErrorMessage = "";
      let lastError: unknown;

      for (const { targetIntegrationId, credentials, localMock } of targets) {
        try {
          if (localMock) {
            const postId = `mock-local-${slot._id}-${targetIntegrationId || "default"}-${Date.now()}`;
            const postUrl = `http://localhost:3000/mock-facebook/${postId}`;
            publishedCount += 1;
            if (!firstPostId) firstPostId = postId;
            if (!firstPostUrl) firstPostUrl = postUrl;
            console.log(`[PublisherAgent] Local mock published slot ${slot._id} to ${credentials.pageId}.`);
            continue;
          }

          console.log(`[PublisherAgent] Publishing slot ${slot._id} to Facebook page ${credentials.pageId}...`);
          const idempotencyKey = targetIntegrationIds.length > 1
            ? `${slot.publishIdempotencyKey}:${targetIntegrationId || "default"}`
            : slot.publishIdempotencyKey;

          const result = await facebookPostService.publishToPage(
            content.bodyText,
            content.imageUrl || "",
            content.videoUrl || "",
            credentials.pageId,
            credentials.accessToken,
            String(content._id),
            "immediate",
            undefined,
            content.title,
            undefined,
            idempotencyKey,
            isRetry, // bypass n8n lock on retry
            content.mediaUrls
          );

          const data = result.data?.data ?? result.data ?? {};
          const postId = String(data.id || data.post_id || "").trim();
          const postUrl = String(data.postUrl || data.permalink_url || "").trim();
          const providerStatus = String(data.status || "").toLowerCase();

          if (["failed", "error"].includes(providerStatus)) {
            lastErrorMessage = data.error || data.message || "Đăng Facebook thất bại.";
          } else if (postId && !["processing", "pending", "queued", "publishing"].includes(providerStatus)) {
            publishedCount += 1;
            if (!firstPostId) firstPostId = postId;
            if (!firstPostUrl) firstPostUrl = postUrl;
          } else {
            processingCount += 1;
          }
        } catch (error) {
          if ((error as { code?: string })?.code === "FACEBOOK_RECONNECT") {
            await reportFacebookRejection(slot.companyCode, credentials.pageId, credentials.accessToken)
              .catch(() => console.warn("[Facebook] Không thể cập nhật trạng thái kết nối."));
          }
          lastError = error;
          lastErrorMessage = error instanceof Error ? error.message : "Không thể gửi yêu cầu đăng Facebook qua n8n.";
          console.error(`[PublisherAgent] Facebook publish failed for account ${targetIntegrationId || "default"}:`, error);
        }
      }

      if (publishedCount === 0 && processingCount === 0) {
        const current = await recordFacebookPublication(String(content._id), {
          status: "failed",
          error: lastErrorMessage || "Đăng Facebook thất bại.",
          requiresReconnect: (lastError as { code?: string })?.code === "FACEBOOK_RECONNECT",
        }, slot.companyCode);
        if (current?.status === "published") {
          await marketingCampaignService.syncCampaignStatusAndStats(campaign._id);
          return { status: "published", postId: current.facebookPostId, postUrl: current.postUrl };
        }
        if (lastError instanceof Error) throw lastError;
        throw new Error(current?.publishError || lastErrorMessage || "Đăng Facebook thất bại.");
      }

      const finalStatus = processingCount === 0 && publishedCount > 0 ? "published" : "processing";
      const current = await recordFacebookPublication(String(content._id), {
        status: finalStatus,
        postId: firstPostId || undefined,
        postUrl: firstPostUrl || undefined,
      }, slot.companyCode);
      if (!current) throw new Error("Không tìm thấy nội dung bài đăng để cập nhật kết quả Facebook.");
      if (current.status === "published") {
        await marketingCampaignService.syncCampaignStatusAndStats(campaign._id);
        return { status: "published", postId: current.facebookPostId, postUrl: current.postUrl };
      }
      if (current.status === "failed") throw new Error(current.publishError || "Đăng Facebook thất bại.");
      return { status: "publishing" };
    }
  }
}
