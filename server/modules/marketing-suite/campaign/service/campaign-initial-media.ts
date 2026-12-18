import { getCampaignMediaUploadFolder } from "../../shared/campaign-media-upload";

export function resolveCampaignUploads(company: string, owner: string, urls: string[], count: number, allowed: boolean, videoOnly: boolean) {
  if (!urls.length) return [];
  if (!allowed || urls.length > count) throw new Error("Danh sách media không khớp với lịch đăng.");
  const cloud = process.env.CLOUDINARY_CLOUD_NAME;
  const folder = getCampaignMediaUploadFolder(company, owner);
  return urls.map(url => {
    const match = /^https:\/\/res\.cloudinary\.com\/([^/]+)\/(image|video)\/upload\/(?:v\d+\/)?(.+)\/([\w-]+\.[a-z0-9]+)$/i.exec(url);
    if (!match || match[1] !== cloud || match[3] !== folder) throw new Error("Tệp nằm ngoài thư mục media chiến dịch của bạn.");
    const type: "image" | "video" = match[2] === "video" ? "video" : "image";
    if (videoOnly && type !== "video") throw new Error("TikTok chỉ hỗ trợ video.");
    return { type, url };
  });
}
