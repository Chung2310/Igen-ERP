import { useId, type ComponentType } from "react";

export type DriveIconProps = {
  className?: string;
  size?: number | string;
  strokeWidth?: number | string;
};

export type DriveIconComponent = ComponentType<DriveIconProps>;

const CUTOUT = "var(--color-surface-container-lowest)";

/** Thư mục dạng khối đặc màu vàng (2 lớp nắp + thân) kiểu Windows File Explorer. */
export function DriveFilledFolderIcon({ className }: DriveIconProps) {
  const backGradId = useId();
  const frontGradId = useId();
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false" className={className}>
      <defs>
        <linearGradient id={backGradId} gradientUnits="userSpaceOnUse" x1="2.5" y1="3.5" x2="21.5" y2="12">
          <stop offset="0%" stopColor="#eab308" />
          <stop offset="100%" stopColor="#ca8a04" />
        </linearGradient>
        <linearGradient id={frontGradId} gradientUnits="userSpaceOnUse" x1="2.5" y1="7.5" x2="21.5" y2="20.5">
          <stop offset="0%" stopColor="#ffe066" />
          <stop offset="50%" stopColor="#facc15" />
          <stop offset="100%" stopColor="#eab308" />
        </linearGradient>
      </defs>
      <path
        d="M2.5 6.6A2.6 2.6 0 0 1 5.1 4h4.15c.86 0 1.66.4 2.18 1.08l.92 1.2c.24.31.6.5 1 .5h5.55a2.6 2.6 0 0 1 2.6 2.6v1.6H2.5V6.6Z"
        fill={`url(#${backGradId})`}
      />
      <path
        d="M2.5 9.6A2.1 2.1 0 0 1 4.6 7.5h14.8a2.1 2.1 0 0 1 2.1 2.1v8.2a2.7 2.7 0 0 1-2.7 2.7H5.2a2.7 2.7 0 0 1-2.7-2.7V9.6Z"
        fill={`url(#${frontGradId})`}
      />
      <path d="M5 10.2h14" stroke="#fef9c3" strokeWidth="1.2" strokeLinecap="round" opacity="0.8" />
    </svg>
  );
}

/** Tài liệu Word (DOC / DOCX) khối đặc màu xanh dương. */
export function DriveFilledDocIcon({ className }: DriveIconProps) {
  const gradId = useId();
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false" className={className}>
      <defs>
        <linearGradient id={gradId} gradientUnits="userSpaceOnUse" x1="4" y1="2.5" x2="20" y2="21.5">
          <stop offset="0%" stopColor="#4db2fa" />
          <stop offset="55%" stopColor="#2563eb" />
          <stop offset="100%" stopColor="#1d4ed8" />
        </linearGradient>
      </defs>
      <path
        d="M6.2 2.5h7.15c.64 0 1.25.26 1.7.71l4.24 4.24c.45.45.71 1.06.71 1.7v9.65a2.7 2.7 0 0 1-2.7 2.7H6.2a2.7 2.7 0 0 1-2.7-2.7V5.2a2.7 2.7 0 0 1 2.7-2.7Z"
        fill={`url(#${gradId})`}
      />
      <path
        d="M14 2.8v4.1a1.6 1.6 0 0 0 1.6 1.6h4.1"
        stroke={CUTOUT}
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M7.6 12.2h8.8M7.6 15.2h8.8M7.6 18.1h5.6"
        stroke={CUTOUT}
        strokeWidth="1.7"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** Tài liệu PDF khối đặc màu đỏ tươi. */
export function DriveFilledPdfIcon({ className }: DriveIconProps) {
  const gradId = useId();
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false" className={className}>
      <defs>
        <linearGradient id={gradId} gradientUnits="userSpaceOnUse" x1="4" y1="2.5" x2="20" y2="21.5">
          <stop offset="0%" stopColor="#ff4d4f" />
          <stop offset="55%" stopColor="#ef4444" />
          <stop offset="100%" stopColor="#dc2626" />
        </linearGradient>
      </defs>
      <path
        d="M6.2 2.5h7.15c.64 0 1.25.26 1.7.71l4.24 4.24c.45.45.71 1.06.71 1.7v9.65a2.7 2.7 0 0 1-2.7 2.7H6.2a2.7 2.7 0 0 1-2.7-2.7V5.2a2.7 2.7 0 0 1 2.7-2.7Z"
        fill={`url(#${gradId})`}
      />
      <path
        d="M14 2.8v4.1a1.6 1.6 0 0 0 1.6 1.6h4.1"
        stroke={CUTOUT}
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect x="7.2" y="11.4" width="9.6" height="3.2" rx="1.1" fill={CUTOUT} />
      <path d="M7.6 17.6h6.4" stroke={CUTOUT} strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

/** Bảng tính (Excel / CSV) khối đặc màu xanh lá có lưới ô âm bản. */
export function DriveFilledSheetIcon({ className }: DriveIconProps) {
  const gradId = useId();
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false" className={className}>
      <defs>
        <linearGradient id={gradId} gradientUnits="userSpaceOnUse" x1="4" y1="2.5" x2="20" y2="21.5">
          <stop offset="0%" stopColor="#34d399" />
          <stop offset="55%" stopColor="#22c55e" />
          <stop offset="100%" stopColor="#16a34a" />
        </linearGradient>
      </defs>
      <path
        d="M6.2 2.5h7.15c.64 0 1.25.26 1.7.71l4.24 4.24c.45.45.71 1.06.71 1.7v9.65a2.7 2.7 0 0 1-2.7 2.7H6.2a2.7 2.7 0 0 1-2.7-2.7V5.2a2.7 2.7 0 0 1 2.7-2.7Z"
        fill={`url(#${gradId})`}
      />
      <path
        d="M14 2.8v4.1a1.6 1.6 0 0 0 1.6 1.6h4.1"
        stroke={CUTOUT}
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect x="7.3" y="11.2" width="4" height="2.6" rx="0.7" fill={CUTOUT} />
      <rect x="12.7" y="11.2" width="4" height="2.6" rx="0.7" fill={CUTOUT} />
      <rect x="7.3" y="15.2" width="4" height="2.6" rx="0.7" fill={CUTOUT} />
      <rect x="12.7" y="15.2" width="4" height="2.6" rx="0.7" fill={CUTOUT} />
    </svg>
  );
}

/** Bài thuyết trình (Slide / PowerPoint) dạng khối đặc. */
export function DriveFilledSlideIcon({ className }: DriveIconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false" className={className}>
      <rect x="2.5" y="4" width="19" height="13.5" rx="2.8" fill="currentColor" />
      <path d="M12 17.5v3M8.5 20.5h7" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" />
      <rect x="6.5" y="11.2" width="2.4" height="3.4" rx="0.8" fill={CUTOUT} />
      <rect x="10.8" y="9.1" width="2.4" height="5.5" rx="0.8" fill={CUTOUT} />
      <rect x="15.1" y="7.4" width="2.4" height="7.2" rx="0.8" fill={CUTOUT} />
    </svg>
  );
}

/** Hình ảnh dạng khối đặc có núi và mặt trời âm bản. */
export function DriveFilledImageIcon({ className }: DriveIconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false" className={className}>
      <rect x="3" y="3.5" width="18" height="17" rx="3.2" fill="currentColor" />
      <circle cx="8.6" cy="9" r="1.7" fill={CUTOUT} />
      <path
        d="M5.8 17.4l4.1-4.5a1.1 1.1 0 0 1 1.62 0l1.95 2.1 1.48-1.6a1.1 1.1 0 0 1 1.62 0l1.63 1.78a.8.8 0 0 1-.59 1.34H6.39a.8.8 0 0 1-.59-1.12Z"
        fill={CUTOUT}
      />
    </svg>
  );
}

/** Video khối đặc màu vàng có nút play ở giữa. */
export function DriveFilledVideoIcon({ className }: DriveIconProps) {
  const gradId = useId();
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false" className={className}>
      <defs>
        <linearGradient id={gradId} gradientUnits="userSpaceOnUse" x1="2.5" y1="4" x2="21.5" y2="20">
          <stop offset="0%" stopColor="#facc15" />
          <stop offset="55%" stopColor="#f59e0b" />
          <stop offset="100%" stopColor="#eab308" />
        </linearGradient>
      </defs>
      <rect x="2.5" y="4" width="19" height="16" rx="3.4" fill={`url(#${gradId})`} />
      <path
        d="M9.9 8.7a.95.95 0 0 1 1.44-.81l5.25 3.3a.95.95 0 0 1 0 1.62l-5.25 3.3a.95.95 0 0 1-1.44-.81V8.7Z"
        fill={CUTOUT}
      />
    </svg>
  );
}

/** Âm thanh dạng khối đặc có sóng âm âm bản. */
export function DriveFilledAudioIcon({ className }: DriveIconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false" className={className}>
      <rect x="3" y="3.5" width="18" height="17" rx="3.2" fill="currentColor" />
      <path
        d="M7.5 10.6v2.8M10.5 8.2v7.6M13.5 9.5v5M16.5 11v2"
        stroke={CUTOUT}
        strokeWidth="1.9"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** Tệp nén (ZIP / RAR) dạng khối đặc có khóa kéo âm bản. */
export function DriveFilledArchiveIcon({ className }: DriveIconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false" className={className}>
      <path
        d="M6.2 2.5h7.15c.64 0 1.25.26 1.7.71l4.24 4.24c.45.45.71 1.06.71 1.7v9.65a2.7 2.7 0 0 1-2.7 2.7H6.2a2.7 2.7 0 0 1-2.7-2.7V5.2a2.7 2.7 0 0 1 2.7-2.7Z"
        fill="currentColor"
      />
      <path
        d="M10.2 6.2h2.2M11.6 8.9h2.2M10.2 11.6h2.2"
        stroke={CUTOUT}
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <rect x="9.6" y="14.2" width="4.8" height="3.8" rx="1.1" fill={CUTOUT} />
    </svg>
  );
}

/** Liên kết / trang web khối đặc màu tím có mắt xích âm bản. */
export function DriveFilledLinkIcon({ className }: DriveIconProps) {
  const gradId = useId();
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false" className={className}>
      <defs>
        <linearGradient id={gradId} gradientUnits="userSpaceOnUse" x1="3" y1="3.5" x2="21" y2="20.5">
          <stop offset="0%" stopColor="#a855f7" />
          <stop offset="55%" stopColor="#8b5cf6" />
          <stop offset="100%" stopColor="#7c3aed" />
        </linearGradient>
      </defs>
      <rect x="3" y="3.5" width="18" height="17" rx="3.2" fill={`url(#${gradId})`} />
      <path
        d="M10.5 13.5l3-3M9.8 15.8l-1.3 1.3a2.4 2.4 0 0 1-3.4-3.4l1.3-1.3M14.2 8.2l1.3-1.3a2.4 2.4 0 0 1 3.4 3.4l-1.3 1.3"
        stroke={CUTOUT}
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Tệp văn bản (TXT / MD / tệp chung) dạng tờ giấy trắng có các đường gạch ngang đều. */
export function DriveFilledFileIcon({ className }: DriveIconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false" className={className}>
      <path
        d="M6.2 2.8h7.15c.55 0 1.08.22 1.47.61l4.07 4.07c.39.39.61.92.61 1.47v9.85a2.4 2.4 0 0 1-2.4 2.4H6.2a2.4 2.4 0 0 1-2.4-2.4V5.2a2.4 2.4 0 0 1 2.4-2.4Z"
        fill={CUTOUT}
        stroke="#cbd5e1"
        strokeWidth="1.4"
      />
      <path
        d="M14.1 2.9v3.9a1.4 1.4 0 0 0 1.4 1.4h3.9"
        stroke="#cbd5e1"
        strokeWidth="1.35"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M7.6 10.6h8.8M7.6 13.3h8.8M7.6 16h8.8M7.6 18.7h8.8"
        stroke="#94a3b8"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}
