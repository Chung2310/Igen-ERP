import React from "react";

export type DriveEmptyKind = "folder" | "shared" | "trash" | "search";

interface DriveEmptyIllustrationProps {
  kind?: DriveEmptyKind;
  className?: string;
}

/**
 * Minh họa trạng thái trống dành riêng cho iGen Drive.
 * Dùng token ngữ nghĩa của hệ thống để hiển thị rõ ở cả chế độ sáng và tối.
 */
export const DriveEmptyIllustration: React.FC<DriveEmptyIllustrationProps> = ({
  kind = "folder",
  className = "h-32 w-44",
}) => {
  return (
    <svg
      viewBox="0 0 180 128"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={className}
    >
      {/* Nền bo mềm tạo chiều sâu */}
      <ellipse
        cx="90"
        cy="104"
        rx="58"
        ry="10"
        className="fill-primary/8"
      />
      <circle cx="90" cy="60" r="44" className="fill-primary/6" />

      {/* Điểm nhấn hình học nhẹ xung quanh */}
      <circle cx="34" cy="40" r="3" className="fill-primary/30" />
      <circle cx="148" cy="34" r="2.5" className="fill-primary/25" />
      <rect
        x="146"
        y="76"
        width="6"
        height="6"
        rx="2"
        transform="rotate(20 146 76)"
        className="fill-outline-variant/60"
      />
      <path
        d="M28 74L31 77L28 80L25 77L28 74Z"
        className="fill-outline-variant/70"
      />

      {kind === "shared" && (
        <>
          {/* Thẻ tài liệu phía sau */}
          <rect
            x="54"
            y="24"
            width="64"
            height="46"
            rx="10"
            className="fill-surface-container-lowest stroke-outline-variant"
            strokeWidth="1.5"
          />
          <rect x="65" y="36" width="28" height="4" rx="2" className="fill-primary/25" />
          <rect x="65" y="45" width="40" height="3.5" rx="1.75" className="fill-outline-variant/60" />

          {/* Thư mục chính phía trước */}
          <path
            d="M44 48C44 44.6863 46.6863 42 50 42H73.5C75.4 42 77.2 42.9 78.3 44.4L81.7 49H128C131.314 49 134 51.6863 134 55V88C134 91.3137 131.314 94 128 94H50C46.6863 94 44 91.3137 44 88V48Z"
            className="fill-surface-container-lowest stroke-primary/60"
            strokeWidth="1.75"
          />
          <path
            d="M44 58H134V88C134 91.3137 131.314 94 128 94H50C46.6863 94 44 91.3137 44 88V58Z"
            className="fill-primary/10"
          />

          {/* Hai huy hiệu người dùng chia sẻ kết nối với nhau */}
          <circle
            cx="75"
            cy="74"
            r="11"
            className="fill-surface-container-lowest stroke-primary"
            strokeWidth="1.75"
          />
          <circle cx="75" cy="71" r="3.2" className="fill-primary" />
          <path
            d="M69.5 79.5C70.6 77.2 72.6 76 75 76C77.4 76 79.4 77.2 80.5 79.5"
            className="stroke-primary"
            strokeWidth="1.6"
            strokeLinecap="round"
          />

          <circle
            cx="105"
            cy="74"
            r="11"
            className="fill-surface-container-lowest stroke-primary/70"
            strokeWidth="1.75"
          />
          <circle cx="105" cy="71" r="3.2" className="fill-primary/70" />
          <path
            d="M99.5 79.5C100.6 77.2 102.6 76 105 76C107.4 76 109.4 77.2 110.5 79.5"
            className="stroke-primary/70"
            strokeWidth="1.6"
            strokeLinecap="round"
          />

          {/* Đường nối chia sẻ */}
          <path
            d="M86 74H94"
            className="stroke-primary"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeDasharray="2.5 2.5"
          />

          {/* Huy hiệu mũi tên chia sẻ góc trên phải */}
          <circle
            cx="132"
            cy="44"
            r="12"
            className="fill-primary stroke-surface-container-lowest"
            strokeWidth="2.5"
          />
          <path
            d="M128 46.5C128.8 43.4 131.1 42 134.8 42H135.5M133.2 39.5L135.8 42L133.2 44.5"
            className="stroke-on-primary"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      )}

      {kind === "folder" && (
        <>
          {/* Tờ tài liệu nhô nhẹ từ trong thư mục */}
          <rect
            x="60"
            y="26"
            width="58"
            height="46"
            rx="9"
            className="fill-surface-container-lowest stroke-outline-variant"
            strokeWidth="1.5"
          />
          <rect x="70" y="38" width="24" height="4" rx="2" className="fill-primary/30" />
          <rect x="70" y="46" width="38" height="3.5" rx="1.75" className="fill-outline-variant/60" />

          {/* Thư mục chính */}
          <path
            d="M44 48C44 44.6863 46.6863 42 50 42H73.5C75.4 42 77.2 42.9 78.3 44.4L81.7 49H128C131.314 49 134 51.6863 134 55V88C134 91.3137 131.314 94 128 94H50C46.6863 94 44 91.3137 44 88V48Z"
            className="fill-surface-container-lowest stroke-primary/60"
            strokeWidth="1.75"
          />
          <path
            d="M44 58H134V88C134 91.3137 131.314 94 128 94H50C46.6863 94 44 91.3137 44 88V58Z"
            className="fill-primary/10"
          />
          <rect x="64" y="72" width="50" height="4" rx="2" className="fill-primary/25" />

          {/* Huy hiệu tải lên / thêm mới */}
          <circle
            cx="132"
            cy="88"
            r="12"
            className="fill-primary stroke-surface-container-lowest"
            strokeWidth="2.5"
          />
          <path
            d="M132 83.5V92.5M127.5 88H136.5"
            className="stroke-on-primary"
            strokeWidth="1.85"
            strokeLinecap="round"
          />
        </>
      )}

      {kind === "trash" && (
        <>
          {/* Nắp thùng rác */}
          <rect
            x="60"
            y="34"
            width="60"
            height="9"
            rx="4.5"
            className="fill-surface-container-lowest stroke-primary/60"
            strokeWidth="1.75"
          />
          <path
            d="M78 34V30C78 28.3431 79.3431 27 81 27H99C100.657 27 102 28.3431 102 30V34"
            className="stroke-primary/60"
            strokeWidth="1.75"
          />
          {/* Thân thùng rác */}
          <path
            d="M66 43H114L110 88C109.7 91.4 106.9 94 103.5 94H76.5C73.1 94 70.3 91.4 70 88L66 43Z"
            className="fill-surface-container-lowest stroke-primary/60"
            strokeWidth="1.75"
          />
          <path
            d="M67.5 55H112.5L110 88C109.7 91.4 106.9 94 103.5 94H76.5C73.1 94 70.3 91.4 70 88L67.5 55Z"
            className="fill-primary/10"
          />
          <path
            d="M82 57V81M90 57V81M98 57V81"
            className="stroke-primary/45"
            strokeWidth="1.75"
            strokeLinecap="round"
          />
          {/* Huy hiệu sạch sẽ */}
          <circle
            cx="120"
            cy="44"
            r="10"
            className="fill-primary stroke-surface-container-lowest"
            strokeWidth="2.5"
          />
          <path
            d="M116.5 44.2L118.8 46.5L123.5 41.8"
            className="stroke-on-primary"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      )}

      {kind === "search" && (
        <>
          {/* Thẻ danh sách phía sau */}
          <rect
            x="48"
            y="30"
            width="74"
            height="62"
            rx="11"
            className="fill-surface-container-lowest stroke-outline-variant"
            strokeWidth="1.5"
          />
          <rect x="60" y="44" width="32" height="4.5" rx="2.25" className="fill-primary/25" />
          <rect x="60" y="55" width="48" height="4" rx="2" className="fill-outline-variant/60" />
          <rect x="60" y="65" width="38" height="4" rx="2" className="fill-outline-variant/45" />
          <rect x="60" y="75" width="24" height="4" rx="2" className="fill-outline-variant/45" />

          {/* Kính lúp nổi bật */}
          <circle
            cx="114"
            cy="68"
            r="18"
            className="fill-surface-container-lowest stroke-primary"
            strokeWidth="2"
          />
          <circle cx="114" cy="68" r="12" className="fill-primary/10" />
          <path
            d="M127 81L137 91"
            className="stroke-primary"
            strokeWidth="3"
            strokeLinecap="round"
          />
        </>
      )}
    </svg>
  );
};
