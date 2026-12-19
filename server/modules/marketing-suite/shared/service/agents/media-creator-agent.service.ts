import { setTimeout as delay } from "node:timers/promises";
import { IMarketingCampaignSlot } from "../../../campaign/interface/marketing-campaign-slot.interface.ts";
import { IMarketingCampaign } from "../../../campaign/interface/marketing-campaign.interface.ts";
import { MarketingContentModel } from "../../../campaign/model/marketing-content.model.ts";
import { MarketingCampaignModel } from "../../../campaign/model/marketing-campaign.model.ts";
import { generateStudioImages } from "../../../../../assistant/studio-images";
import { submitStudioVideoGeneration, getStudioVideoJobStatus, fetchStudioVideoBinary } from "../../../../../assistant/studio-videos";
import { cloudinaryService } from "../cloudinary.service";
import { API_COSTS, walletService } from "../wallet.service.ts";
import { applyCampaignVideoCaption } from "../../../campaign/service/agents/campaign-caption.service.ts";
import { saveUserGeneratedFileUrlToIgenDrive } from "../../../../../service/igen-drive-generated.service";

export class MediaCreatorAgentService {
  public static async createMedia(
    slot: IMarketingCampaignSlot,
    campaign: IMarketingCampaign
  ): Promise<string> {
    if (slot.mediaType === "text") {
      console.log(`[MediaCreatorAgent] Slot ${slot._id} is text-only. Skipping media generation.`);
      return "";
    }

    const content = await MarketingContentModel.findOne({
      _id: slot.marketingContentId,
      companyCode: slot.companyCode,
    });
    if (!content) {
      throw new Error("Thiếu nội dung bài đăng để chuẩn bị media.");
    }

    if ((slot.mediaType === "video" || slot.mediaType === "human-video") ? Boolean(content.videoUrl && /^https:\/\//i.test(content.videoUrl)) : Boolean(content.imageUrl)) {
      if (
        content.videoUrl &&
        (slot.mediaType === "video" ||
          slot.mediaType === "human-video")
      ) {
        return applyCampaignVideoCaption({
          campaign,
          slot,
          content,
          videoUrl: content.videoUrl,
        });
      }
      return content.imageUrl || "";
    }

    if (slot.mediaType === "video" && slot.mediaSource === "ai" && campaign.imageMode === "ai") {
      const prompt = slot.studioVideoPrompt?.trim() || content.mediaPrompt?.trim() || slot.topicBrief?.trim() || content.bodyText?.trim();
      if (!prompt) throw new Error("Thiếu mô tả để tạo video AI.");
      // Studio bills submission. Resume the same job after a worker restart or transient download error.
      if (!content.studioVideoJobId) {
        const job = await submitStudioVideoGeneration({ prompt, aspectRatio: "9:16", resolution: "720p", duration: 6 });
        content.studioVideoJobId = job.jobId;
        await content.save();
      }
      const jobId = content.studioVideoJobId;
      const deadline = Date.now() + 10 * 60_000;
      while (true) {
        const job = await getStudioVideoJobStatus(jobId);
        if (job.status === "completed") break;
        if (["failed", "cancelled", "expired"].includes(job.status)) {
          content.studioVideoJobId = undefined;
          await content.save();
          throw new Error(job.error || "AI Studio không thể hoàn tất video.");
        }
        if (Date.now() >= deadline) throw new Error("AI Studio vẫn đang tạo video. Thử lại để kiểm tra tiến độ.");
        await delay(5000);
      }
      const { buffer } = await fetchStudioVideoBinary(jobId);
      const url = await cloudinaryService.uploadMediaBuffer(buffer, "igen_erp/marketing/video", `studio_${slot._id}`);
      if (!/^https:\/\//i.test(url)) throw new Error("Không lưu được video AI.");
      content.videoUrl = url;
      content.mediaUrls = [url];
      content.mediaType = "video";
      await content.save();
      await saveUserGeneratedFileUrlToIgenDrive({
        userId: campaign.createdBy,
        sourceKey: `campaign-video:${campaign._id}:${slot._id}:${jobId}`,
        sourceModule: "AI Studio",
        name: `Video-chien-dich-${slot._id}.mp4`,
        mimeType: "video/mp4",
        fileUrl: url,
      });
      return applyCampaignVideoCaption({ campaign, slot, content, videoUrl: url });
    }

    const isBudget = campaign.qualityMode === "budget";

    if (slot.mediaType === "video" || slot.mediaType === "human-video") {
      throw new Error("Video chiến dịch phải do khách hàng tải lên. Vui lòng bổ sung video.");
    }

    if (slot.mediaType === "image") {
      const prompt = slot.studioImagePrompt?.trim() || content.mediaPrompt;
      if (!prompt) throw new Error("Thiếu Visual Prompt để tạo ảnh.");
      const imageCost = isBudget ? API_COSTS.CAMPAIGN_IMAGE_BUDGET : API_COSTS.CAMPAIGN_IMAGE_PREMIUM;

      try {
        // Check balance first
        await walletService.checkBalance(campaign.createdBy, imageCost);

        const { images } = await generateStudioImages({
          prompt, aspectRatio: campaign.studioImageRatio || "1:1", count: 1,
        });
        const source = images[0]?.url;
        if (!source) throw new Error("AI Studio chưa trả về ảnh.");
        const imageUrl = await cloudinaryService.uploadMedia(source, "igen_erp/marketing/image");

        if (!/^https:\/\//i.test(imageUrl)) {
          throw new Error("AI không trả về URL ảnh HTTPS hợp lệ.");
        }

        await saveUserGeneratedFileUrlToIgenDrive({
          userId: campaign.createdBy,
          sourceKey: `campaign-image:${campaign._id}:${slot._id}:${content._id}`,
          sourceModule: "AI Studio",
          name: `Anh-chien-dich-${slot._id}.png`,
          mimeType: "image/png",
          fileUrl: imageUrl,
        });

        // Deduct balance
        const billing = await walletService.deductBalance(
          campaign.createdBy,
          imageCost,
          "Tạo ảnh cho chiến dịch tự động (MediaCreatorAgent)",
          `${campaign._id}:${slot._id}:media:image`
        );
        if (billing?.charged) {
          await MarketingCampaignModel.updateOne(
            { _id: campaign._id, companyCode: campaign.companyCode },
            { $inc: { "statistics.actualCost": imageCost } }
          );
        }

        content.imageUrl = imageUrl;
        content.mediaUrls = [imageUrl];
        content.mediaType = "image";
        await content.save();

        console.log(`[MediaCreatorAgent] Generated image successfully: ${imageUrl}`);
        return imageUrl;
      } catch (err: unknown) {
        if ((err as { code?: string })?.code === "AI_SUBSCRIPTION_LIMIT") throw err;
        const errorMsg = err instanceof Error ? err.message : String(err);
        if (campaign.rules?.allowTextOnlyFallback && slot.platform === "Facebook") {
          console.warn(`[MediaCreatorAgent] Image generation failed. Attempting fallback to text-only...`, err);
          slot.mediaType = "text";
          await slot.save();
          content.mediaType = undefined;
          await content.save();
          return "";
        }
        throw new Error(`Tạo ảnh thất bại và không cho phép bài viết chỉ có chữ làm dự phòng. Lỗi chi tiết: ${errorMsg}`);
      }
    }

    throw new Error(`Media type không hỗ trợ: ${slot.mediaType}`);
  }
}
