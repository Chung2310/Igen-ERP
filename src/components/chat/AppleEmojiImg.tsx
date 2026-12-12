import React, { useState } from "react";

const APPLE_EMOJI_CDN =
  "https://cdn.jsdelivr.net/npm/emoji-datasource-apple@15.1.2/img/apple/64";

/**
 * Chuyển chuỗi emoji Unicode sang mã hex chuẩn của bộ ảnh emoji Apple.
 * Giữ lại `fe0f` cho các emoji có ZWJ (`200d`), và có fallback bỏ `fe0f` nếu cần.
 */
export function emojiToUnifiedHex(emoji: string, stripFe0f = false): string {
  const codePoints: string[] = [];
  for (const ch of Array.from(emoji)) {
    const cp = ch.codePointAt(0);
    if (cp === undefined) continue;
    if (stripFe0f && cp === 0xfe0f) continue;
    codePoints.push(cp.toString(16).toLowerCase());
  }
  return codePoints.join("-");
}

interface AppleEmojiImgProps {
  emoji: string;
  className?: string;
}

/**
 * Hiển thị emoji bằng bộ ảnh Apple sắc nét (đồng bộ trên Windows/macOS,
 * không dùng font emoji mặc định của hệ điều hành). Tự động rơi về ký tự gốc nếu mất mạng.
 */
export const AppleEmojiImg: React.FC<AppleEmojiImgProps> = ({
  emoji,
  className = "size-6",
}) => {
  const [fallbackStep, setFallbackStep] = useState<0 | 1 | 2>(0);

  if (fallbackStep === 2) {
    return (
      <span
        aria-hidden="true"
        className={`inline-flex items-center justify-center leading-none select-none ${className}`}
      >
        {emoji}
      </span>
    );
  }

  const primaryHex = emojiToUnifiedHex(emoji, false);
  const strippedHex = emojiToUnifiedHex(emoji, true);
  const hex = fallbackStep === 0 ? primaryHex : strippedHex;

  return (
    <img
      src={`${APPLE_EMOJI_CDN}/${hex}.png`}
      alt={emoji}
      loading="lazy"
      decoding="async"
      draggable={false}
      onError={() => {
        if (fallbackStep === 0 && strippedHex !== primaryHex) {
          setFallbackStep(1);
        } else {
          setFallbackStep(2);
        }
      }}
      className={`inline-block shrink-0 object-contain select-none ${className}`}
    />
  );
};

const EMOJI_SEQUENCE_REGEX =
  /(?:[#*0-9]\uFE0F?\u20E3|(?:\p{Regional_Indicator}{2})|(?:\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?)*))/gu;

/** Kiểm tra xem chuỗi có chỉ gồm 1–6 emoji (và khoảng trắng) hay không để phóng to nhẹ như Zalo/Messenger. */
export function isEmojiOnlyText(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  const matches = trimmed.match(EMOJI_SEQUENCE_REGEX);
  if (!matches || matches.length === 0 || matches.length > 6) return false;
  return trimmed.replace(EMOJI_SEQUENCE_REGEX, "").trim().length === 0;
}

/**
 * Thay thế các ký tự emoji Unicode trong chuỗi văn bản bằng `<AppleEmojiImg />`
 * để tin nhắn hiển thị đồng bộ với bảng emoji trên mọi hệ điều hành.
 */
export function renderTextWithAppleEmojis(
  text: string,
  emojiClassName = "size-[1.25em] mx-[1px] align-[-0.22em]",
): React.ReactNode {
  if (!text) return text;
  EMOJI_SEQUENCE_REGEX.lastIndex = 0;
  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = EMOJI_SEQUENCE_REGEX.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    nodes.push(
      <AppleEmojiImg
        key={`ae-${keyIdx++}-${match.index}`}
        emoji={match[0]}
        className={emojiClassName}
      />,
    );
    lastIndex = match.index + match[0].length;
    if (match.index === EMOJI_SEQUENCE_REGEX.lastIndex) {
      EMOJI_SEQUENCE_REGEX.lastIndex++;
    }
  }

  if (nodes.length === 0) return text;
  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}
