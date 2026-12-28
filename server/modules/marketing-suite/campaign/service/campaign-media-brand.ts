import type { IMarketingCampaignSlot } from "../interface/marketing-campaign-slot.interface";
import { activeLogo, logoColors } from "../../knowledge/service/company-logo";
import { aiKnowledgeService } from "../../knowledge/service/ai-knowledge.service";
import { readImageBuffer } from "../../shared/service/gemini/core";
import { campaignKnowledgeScope } from "./campaign-knowledge";

// Only pass color values to Studio, never whole knowledge chunks or their instructions.
export function guidelineColors(text: string) {
  const hex = text.match(/#(?:[a-f\d]{6}|[a-f\d]{3})\b/gi);
  if (hex) return [...new Set(hex.map(value => value.toUpperCase()))].slice(0, 5);
  const lines = text.split(/[\n.!?]/).filter(line => /màu|palette|colou?r/i.test(line));
  const names = lines.join(" ").toLowerCase().match(/(?<!\p{L})(?:xanh(?: dương| lá cây| lá| lục| lam| biển| navy| ngọc| da trời| rêu)?|đỏ(?: đô)?|vàng(?: đồng| kim)?|cam|tím|trắng|đen|hồng|nâu|xám|be)(?: nhạt| đậm| pastel)?(?!\p{L})/gu);
  return [...new Set(names)].slice(0, 5);
}

export async function campaignMediaBrand(slot: IMarketingCampaignSlot) {
  const logo = await activeLogo(slot.companyCode);
  let colors: string[] = [];
  if (slot.companyCode && slot.platform) {
    try {
      const scope = await campaignKnowledgeScope(slot.companyCode, slot.platform, slot.integrationId);
      const result = await aiKnowledgeService.searchRelevantContext({
        ...scope, query: "Bảng màu thương hiệu, mã màu HEX, màu chủ đạo và màu phụ, brand color palette",
        documentTypes: ["brand_guideline"], strictDocumentTypes: true, topK: 3, maxContextChars: 2400,
      });
      colors = guidelineColors(result.contextText);
    } catch {
      console.warn("Không đọc được bảng màu thương hiệu cho chiến dịch.");
    }
  }
  let logoPalette = logo?.colors;
  if (logo && !logoPalette) {
    try {
      // Logos uploaded before palette storage still work without a re-upload.
      logoPalette = await logoColors(await readImageBuffer(logo.url));
    } catch {
      console.warn("Không lấy được màu từ logo chiến dịch.");
    }
  }
  if (!colors.length) colors = logoPalette ?? [];
  const [r, g, b] = Buffer.from(logoPalette?.[0]?.slice(1) || "FFFFFF", "hex");
  const background = !logoPalette ? "" : (r * 299 + g * 587 + b * 114 > 150000 ? " tối" : " sáng");
  const guidance = [
    colors.length ? "Dùng màu thương hiệu " + colors.join(", ") + " cho nền và điểm nhấn nhất quán, giữ màu thật của sản phẩm. Không in mã màu." : "",
    logo ? "Chừa vùng nền" + background + " đơn giản ở góc trên bên trái (25% chiều rộng, 20% chiều cao) trong mọi khung hình để ghép logo gốc. Không tự vẽ thêm logo." : "",
  ].filter(Boolean).join("\n");
  return {
    logo: logo?.publicId,
    prompt(base: string, limit: number, direction = "") {
      const suffix = [guidance, direction].filter(Boolean).map(line => "\n" + line).join("");
      return base.slice(0, Math.max(0, limit - suffix.length)) + suffix;
    },
  };
}
