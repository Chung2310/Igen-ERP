import { getCampaignMediaUploadFolder } from "../../shared/campaign-media-upload";

export type PostMedia = { post: number; urls: string[] };

export function resolveInitialMediaType(input: {
  platform: string;
  suggested: "image" | "video" | "human-video" | "text";
  upload?: "image" | "video";
  hasVideo: boolean;
  hasPlan: boolean;
  mediaPolicy?: string;
}) {
  if (input.platform === "Zalo") return "image";
  if (input.upload) return input.upload;
  if (input.hasVideo) return "video";
  if (input.platform === "TikTok") return input.suggested === "human-video" ? "human-video" : "video";
  if (input.platform === "Facebook" && input.mediaPolicy === "text" && !input.hasPlan) return "text";
  return input.suggested;
}

export function resolvePostMedia(company: string, owner: string, entries: PostMedia[], schedule: { platform: string }[], allowed: boolean, renderPosts: ReadonlySet<number> = new Set()) {
  const slots = new Map<number, { type: "image" | "video"; urls: string[] }>();
  for (const { post, urls } of entries) {
    const index = post - 1;
    if (!Number.isInteger(post) || !schedule[index] || slots.has(index) || !urls.length || new Set(urls).size !== urls.length) {
      throw new Error("Bài hoặc tệp đã chọn không hợp lệ. Hãy kiểm tra lại lịch đăng.");
    }
    if (!allowed) throw new Error("Vui lòng chọn một nguồn media cho bài viết.");
    if (renderPosts.has(post)) throw new Error("Bài " + post + " đã có video đang chờ dựng. Hãy chọn bài khác.");
    const media = validatePostFiles(company, owner, urls, schedule[index].platform === "TikTok");
    slots.set(index, media);
  }
  return slots;
}

export function validatePostFiles(company: string, owner: string, urls: string[], videoOnly = false) {
  const files = resolveCampaignUploads(company, owner, urls, 10, true, videoOnly);
  if (!files.length || (files.length > 1 && files.some(file => file.type === "video"))) {
    throw new Error("Mỗi bài chỉ dùng một video hoặc tối đa 10 ảnh.");
  }
  return { type: files[0].type, urls };
}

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
