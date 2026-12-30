import mongoose from "mongoose";
import { setTimeout as delay } from "node:timers/promises";
import { SocialIntegrationModel } from "../../shared/model/social-integration.model";
import type { IMarketingContent } from "../interface/marketing-content.interface";

// One reservation per slot/OA. Never repeat a create call with an uncertain result.
const publicationSchema = new mongoose.Schema({
  _id: { type: String, required: true },
  token: { type: String, select: false },
  articleId: String,
}, { timestamps: true });
const Publication = mongoose.model("ZaloCampaignPublication", publicationSchema);

export async function connectedOA(companyCode: string, id: string) {
  const oa = id && await SocialIntegrationModel.findOne({ _id: id, companyCode, platform: "Zalo", isConnected: true })
    .select("username displayName isMock").lean();
  if (!oa || !oa.username) throw new Error("Vui lòng kết nối lại Zalo OA đã chọn.");
  return oa;
}

async function request(action: "create" | "verify", accessToken: string, payload: object) {
  const response = await fetch("https://openapi.zalo.me/v2.0/article/" + action, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(15000),
    headers: { "Content-Type": "application/json", access_token: accessToken },
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw new Error("Không xác nhận được kết quả từ Zalo OA. Hãy kiểm tra bài viết trên OA.");
  return await response.json() as { error: number; message?: unknown; data?: { token?: string; id?: string } };
}

function articleRejection(code: number, message: unknown) {
  const prefix = "Zalo OA từ chối tạo bài viết (mã " + code + ").";
  if (code !== -201) return prefix;
  // Never echo provider text: it can contain URLs, credentials or post content.
  const fields = typeof message === "string"
    ? message.toLowerCase().match(/\b(?:access_token|title|author|description|cover(?:\.(?:photo_url|cover_type|status))?|photo_url|cover_type|body(?:\[\d{1,3}\])?(?:\.(?:type|url|content|caption))?|avatar|related_medias|tracking_link|status|comment|type|content|url)\b/g)
    : null;
  const field = fields?.find(name => name.includes(".") || name === "photo_url") ?? fields?.[0];
  if (!field) return prefix + " Tham số không hợp lệ. Zalo chưa chỉ rõ trường cần sửa.";
  const hint = /cover|photo_url|\.url$|^url$|avatar/.test(field)
    ? " Kiểm tra đường dẫn ảnh công khai và dung lượng tối đa 1 MB mỗi ảnh." : "";
  return prefix + " Trường không hợp lệ: " + field + "." + hint;
}

function articleMetadata(value: string, limit: number) {
  return Array.from(value.trim().replace(/\s+/g, " ")).slice(0, limit).join("").trim();
}

export function articlePayload(content: Pick<IMarketingContent, "title" | "bodyText" | "imageUrl" | "mediaUrls">, author: string) {
  const [cover, ...images] = [...new Set([content.imageUrl, ...(content.mediaUrls || [])].filter(Boolean))];
  const title = content.title?.trim();
  const body = content.bodyText?.trim();
  if (!cover || !title || !body || Array.from(title).length > 150) {
    throw new Error("Bài Zalo OA cần ảnh bìa, tiêu đề tối đa 150 ký tự và nội dung.");
  }
  return {
    type: "normal", title, author: articleMetadata(author, 50) || "Zalo OA",
    description: articleMetadata(body, 300),
    cover: { cover_type: "photo", photo_url: cover, status: "show" },
    body: [{ type: "text", content: body }, ...images.map(url => ({ type: "image", url }))],
    status: "show", comment: "show",
  };
}

export async function publishArticles(companyCode: string, slotId: string, ids: (string | undefined)[], content: IMarketingContent,
  imagesToCheck: ReadonlySet<string> = new Set()) {
  if (!ids.length) throw new Error("Chưa chọn Zalo OA.");
  let messenger: Promise<typeof import("../../message/service/zalo-messenger.service")> | undefined;
  const targets = await Promise.all(ids.map(async id => {
    const oa = await connectedOA(companyCode, id || "");
    if (oa.isMock) throw new Error("Zalo OA giả lập chỉ dùng để xem thử.");
    const { zaloMessengerService } = await (messenger ??= import("../../message/service/zalo-messenger.service"));
    const access = await zaloMessengerService.getAccessTokenByOAId(String(oa.username), companyCode);
    if (!access) throw new Error("Hãy kết nối lại Zalo OA trước khi đăng.");
    return { key: [companyCode, slotId, id].join(":"), access, payload: articlePayload(content, oa.displayName || "Zalo OA") };
  }));
  const published: string[] = [];
  const replacements = new Map<string, string>();
  for (const { key, access, payload } of targets) {
    const previous = await Publication.findById(key).select("+token").lean();
    if (previous?.articleId) {
      published.push(previous.articleId);
      continue;
    }
    let token = previous?.token;
    if (!previous) {
      // Prepare once per image across OAs, before reserving the non-repeatable create call.
      if (imagesToCheck.size) {
        const { prepareZaloImage } = await import("./zalo-image");
        for (const url of imagesToCheck) {
          if (!replacements.has(url)) replacements.set(url, await prepareZaloImage(url));
        }
        const cover = payload.cover.photo_url;
        payload.cover.photo_url = replacements.get(cover) ?? cover;
        for (const item of payload.body) {
          if ("url" in item && item.url) item.url = replacements.get(item.url) ?? item.url;
        }
      }
      await Publication.create({ _id: key });
      const result = await request("create", access, payload);
      if (typeof result.error === "number" && result.error !== 0) {
        await Publication.deleteOne({ _id: key });
        throw new Error(articleRejection(result.error, result.message));
      }
      token = result.data?.token;
      if (token) await Publication.updateOne({ _id: key }, { $set: { token } });
    }
    if (!token) throw new Error("Hãy kiểm tra bài trên Zalo OA trước khi đăng lại để tránh trùng bài.");
    let articleId: string | undefined;
    for (let attempt = 0; attempt < 4 && !articleId; attempt++) {
      if (attempt) await delay(1500);
      const result = await request("verify", access, { token });
      if (result.error === 0 && result.data?.id) articleId = String(result.data.id);
    }
    if (!articleId) throw new Error("Zalo OA chưa xác nhận mã bài viết. Hãy thử lại để kiểm tra kết quả.");
    await Publication.updateOne({ _id: key }, { $set: { articleId }, $unset: { token: 1 } });
    published.push(articleId);
  }
  return published[0];
}
