import { setTimeout as delay } from "node:timers/promises";
import { IMarketingCampaignSlot } from "../../../campaign/interface/marketing-campaign-slot.interface.ts";
import { IMarketingCampaign } from "../../../campaign/interface/marketing-campaign.interface.ts";
import { MarketingContentModel } from "../../../campaign/model/marketing-content.model.ts";
import { MarketingCampaignModel } from "../../../campaign/model/marketing-campaign.model.ts";
import { generateStudioImages } from "../../../../../assistant/studio-images";
import { submitStudioVideoGeneration, getStudioVideoJobStatus, fetchStudioVideoBinary } from "../../../../../assistant/studio-videos";
import { captureStudioVideoLastFrame, mergeStudioVideoJobs } from "../../../../../assistant/studio-video-merge";
import { videoParts } from "../../../campaign/service/campaign-video-script";
import { cloudinaryService } from "../cloudinary.service";
import { campaignMediaBrand } from "../../../campaign/service/campaign-media-brand";
import { campaignFont } from "../../../knowledge/service/company-font";
import { drawCampaignTitle } from "../../../campaign/service/campaign-image-title";
import { readImageBuffer } from "../gemini/core";
import { API_COSTS, walletService } from "../wallet.service.ts";
import { applyCampaignVideoCaption } from "../../../campaign/service/agents/campaign-caption.service.ts";
import { saveUserGeneratedFileUrlToIgenDrive } from "../../../../../service/igen-drive-generated.service";

export class MediaCreatorAgentService {
  public static async createMedia(
    slot: IMarketingCampaignSlot,
    campaign: IMarketingCampaign,
    assertActive?: () => Promise<void>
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

    const config = slot.studioPlan;
    const refs = async () => config?.refs?.length
      ? (await import("../../../campaign/service/campaign-studio-references")).readReferences(config, campaign.createdBy, campaign.companyCode)
      : [];
    if (slot.mediaType === "video" && slot.mediaSource === "ai" && campaign.imageMode === "ai") {
      const prompt = slot.studioVideoPrompt?.trim() || content.mediaPrompt?.trim() || slot.topicBrief?.trim() || content.bodyText?.trim() || content.voiceScript?.trim();
      const special = config?.tool === "ai-presenter" || config?.tool === "image-motion" || config?.tool === "long-to-short" ? config : undefined;
      const tools = special && await import("../../../campaign/service/campaign-studio-tools");
      if (!special && !prompt) throw new Error("Thiếu mô tả để tạo video AI.");
      const brand = await campaignMediaBrand(slot);
      // Studio bills submission. Resume the same job after a worker restart or transient download error.
      let rendered: Buffer | undefined;
      let remoteUrl: string | undefined;
      const waitForVideo = async (jobId: string) => {
        const deadline = Date.now() + 10 * 60_000;
        while (true) {
          const job = special && tools ? await tools.checkVideo(special, campaign.createdBy, jobId) : await getStudioVideoJobStatus(jobId);
          if (job.status === "completed") {
            if (special && "url" in job) remoteUrl = job.url;
            break;
          }
          if (["failed", "cancelled", "expired"].includes(job.status)) {
            if (!special) content.studioVideoPartIds = content.studioVideoPartIds?.slice(0, -1);
            content.studioVideoJobId = undefined;
            await content.save();
            throw new Error(job.error || "AI Studio không thể hoàn tất video.");
          }
          if (Date.now() >= deadline) throw new Error("AI Studio vẫn đang tạo video. Thử lại để kiểm tra tiến độ.");
          await delay(5000);
        }
      };
      if (special && tools) {
        if (!content.studioVideoJobId) {
          const request = special.tool === "image-motion"
            ? { ...special, prompt: brand.prompt(special.prompt || "", 2500).trim() || undefined } : special;
          content.studioVideoJobId = await tools.submitVideo(request, campaign.createdBy, campaign.companyCode);
          await content.save();
        }
        if (special.tool !== "ai-presenter") {
          const cost = special.tool === "image-motion" ? API_COSTS.KLING_VIDEO : API_COSTS.OPUSCLIP;
          await walletService.deductBalance(campaign.createdBy, cost, "Tạo video chiến dịch", "studio:" + special.tool + ":" + content.studioVideoJobId);
        }
        await waitForVideo(content.studioVideoJobId!);
      } else {
        const plan = config?.tool === "video" ? config : undefined;
        const aspectRatio = plan?.ratio ?? "9:16";
        const resolution = plan?.resolution ?? "720p";
        const script = content.voiceScript?.trim();
        const multiple = (plan?.refs?.filter(ref => ref.kind === "video").length ?? 0) > 1;
        // Jobs submitted before segmented video support already cover the entire post.
        const legacy = content.studioVideoJobId && !content.studioVideoPartIds;
        const parts = legacy || (!script && plan?.duration)
          ? [{ text: "", duration: plan?.duration ?? 15 }]
          : videoParts(script || prompt!, multiple);
        const ids = [...(content.studioVideoPartIds ?? (legacy ? [content.studioVideoJobId!] : []))];
        for (let i = Math.max(0, ids.length - 1); i < parts.length; i++) {
          if (!ids[i]) {
            const inputs = i ? [] : await refs();
            const continuation = i ? { firstFrameImage: await captureStudioVideoLastFrame(ids[i - 1]) } : {};
            const part = parts[i];
            const direction = script ? [
              "Đoạn " + (i + 1) + "/" + parts.length + ". Giữ nhất quán nhân vật, giọng đọc và bối cảnh. Không chèn phụ đề.",
              i ? "Tiếp nối chuyển động từ khung hình đầu, không lặp lại phần trước." : "",
              i + 1 < parts.length ? "Chưa kết thúc video." : "",
              "Chỉ đọc nguyên văn lời thoại tiếng Việt sau trong " + part.duration + " giây: " + part.text,
            ].filter(Boolean).join("\n") : "";
            if (i > 0) await assertActive?.();
            const job = await submitStudioVideoGeneration({
              ...continuation,
              ...(inputs.length && { referenceImages: inputs.filter(item => item.kind === "image").map(item => item.dataUrl),
                referenceVideos: inputs.filter(item => item.kind === "video").map(item => item.dataUrl) }),
              prompt: brand.prompt(prompt!, 10000, direction),
              aspectRatio, resolution, duration: part.duration, ...(plan && { modelId: plan.model }),
            });
            ids.push(job.jobId);
            content.studioVideoJobId = job.jobId;
            content.studioVideoPartIds = [...ids];
            await content.save();
          }
          await waitForVideo(ids[i]);
        }
        rendered = ids.length > 1 ? await mergeStudioVideoJobs(ids, resolution, aspectRatio)
          : (await fetchStudioVideoBinary(ids[0])).buffer;
      }
      const jobId = content.studioVideoJobId!;
      if (special && !remoteUrl?.startsWith("https://")) throw new Error("Không nhận được liên kết video.");
      const { logo } = brand;
      const url = remoteUrl ? await cloudinaryService.uploadMedia(remoteUrl, "igen_erp/marketing/video", logo)
        : await cloudinaryService.uploadMediaBuffer(rendered!, "igen_erp/marketing/video", `studio_${slot._id}`, logo);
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
      const plan = config?.tool === "image" || config?.tool === "infographic" ? config : undefined;
      const custom = config?.tool === "chart" || config?.tool === "edit-image" ? config : undefined;
      const prompt = slot.studioImagePrompt?.trim() || content.mediaPrompt;
      if (!custom && !prompt) throw new Error("Thiếu Visual Prompt để tạo ảnh.");
      const imageCost = (plan?.count ?? 1) * (isBudget ? API_COSTS.CAMPAIGN_IMAGE_BUDGET : API_COSTS.CAMPAIGN_IMAGE_PREMIUM);
      const title = content.title?.trim();
      const font = title && !custom && plan?.tool !== "infographic" ? await campaignFont(slot.companyCode, "image") : null;
      const brand = await campaignMediaBrand(slot);
      const { logo } = brand;

      try {
        // Check balance first
        await walletService.checkBalance(campaign.createdBy, imageCost);

        const images = custom
          ? [await (await import("../../../campaign/service/campaign-studio-tools")).processImage({ ...custom,
            prompt: brand.prompt(slot.studioImagePrompt?.trim() || custom.prompt || "", 2000).trim() || undefined,
          }, campaign.createdBy, campaign.companyCode)]
          : (await generateStudioImages({
          ...(plan?.refs?.length && { referenceImage: (await refs())[0].dataUrl }),
          prompt: brand.prompt(plan?.tool === "infographic"
            ? [plan.instruction?.split("Nội dung: ")[0] || "Thiết kế infographic theo bố cục " + (plan.layout || "tự động") + ". Giữ đúng dữ kiện, không tự thêm số liệu.", prompt].join("\n")
            : prompt!, 2000, font ? "Không vẽ chữ. Chừa khoảng trống ở phần dưới ảnh để ghép tiêu đề." : ""),
          aspectRatio: plan?.ratio || campaign.studioImageRatio || "1:1", count: plan?.count ?? 1,
          ...(plan && { tier: plan.tier }),
        })).images;
        if (!images.length) throw new Error("AI Studio chưa trả về ảnh.");
        const urls = await Promise.all(images.map(async (image, index) => {
          let source = image.url;
          if (font && title) {
            if (!source.startsWith("data:")) source = await cloudinaryService.uploadMedia(source, "igen_erp/marketing/image-source");
            const png = await drawCampaignTitle(await readImageBuffer(source), title, font);
            source = "data:image/png;base64," + png.toString("base64");
          }
          const url = await cloudinaryService.uploadMedia(source, "igen_erp/marketing/image", logo);
          if (!url.startsWith("https://")) throw new Error("AI không trả về URL ảnh HTTPS hợp lệ.");
          const suffix = index ? "-" + (index + 1) : "";
          await saveUserGeneratedFileUrlToIgenDrive({
            userId: campaign.createdBy,
            sourceKey: "campaign-image:" + campaign._id + ":" + slot._id + ":" + content._id + suffix,
            sourceModule: "AI Studio", name: "Anh-chien-dich-" + slot._id + suffix + ".png",
            mimeType: "image/png", fileUrl: url,
          });
          return url;
        }));
        const imageUrl = urls[0];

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
        content.mediaUrls = urls;
        content.mediaType = "image";
        await content.save();

        console.log(`[MediaCreatorAgent] Generated image successfully: ${imageUrl}`);
        return imageUrl;
      } catch (err: unknown) {
        if ((err as { code?: string })?.code === "AI_SUBSCRIPTION_LIMIT") throw err;
        const errorMsg = err instanceof Error ? err.message : String(err);
        if (!config && campaign.rules?.allowTextOnlyFallback && slot.platform === "Facebook") {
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
