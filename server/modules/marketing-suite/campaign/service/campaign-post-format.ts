import { ensureKnowledgeContactFooter } from "./agents/campaign-contact-footer";

export const POST_FORMAT = "Trong bodyText, viết như đang trò chuyện với một người đọc cụ thể. Mở bằng tình huống đời thường hoặc câu hỏi chạm đúng khó khăn, cho thấy sự đồng cảm, dùng ví dụ có căn cứ và kết bằng một hành động dễ thực hiện. Tránh sáo ngữ, lời hứa quá mức và xen tiếng Anh khi có từ Việt tự nhiên. Viết tiêu đề theo kiểu câu tiếng Việt, giữ đúng tên riêng. Dùng 1–3 emoji đúng ngữ cảnh ở ý chính hoặc lời mời tương tác, không rải ở đầu mọi đoạn. Bỏ emoji khi người dùng hoặc thương hiệu yêu cầu, hoặc nội dung nhạy cảm, trang trọng. Soát lỗi chính tả, từ lặp và hashtag trước khi trả bài. Trong bodyText, tách mở bài, nội dung và lời kêu gọi hành động bằng dòng trống. Mỗi đoạn 1–2 câu ngắn. Kết thúc bằng một dòng riêng gồm 3–5 hashtag sát chủ đề, ưu tiên hashtag bắt buộc. Tính cả hashtag và khoảng cách trong giới hạn ký tự của nền tảng (TikTok 2.200).";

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


type PostOptions = { platform?: string; instructions?: string; forbiddenTerms?: string[] };

function addPostEmoji(prose: string, options: PostOptions, budget: number) {
  const guidance = options.instructions || "";
  if (budget < 3 || /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u.test(prose)
    || /(?:không|tránh|bỏ|cấm|hạn chế|no |without |avoid )[^.!?\n]{0,35}(?:emoji|icon|biểu tượng|biểu cảm|emoticon)|chỉ dùng chữ|trang trọng|nghiêm túc/iu.test(guidance)
    || /chia buồn|cáo phó|tưởng niệm|tang lễ|xin lỗi|thiên tai|thương vong/iu.test(guidance + "\n" + prose)) return prose;

  const lines = prose.split("\n");
  const first = lines.findIndex(line => /^\p{L}/u.test(line) && !/^(?:https?:|hotline|email|địa chỉ)/i.test(line));
  if (first < 0) return prose;
  function mark(index: number, emoji: string) {
    if (budget < emoji.length + 1 || options.forbiddenTerms?.includes(emoji)) return;
    lines[index] = emoji + " " + lines[index];
    budget -= emoji.length + 1;
  }
  const intro = lines[first];
  const icon = /cà phê|cafe/iu.test(intro) ? "☕" : /lớp học|khóa học|học viên/iu.test(intro) ? "📚"
    : /tin nhắn|phản hồi|tư vấn/iu.test(intro) ? "💬" : intro.includes("?") ? "🤔" : "💡";
  mark(first, icon);
  const last = lines.length - 1;
  if (last > first && /^(?:nhắn|bình luận|chia sẻ|hãy|liên hệ|gọi|đặt|đăng ký|inbox|chỉ cần chia sẻ)|\?$/iu.test(lines[last])) {
    mark(last, icon === "💬" || !/chia sẻ|bình luận|nhắn|\?$/iu.test(lines[last]) ? "👉" : "💬");
  }
  return lines.join("\n");
}

export function formatCampaignPost(text: string, topic: string, required: string[] = [], context = "", options: PostOptions = {}) {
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
  const footer = ensureKnowledgeContactFooter(formatted, context).slice(formatted.length);
  const suffix = footer + (tags.size ? "\n\n" + [...tags.values()].join(" ") : "");
  const limit = options.platform === "TikTok" ? 2200 : 10000;
  return addPostEmoji(formatted, options, limit - formatted.length - suffix.length) + suffix;
}
