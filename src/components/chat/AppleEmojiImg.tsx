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
