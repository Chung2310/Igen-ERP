import React from "react";

interface IconProps {
  className?: string;
}

const baseProps = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.7,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true as const,
};

/** Kính lúp tìm kiếm thanh mảnh */
export const ChatSearchIcon: React.FC<IconProps> = ({ className = "size-4.5" }) => (
  <svg {...baseProps} className={className}>
    <circle cx="11" cy="11" r="6.75" />
    <path d="m16.2 16.2 4.3 4.3" />
  </svg>
);

/** Tạo cuộc trò chuyện / nhóm mới */
export const ChatNewRoomIcon: React.FC<IconProps> = ({ className = "size-4.5" }) => (
  <svg {...baseProps} className={className}>
    <circle cx="9.5" cy="8.5" r="3.25" />
    <path d="M3.5 19c.6-3.2 3.1-5 6-5s5.4 1.8 6 5" />
    <path d="M18.5 7.5v5" />
    <path d="M16 10h5" />
  </svg>
);

/** Bật âm báo tin nhắn */
export const ChatSoundOnIcon: React.FC<IconProps> = ({ className = "size-4.5" }) => (
  <svg {...baseProps} className={className}>
    <path d="M5.5 9.5H3.5a1 1 0 0 0-1 1v3a1 1 0 0 0 1 1h2l4.5 3.75V5.75L5.5 9.5Z" />
    <path d="M14.5 9a4.2 4.2 0 0 1 0 6" />
    <path d="M17.5 6.5a7.5 7.5 0 0 1 0 11" />
  </svg>
);

/** Tắt âm báo tin nhắn */
export const ChatSoundOffIcon: React.FC<IconProps> = ({ className = "size-4.5" }) => (
  <svg {...baseProps} className={className}>
    <path d="M5.5 9.5H3.5a1 1 0 0 0-1 1v3a1 1 0 0 0 1 1h2l4.5 3.75V5.75L5.5 9.5Z" />
    <path d="m15 9.5 5 5" />
    <path d="m20 9.5-5 5" />
  </svg>
);

/** Ghim cuộc trò chuyện / tin nhắn */
export const ChatPinIcon: React.FC<IconProps & { filled?: boolean }> = ({
  className = "size-4.5",
  filled = false,
}) => (
  <svg
    {...baseProps}
    fill={filled ? "currentColor" : "none"}
    className={className}
  >
    <path d="m14.5 4.5 5 5-1.4 1.4-1.3-.4-3.3 3.3.5 2.7-1.4 1.4-3.3-3.3L4.5 19.5l4.9-4.8-3.3-3.3 1.4-1.4 2.7.5 3.3-3.3-.4-1.3 1.4-1.4Z" />
  </svg>
);

/** Bật/tắt bảng thông tin phòng chat (kiểu thanh chia phải) */
export const ChatSidePanelIcon: React.FC<IconProps> = ({ className = "size-4.5" }) => (
  <svg {...baseProps} className={className}>
    <rect x="3.25" y="4.25" width="17.5" height="15.5" rx="2.5" />
    <path d="M14.75 4.5v15" />
  </svg>
);

/** Đính kèm tệp / hình ảnh */
export const ChatAttachIcon: React.FC<IconProps> = ({ className = "size-4.5" }) => (
  <svg {...baseProps} className={className}>
    <path d="m18.5 10.7-7.4 7.4a4.2 4.2 0 0 1-6-6l8.5-8.5a2.8 2.8 0 0 1 4 4L9.2 16a1.4 1.4 0 0 1-2-2l7.4-7.4" />
  </svg>
);

/** Ghi hình gửi tin nhắn video */
export const ChatVideoIcon: React.FC<IconProps> = ({ className = "size-4.5" }) => (
  <svg {...baseProps} className={className}>
    <rect x="3" y="6.25" width="12.5" height="11.5" rx="2.5" />
    <path d="m15.5 10 5.25-2.75v9.5L15.5 14" />
  </svg>
);

/** Ghi âm tin nhắn thoại */
export const ChatMicIcon: React.FC<IconProps> = ({ className = "size-4.5" }) => (
  <svg {...baseProps} className={className}>
    <rect x="9" y="3.5" width="6" height="10.5" rx="3" />
    <path d="M5.75 11.25a6.25 6.25 0 0 0 12.5 0" />
    <path d="M12 17.5v3" />
    <path d="M8.75 20.5h6.5" />
  </svg>
);

/** Mở bảng chọn biểu cảm */
export const ChatEmojiIcon: React.FC<IconProps> = ({ className = "size-4.5" }) => (
  <svg {...baseProps} className={className}>
    <circle cx="12" cy="12" r="8.5" />
    <circle cx="9.25" cy="10" r="0.9" fill="currentColor" stroke="none" />
    <circle cx="14.75" cy="10" r="0.9" fill="currentColor" stroke="none" />
    <path d="M8.75 14.25a4 4 0 0 0 6.5 0" />
  </svg>
);

/** Nút gửi tin nhắn */
export const ChatSendIcon: React.FC<IconProps> = ({ className = "size-4.5" }) => (
  <svg {...baseProps} className={className}>
    <path d="M20.5 4.25 10.25 14.5" />
    <path d="m20.5 4.25-6.25 16-3.75-6.25-6.25-3.75 16.25-6Z" />
  </svg>
);

/** Biểu tượng phát video (thay ký tự ▶ mặc định) */
export const ChatPlayIcon: React.FC<IconProps> = ({ className = "size-4" }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
    <path d="M8.25 6.2c0-1.02 1.12-1.64 1.98-1.1l8.6 5.4a1.3 1.3 0 0 1 0 2.2l-8.6 5.4a1.3 1.3 0 0 1-1.98-1.1V6.2Z" />
  </svg>
);

/** Dấu đã gửi (1 tích) */
export const ChatCheckIcon: React.FC<IconProps> = ({ className = "size-3" }) => (
  <svg {...baseProps} strokeWidth={2} className={className}>
    <path d="m5 12.5 4.25 4.25L19 7" />
  </svg>
);

/** Dấu đã nhận / đã xem (2 tích) */
export const ChatDoubleCheckIcon: React.FC<IconProps> = ({ className = "size-3.5" }) => (
  <svg {...baseProps} strokeWidth={1.9} className={className}>
    <path d="m2.75 12.75 3.75 3.75L15 8" />
    <path d="m9.25 14.5 2 2L20.5 7.25" />
  </svg>
);

/** Trả lời / trích dẫn tin nhắn (dấu ngoặc kép kiểu Zalo) */
export const ChatQuoteIcon: React.FC<IconProps> = ({ className = "size-3.5" }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
    <path d="M9.6 7.2c-2.6 0-4.6 2-4.6 4.6 0 2.3 1.7 4.2 3.9 4.5-.2 1.2-.9 2.2-2.1 2.9a.7.7 0 0 0 .35 1.3c3.5-.4 5.9-3.1 5.9-7.2 0-3.7-1.4-6.1-3.45-6.1Zm8.9 0c-2.6 0-4.6 2-4.6 4.6 0 2.3 1.7 4.2 3.9 4.5-.2 1.2-.9 2.2-2.1 2.9a.7.7 0 0 0 .35 1.3c3.5-.4 5.9-3.1 5.9-7.2 0-3.7-1.4-6.1-3.45-6.1Z" />
  </svg>
);

/** Chuyển tiếp / chia sẻ tin nhắn */
export const ChatForwardIcon: React.FC<IconProps> = ({ className = "size-3.5" }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
    <path d="M13.6 5.2a.75.75 0 0 1 1.28-.53l6.25 6.25a.75.75 0 0 1 0 1.06l-6.25 6.25a.75.75 0 0 1-1.28-.53V14.5c-4.35 0-7.55 1.4-9.85 4.35a.55.55 0 0 1-.98-.38C3.2 12.1 7.25 8.8 13.6 8.35V5.2Z" />
  </svg>
);

/** Dấu 3 chấm mở thêm tùy chọn */
export const ChatMoreIcon: React.FC<IconProps> = ({ className = "size-3.5" }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
    <circle cx="5.5" cy="12" r="1.75" />
    <circle cx="12" cy="12" r="1.75" />
    <circle cx="18.5" cy="12" r="1.75" />
  </svg>
);

/** Nút thích nét mảnh ở góc bong bóng tin nhắn / ảnh */
export const ChatLikeOutlineIcon: React.FC<IconProps> = ({ className = "size-3.5" }) => (
  <svg {...baseProps} strokeWidth={1.8} className={className}>
    <path d="M7 10.5V19H4.75a1.25 1.25 0 0 1-1.25-1.25v-6A1.25 1.25 0 0 1 4.75 10.5H7Z" />
    <path d="M7 10.5 10.6 4.6a1.55 1.55 0 0 1 2.75 1.35L12.6 9.5h5.2a1.9 1.9 0 0 1 1.87 2.24l-.95 5.3A2.35 2.35 0 0 1 16.4 19H7" />
  </svg>
);

/**
 * Bộ icon cảm xúc SVG tự vẽ đồng bộ phong cách Zalo (thay thế emoji hệ điều hành mặc định
 * trong thanh thả cảm xúc nhanh và chip cảm xúc trên tin nhắn).
 */
export const ChatReactionIcon: React.FC<{ emoji: string; className?: string }> = ({
  emoji,
  className = "size-5",
}) => {
  switch (emoji) {
    case "👍":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true" className={className}>
          <circle cx="12" cy="12" r="11" fill="#2196F3" />
          <path
            d="M8.4 11.2v6.1H6.6a.9.9 0 0 1-.9-.9v-4.3a.9.9 0 0 1 .9-.9h1.8Zm1.3 6.1h5.45a1.55 1.55 0 0 0 1.52-1.26l.66-3.45a1.3 1.3 0 0 0-1.28-1.54h-3.2l.48-2.38a1.15 1.15 0 0 0-2.1-.84L9.7 11.1v6.2Z"
            fill="#FFFFFF"
          />
        </svg>
      );
    case "❤️":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true" className={className}>
          <circle cx="12" cy="12" r="11" fill="#F44336" />
          <path
            d="M12 17.6s-5.35-3.25-5.35-6.95a3.1 3.1 0 0 1 5.35-2.1 3.1 3.1 0 0 1 5.35 2.1c0 3.7-5.35 6.95-5.35 6.95Z"
            fill="#FFFFFF"
          />
        </svg>
      );
    case "😂":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true" className={className}>
          <circle cx="12" cy="12" r="11" fill="#FFCA28" />
          <path d="M7.2 9.4 9.5 10.6 7.2 11.6" fill="none" stroke="#5D4037" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M16.8 9.4 14.5 10.6 16.8 11.6" fill="none" stroke="#5D4037" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M7.5 13.4h9a4.5 4.5 0 0 1-9 0Z" fill="#5D4037" />
          <path d="M9.4 16.2a3.2 3.2 0 0 1 5.2 0 4.4 4.4 0 0 1-5.2 0Z" fill="#EF5350" />
          <path d="M5.4 12.2c-.9 1.1-1.3 2-.9 2.7.5.7 1.6.5 2-.5.2-.6-.2-1.4-1.1-2.2Zm13.2 0c.9 1.1 1.3 2 .9 2.7-.5.7-1.6.5-2-.5-.2-.6.2-1.4 1.1-2.2Z" fill="#29B6F6" />
        </svg>
      );
    case "😮":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true" className={className}>
          <circle cx="12" cy="12" r="11" fill="#FFCA28" />
          <circle cx="8.8" cy="10" r="1.4" fill="#5D4037" />
          <circle cx="15.2" cy="10" r="1.4" fill="#5D4037" />
          <ellipse cx="12" cy="15.4" rx="2.3" ry="2.8" fill="#5D4037" />
        </svg>
      );
    case "😢":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true" className={className}>
          <circle cx="12" cy="12" r="11" fill="#FFCA28" />
          <circle cx="8.8" cy="10.4" r="1.35" fill="#5D4037" />
          <circle cx="15.2" cy="10.4" r="1.35" fill="#5D4037" />
          <path d="M8.6 16.2a3.8 3.8 0 0 1 6.8 0" fill="none" stroke="#5D4037" strokeWidth="1.65" strokeLinecap="round" />
          <path d="M16.6 12.6c.9 1.2 1.35 2.1.85 2.9-.45.75-1.55.6-1.95-.35-.25-.6.15-1.5 1.1-2.55Z" fill="#29B6F6" />
        </svg>
      );
    case "🙏":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true" className={className}>
          <circle cx="12" cy="12" r="11" fill="#FF9800" />
          <path
            d="M11.6 6.8c-.6 0-1.1.45-1.25 1.05l-1.55 6.1-1.9 1.55a.8.8 0 0 0 .5 1.42h3.4c.44 0 .8-.36.8-.8V6.8Zm.8 0v9.32c0 .44.36.8.8.8h3.4a.8.8 0 0 0 .5-1.42l-1.9-1.55-1.55-6.1A1.28 1.28 0 0 0 12.4 6.8Z"
            fill="#FFFFFF"
          />
        </svg>
      );
    default:
      return <span className="leading-none">{emoji}</span>;
  }
};

/** Bộ icon thanh mảnh cho 9 danh mục trong bảng chọn biểu cảm (không dùng emoji thô làm tab) */
export const ChatEmojiCategoryIcon: React.FC<{ index: number; className?: string }> = ({
  index,
  className = "size-4.5",
}) => {
  switch (index) {
    case 0: // Mặt cười & Cảm xúc
      return <ChatEmojiIcon className={className} />;
    case 1: // Con người & Cơ thể
      return (
        <svg {...baseProps} className={className}>
          <circle cx="12" cy="8" r="3.25" />
          <path d="M5.5 19.5c.8-3.4 3.4-5.25 6.5-5.25s5.7 1.85 6.5 5.25" />
        </svg>
      );
    case 2: // Động vật & Tự nhiên
      return (
        <svg {...baseProps} className={className}>
          <path d="M12 20c5-2.5 7.5-6.5 7.5-11.5-4.5 0-8 2-10 5.5" />
          <path d="M12 20c-4.2-1.8-6.5-4.8-6.5-9 3.5 0 6.2 1.8 7.5 4.5" />
          <path d="M12 20v-7" />
        </svg>
      );
    case 3: // Đồ ăn & Thức uống
      return (
        <svg {...baseProps} className={className}>
          <path d="M5 10.5a7 5.5 0 0 1 14 0H5Z" />
          <path d="M4.25 13.75h15.5" />
          <path d="M5.5 16.75h13a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2Z" />
        </svg>
      );
    case 4: // Hoạt động & Sự kiện
      return (
        <svg {...baseProps} className={className}>
          <circle cx="12" cy="12" r="8.25" />
          <path d="M12 3.75v16.5" />
          <path d="M3.75 12h16.5" />
          <path d="M6.2 6.2c2.2 2.2 2.2 9.4 0 11.6" />
          <path d="M17.8 6.2c-2.2 2.2-2.2 9.4 0 11.6" />
        </svg>
      );
    case 5: // Du lịch & Địa điểm
      return (
        <svg {...baseProps} className={className}>
          <path d="m3.5 14.5 16.5-9-4.5 15-3.25-5.5L3.5 14.5Z" />
          <path d="M12.25 15 20 5.5" />
        </svg>
      );
    case 6: // Đồ vật
      return (
        <svg {...baseProps} className={className}>
          <path d="M9.25 18h5.5" />
          <path d="M10 21h4" />
          <path d="M12 3.5a5.75 5.75 0 0 0-3.5 10.3c.65.5 1 1.25 1 2.05V16h5v-.15c0-.8.35-1.55 1-2.05A5.75 5.75 0 0 0 12 3.5Z" />
        </svg>
      );
    case 7: // Biểu tượng
      return (
        <svg {...baseProps} className={className}>
          <path d="M12 19.75s-7.25-4.4-7.25-9.75a4.25 4.25 0 0 1 7.25-2.95A4.25 4.25 0 0 1 19.25 10c0 5.35-7.25 9.75-7.25 9.75Z" />
        </svg>
      );
    default: // Cờ
      return (
        <svg {...baseProps} className={className}>
          <path d="M6 4v16" />
          <path d="M6 5h11.5l-2.25 4.25L17.5 13.5H6" />
        </svg>
      );
  }
};
