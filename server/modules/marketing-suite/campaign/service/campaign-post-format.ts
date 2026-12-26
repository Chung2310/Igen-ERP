import { ensureKnowledgeContactFooter } from "./agents/campaign-contact-footer";

export const POST_FORMAT = "Trong bodyText, viết như đang trò chuyện với một người đọc cụ thể. Mở bằng tình huống đời thường hoặc câu hỏi chạm đúng khó khăn, cho thấy sự đồng cảm, dùng ví dụ có căn cứ và kết bằng một hành động dễ thực hiện. Tránh sáo ngữ, lời hứa quá mức và xen tiếng Anh khi có từ Việt tự nhiên. Viết tiêu đề theo kiểu câu tiếng Việt, giữ đúng tên riêng. Tự chọn loại, số lượng và vị trí emoji cho từng bài theo chủ đề, cảm xúc, đối tượng đọc, giọng thương hiệu và nền tảng. Dùng emoji khi giúp diễn đạt cảm xúc hoặc phân biệt các ý trong danh sách. Không áp chỉ tiêu số lượng, không lặp cùng một mẫu giữa các bài. Có thể không dùng emoji nếu bài trang trọng, nhạy cảm hoặc không cần điểm nhấn. Ưu tiên yêu cầu cụ thể của người dùng và quy chuẩn thương hiệu. Soát lỗi chính tả, từ lặp và hashtag trước khi trả bài. Trong bodyText, tách mở bài, nội dung và lời kêu gọi hành động bằng dòng trống. Mỗi đoạn 1–2 câu ngắn. Kết thúc bằng một dòng riêng gồm 3–5 hashtag sát chủ đề, ưu tiên hashtag bắt buộc. Tính cả hashtag và khoảng cách trong giới hạn ký tự của nền tảng (TikTok 2.200).";

function paragraphs(line: string) {
  if (/^([-•*]|\d+[.)])\s/.test(line)) return line;
  const sentences = line.split(/(?<=[.!?…])\s+(?=[\p{Lu}\p{Extended_Pictographic}])/u);
  if (line.length < 150 && sentences.length < 3) return line;
  const blocks: string[] = [];
  for (let i = 0; i < sentences.length; i++) {
    const sentence = sentences[i];
    const previous = blocks[blocks.length - 1];
    if (i > 1 && i % 2 === 0 && i < sentences.length - 1 && previous.length + sentence.length < 240) {
      blocks[blocks.length - 1] += " " + sentence;
    } else {
      blocks.push(sentence);
    }
  }
  return blocks.map(block => {
    if (block.length <= 320) return block;
    return block.replace(/(.{140,240}[,;:]|.{140,240})\s+(?=.{60})/gu, "$1\n\n");
  }).join("\n\n");
}

export function formatCampaignPost(text: string, topic: string, required: string[] = [], context = "") {
  const body = text.trim().replace(/\r\n?/g, "\n").replace(/\\n/g, "\n");
  if (!body) return "";
  const tags = new Map<string, string>();
  function add(tag: string) {
    const key = tag.normalize().toLocaleLowerCase("vi");
    if (!tags.has(key)) tags.set(key, tag);
  }
  for (const group of required) {
    for (const word of group.match(/[\p{L}\p{M}\p{N}_]+/gu) || []) add("#" + word);
  }
  const ending = body.match(/(?:^|\s)(?:#[\p{L}\p{M}\p{N}_]+[,\s]*)+$/u);
  const prose = ending ? body.slice(0, ending.index).trim() : body;
  if (!prose) return "";
  for (const tag of ending?.[0].match(/#[\p{L}\p{M}\p{N}_]+/gu) || []) add(tag);
  const inline = [...prose.matchAll(/(?:^|\s)(#[\p{L}\p{M}\p{N}_]+)/gu)];
  if (!tags.size && !inline.length) {
    const words = topic.match(/[\p{L}\p{M}\p{N}]+/gu)?.slice(0, 5) || [];
    add("#" + (words.map(word => word[0].toUpperCase() + word.slice(1)).join("") || "Marketing"));
  }
  for (const match of inline) tags.delete(match[1].normalize().toLocaleLowerCase("vi"));
  const formatted = prose.split("\n").map(line => paragraphs(line.trimEnd())).join("\n").replace(/\n{3,}/g, "\n\n");
  const post = ensureKnowledgeContactFooter(formatted, context);
  return tags.size ? post + "\n\n" + [...tags.values()].join(" ") : post;
}
