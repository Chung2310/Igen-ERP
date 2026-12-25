import React, { useState } from "react";
import { ChevronDown, ChevronUp, Folder, Sparkles, X } from "lucide-react";
import { cn } from "../../modules/student-management/lib/utils";

export interface UploadQueueItem {
  id?: string;
  name: string;
  detail?: string;
  status: "pending" | "uploading" | "done" | "error" | "canceled";
  error?: string;
  onLocate?: () => void;
}

/** Biểu tượng loại tệp theo bộ minh hoạ gốc của Google Drive. */
function DriveFileTypeIcon({ fileName, dimmed }: { fileName: string; dimmed: boolean }) {
  const lower = fileName.toLowerCase();
  const iconClass = cn(
    "size-5 shrink-0 transition-opacity duration-150 motion-reduce:transition-none",
    dimmed && "opacity-35"
  );

  // PDF: ô vuông bo góc đỏ #EA4335 với chữ PDF trắng đậm
  if (/\.pdf$/.test(lower)) {
    return (
      <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className={iconClass}>
        <rect x="2" y="2" width="16" height="16" rx="2.5" fill="#EA4335" />
        <text
          x="10"
          y="12.2"
          textAnchor="middle"
          fill="#FFFFFF"
          fontSize="6"
          fontWeight="800"
          fontFamily="Inter, Arial, sans-serif"
        >
          PDF
        </text>
      </svg>
    );
  }

  // Hình ảnh: ô vuông bo góc đỏ #EA4335 với dãy núi trắng
  if (/\.(png|jpe?g|gif|webp|svg|bmp|heic|avif|ico)$/.test(lower)) {
    return (
      <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className={iconClass}>
        <rect x="2" y="2" width="16" height="16" rx="2.5" fill="#EA4335" />
        <path
          d="M4.6 14.5 7.9 10.3l2.3 2.7 2.2-2.8 3 4.3H4.6Z"
          fill="#FFFFFF"
        />
      </svg>
    );
  }

  // Video: bảng clapperboard đỏ #EA4335 với sọc chéo trắng ở mép trên
  if (/\.(mp4|mov|webm|avi|mkv|m4v|wmv)$/.test(lower)) {
    return (
      <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className={iconClass}>
        <rect x="2" y="2.5" width="16" height="15" rx="2.5" fill="#EA4335" />
        <path
          d="M5.2 2.5 7 6h2.2L7.4 2.5H5.2Zm4.4 0L11.4 6h2.2l-1.8-3.5H9.6Zm4.4 0L15.8 6H18V4.8A2.3 2.3 0 0 0 15.7 2.5H14Z"
          fill="#FFFFFF"
          fillOpacity="0.92"
        />
      </svg>
    );
  }

  // Bảng tính: ô vuông xanh lá Google Sheets #1E8E3E với lưới trắng
  if (/\.(xlsx?|csv|ods|numbers)$/.test(lower)) {
    return (
      <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className={iconClass}>
        <rect x="2" y="2" width="16" height="16" rx="2.5" fill="#1E8E3E" />
        <path
          d="M5.5 6.5h9v7h-9v-7Zm0 2.6h9m-5.2-2.6v7"
          stroke="#FFFFFF"
          strokeWidth="1.4"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  // Trình chiếu: ô vuông vàng Google Slides #F4B400 với khung slide trắng
  if (/\.(pptx?|key|odp)$/.test(lower)) {
    return (
      <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className={iconClass}>
        <rect x="2" y="2" width="16" height="16" rx="2.5" fill="#F4B400" />
        <rect
          x="5.3"
          y="6.3"
          width="9.4"
          height="7.4"
          rx="1"
          stroke="#FFFFFF"
          strokeWidth="1.5"
        />
      </svg>
    );
  }

  // Tài liệu văn bản: ô vuông xanh dương Google Docs #4285F4 với 3 dòng chữ trắng
  if (/\.(docx?|rtf)$/.test(lower)) {
    return (
      <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className={iconClass}>
        <rect x="2" y="2" width="16" height="16" rx="2.5" fill="#4285F4" />
        <path
          d="M5.5 7h9M5.5 10h9M5.5 13h5.8"
          stroke="#FFFFFF"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  // Âm thanh: ô vuông đỏ #EA4335 với tai nghe trắng
  if (/\.(mp3|wav|m4a|ogg|flac|aac)$/.test(lower)) {
    return (
      <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className={iconClass}>
        <rect x="2" y="2" width="16" height="16" rx="2.5" fill="#EA4335" />
        <path
          d="M6.2 11.4v-1.2a3.8 3.8 0 0 1 7.6 0v1.2"
          stroke="#FFFFFF"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
        <rect x="5.2" y="10.8" width="2.2" height="3.6" rx="1" fill="#FFFFFF" />
        <rect x="12.6" y="10.8" width="2.2" height="3.6" rx="1" fill="#FFFFFF" />
      </svg>
    );
  }

  // Tệp nén: ô vuông xám #5F6368 với khoá kéo trắng
  if (/\.(zip|rar|7z|tar|gz|bz2)$/.test(lower)) {
    return (
      <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className={iconClass}>
        <rect x="2" y="2" width="16" height="16" rx="2.5" fill="#5F6368" />
        <path
          d="M9.2 4.5h1.6v1.6H9.2V4.5Zm1.6 1.6h1.6v1.6h-1.6V6.1Zm-1.6 1.6h1.6v1.6H9.2V7.7Zm1.6 1.6h1.6v1.6h-1.6V9.3Zm-2.1 2.2h2.6v3.5a1.3 1.3 0 0 1-2.6 0v-3.5Z"
          fill="#FFFFFF"
        />
      </svg>
    );
  }

  // Tệp chung / font / khác: trang tài liệu xanh dương #4285F4 gập góc trên phải
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className={iconClass}>
      <path
        d="M5 2h6.8L16 6.2V16.5A1.5 1.5 0 0 1 14.5 18H5A1.5 1.5 0 0 1 3.5 16.5v-13A1.5 1.5 0 0 1 5 2Z"
        fill="#4285F4"
      />
      <path d="M11.8 2v2.9c0 .72.58 1.3 1.3 1.3H16L11.8 2Z" fill="#A8C7FA" />
    </svg>
  );
}

/** Dấu tích xanh đặc kiểu Google Drive khi tải lên thành công. */
function DriveSuccessBadge() {
  return (
    <span
      className="inline-flex size-5.5 shrink-0 items-center justify-center"
      aria-label="Đã tải lên thành công"
    >
      <svg viewBox="0 0 24 24" className="size-5.5" fill="none" aria-hidden="true">
        <circle cx="12" cy="12" r="10" fill="var(--drive-upload-success-bg)" />
        <path
          d="m8.2 12.3 2.5 2.5 5.3-5.4"
          stroke="var(--drive-upload-success-fg)"
          strokeWidth="2.3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}

/** Dấu chấm than đỏ đặc kiểu Google Drive khi tải lên thất bại. */
function DriveErrorBadge() {
  return (
    <svg viewBox="0 0 24 24" className="size-5.5 shrink-0" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="10" fill="var(--drive-upload-error-bg)" />
      <rect x="10.9" y="6.8" width="2.2" height="6.8" rx="1.1" fill="var(--drive-upload-error-fg)" />
      <circle cx="12" cy="16.4" r="1.25" fill="var(--drive-upload-error-fg)" />
    </svg>
  );
}

/** Vòng tròn tiến trình kiểu Google Drive khi tệp đang tải lên. */
function DriveCircularSpinner() {
  return (
    <span className="inline-flex size-5.5 shrink-0 items-center justify-center" aria-label="Đang tải lên">
      <svg
        viewBox="0 0 24 24"
        className="size-5.5 animate-spin motion-reduce:animate-none"
        fill="none"
        aria-hidden="true"
      >
        <circle
          cx="12"
          cy="12"
          r="9"
          stroke="var(--drive-upload-ring-track)"
          strokeWidth="2.6"
        />
        <path
          d="M12 3a9 9 0 0 1 9 9"
          stroke="var(--drive-upload-ring-active)"
          strokeWidth="2.6"
          strokeLinecap="round"
        />
      </svg>
    </span>
  );
}

/** Vòng tròn chờ kiểu Google Drive khi tệp chưa bắt đầu tải lên. */
function DrivePendingRing() {
  return (
    <span
      className="inline-flex size-5.5 shrink-0 items-center justify-center"
      aria-label="Đang chờ tải lên"
      title="Đang chờ"
    >
      <svg viewBox="0 0 24 24" className="size-5.5" fill="none" aria-hidden="true">
        <circle
          cx="12"
          cy="12"
          r="9"
          stroke="var(--drive-upload-ring-track)"
          strokeWidth="2.6"
        />
      </svg>
    </span>
  );
}

/** Panel nổi góc phải dưới theo giao diện Google Drive hiển thị tiến trình tải lên tệp. */
export default function UploadProgressPanel({
  queue,
  onClose,
  onCancel,
  onCancelItem,
  variant = "upload",
}: {
  queue: UploadQueueItem[];
  onClose: () => void;
  onCancel?: () => void;
  onCancelItem?: (id: string) => void;
  variant?: "upload" | "task";
}) {
  const [collapsed, setCollapsed] = useState(false);

  if (queue.length === 0) return null;

  const isTask = variant === "task";
  const done = queue.filter((q) => q.status === "done").length;
  const failed = queue.filter((q) => q.status === "error").length;
  const canceled = queue.filter((q) => q.status === "canceled").length;
  const remaining = queue.length - done - failed - canceled;
  const finished = remaining === 0;
  const justStarted = !finished && done === 0 && failed === 0 && canceled === 0;

  const headerTitle = !finished
    ? isTask
      ? `Đang xử lý ${remaining} yêu cầu`
      : `Đang tải ${remaining} mục lên`
    : done === 0 && failed === 0 && canceled > 0
      ? isTask
        ? `Đã huỷ ${canceled} yêu cầu`
        : `Đã huỷ tải ${canceled} mục lên`
      : failed > 0
        ? isTask
          ? `Đã xử lý ${done}/${queue.length} mục (${failed} lỗi)`
          : `Đã tải lên ${done}/${queue.length} mục (${failed} lỗi)`
        : isTask
          ? `Đã xử lý xong ${done} mục`
          : `Đã tải xong ${done} mục`;

  return (
    <div
      role="status"
      aria-live="polite"
      className="drive-upload-panel fixed bottom-0 right-4 sm:right-6 z-50 w-90 max-w-[calc(100vw-2rem)] overflow-hidden rounded-t-2xl border border-b-0 border-[var(--drive-upload-border)] bg-[var(--drive-upload-bg)] text-[var(--drive-upload-text)] shadow-[var(--drive-upload-shadow)] animate-in fade-in slide-in-from-bottom-2 duration-200 pb-[env(safe-area-inset-bottom)]"
    >
      {/* Lớp 1: Thanh tiêu đề kiểu Google Drive */}
      <div className="flex items-center justify-between gap-2 bg-[var(--drive-upload-header-bg)] pl-4 pr-2 py-2.5">
        <span className="min-w-0 truncate text-base font-medium leading-6 text-[var(--drive-upload-text)] tabular-nums">
          {headerTitle}
        </span>
        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            onClick={() => setCollapsed((prev) => !prev)}
            aria-expanded={!collapsed}
            aria-controls="upload-progress-list"
            aria-label={
              collapsed
                ? isTask
                  ? "Mở rộng danh sách chờ"
                  : "Mở rộng tiến trình tải lên"
                : isTask
                  ? "Thu gọn danh sách chờ"
                  : "Thu gọn tiến trình tải lên"
            }
            title={collapsed ? "Mở rộng" : "Thu gọn"}
            className="flex size-9 cursor-pointer items-center justify-center rounded-full text-[var(--drive-upload-icon)] transition-colors duration-150 hover:bg-[var(--drive-upload-icon-hover)] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--drive-upload-link)]"
          >
            {collapsed ? (
              <ChevronUp aria-hidden="true" className="size-5" />
            ) : (
              <ChevronDown aria-hidden="true" className="size-5" />
            )}
          </button>
          {(finished || onCancel) && (
            <button
              type="button"
              onClick={finished ? onClose : onCancel}
              aria-label={isTask ? "Đóng danh sách chờ" : "Đóng tiến trình tải lên"}
              title="Đóng"
              className="flex size-9 cursor-pointer items-center justify-center rounded-full text-[var(--drive-upload-icon)] transition-colors duration-150 hover:bg-[var(--drive-upload-icon-hover)] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--drive-upload-link)]"
            >
              <X aria-hidden="true" className="size-5" />
            </button>
          )}
        </div>
      </div>

      {!collapsed && (
        <>
          {/* Lớp 2: Dải trạng thái nền xanh nhạt kiểu Google Drive (chỉ hiển thị khi đang tải) */}
          {!finished && (
            <div className="flex items-center justify-between gap-3 bg-[var(--drive-upload-subbar-bg)] px-4 py-2 text-sm">
              <span className="font-normal text-[var(--drive-upload-muted)]">
                {justStarted
                  ? isTask
                    ? "Đang bắt đầu xử lý..."
                    : "Đang bắt đầu tải lên..."
                  : isTask
                    ? "Đang phân tích dữ liệu..."
                    : "Còn chưa đầy một phút"}
              </span>
              {onCancel && (
                <button
                  type="button"
                  onClick={onCancel}
                  className="shrink-0 cursor-pointer rounded-full px-2.5 py-0.5 text-sm font-medium text-[var(--drive-upload-link)] transition-colors duration-150 hover:bg-[var(--drive-upload-link-hover)] focus-visible:outline-2 focus-visible:outline-[var(--drive-upload-link)]"
                >
                  Huỷ
                </button>
              )}
            </div>
          )}

          {/* Lớp 3: Danh sách từng tệp kiểu Google Drive */}
          <ul
            id="upload-progress-list"
            className="max-h-72 overflow-y-auto divide-y divide-[var(--drive-upload-divider)] bg-[var(--drive-upload-bg)]"
          >
            {queue.map((f, idx) => {
              const isInProgress = f.status === "pending" || f.status === "uploading";
              return (
                <li
                  key={f.id ?? `${f.name}-${idx}`}
                  className={cn(
                    "group flex gap-3.5 px-4 py-3 transition-colors duration-150 hover:bg-[var(--drive-upload-row-hover)]",
                    f.status === "error" && f.error ? "items-start" : "items-center"
                  )}
                >
                  <div className={cn("shrink-0", f.status === "error" && f.error && "mt-0.5")}>
                    {isTask ? (
                      <Sparkles
                        aria-hidden="true"
                        className={cn(
                          "size-5 shrink-0 text-[var(--drive-upload-link)] transition-opacity duration-150 motion-reduce:transition-none",
                          isInProgress && "opacity-40"
                        )}
                      />
                    ) : (
                      <DriveFileTypeIcon fileName={f.name} dimmed={isInProgress} />
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p
                        className="min-w-0 flex-1 truncate text-sm font-normal leading-5 text-[var(--drive-upload-text)]"
                        title={f.name}
                      >
                        {f.name}
                      </p>
                      {f.status === "canceled" && (
                        <span className="shrink-0 text-xs font-normal text-[var(--drive-upload-muted)]">
                          Đã huỷ tải lên
                        </span>
                      )}
                      {f.status === "error" && (
                        <span className="shrink-0 text-xs font-normal text-[var(--drive-upload-muted)]">
                          {isTask ? "Xử lý thất bại" : "Tải lên thất bại"}
                        </span>
                      )}
                    </div>
                    {f.status !== "error" && f.detail && (
                      <p className="mt-0.5 truncate text-xs text-[var(--drive-upload-muted)] tabular-nums">
                        {f.detail}
                      </p>
                    )}
                    {f.status === "error" && f.error && (
                      <p className="mt-1 text-xs leading-relaxed text-[var(--drive-upload-error-text)] whitespace-normal break-words text-pretty">
                        {f.error}
                      </p>
                    )}
                  </div>

                  {isInProgress && onCancelItem && f.id ? (
                    <button
                      type="button"
                      onClick={() => onCancelItem(f.id!)}
                      aria-label={isTask ? `Hủy ${f.name}` : `Hủy tải lên ${f.name}`}
                      title={isTask ? "Hủy yêu cầu" : "Hủy tải lên"}
                      className="relative inline-flex size-5.5 shrink-0 cursor-pointer items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--drive-upload-link)]"
                    >
                      <span
                        aria-hidden="true"
                        className="inline-flex size-5.5 items-center justify-center transition-opacity duration-150 group-hover:opacity-0 group-focus-within:opacity-0 motion-reduce:transition-none"
                      >
                        {f.status === "uploading" ? <DriveCircularSpinner /> : <DrivePendingRing />}
                      </span>
                      <span
                        aria-hidden="true"
                        className="absolute inset-0 flex items-center justify-center rounded-full bg-[var(--drive-upload-cancel-bg)] text-[var(--drive-upload-cancel-fg)] opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100 motion-reduce:transition-none"
                      >
                        <X className="size-3.5 stroke-[2.5]" />
                      </span>
                    </button>
                  ) : (
                    <>
                      {f.status === "pending" && <DrivePendingRing />}
                      {f.status === "uploading" && <DriveCircularSpinner />}
                    </>
                  )}

                  {f.status === "done" &&
                    (f.onLocate ? (
                      <button
                        type="button"
                        onClick={f.onLocate}
                        aria-label={`Hiển thị vị trí tệp ${f.name}`}
                        title="Hiển thị vị trí tệp"
                        className="relative -mr-1.5 inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--drive-upload-link)]"
                      >
                        <span
                          aria-hidden="true"
                          className="inline-flex size-5.5 items-center justify-center transition-opacity duration-150 group-hover:opacity-0 group-focus-within:opacity-0 motion-reduce:transition-none"
                        >
                          <DriveSuccessBadge />
                        </span>
                        <span
                          aria-hidden="true"
                          className="absolute inset-0 flex items-center justify-center rounded-full bg-[var(--drive-upload-icon-hover)] text-[var(--drive-upload-icon)] opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100 motion-reduce:transition-none"
                        >
                          <Folder className="size-4.5 stroke-[1.8]" />
                        </span>
                      </button>
                    ) : (
                      <DriveSuccessBadge />
                    ))}

                  {f.status === "error" &&
                    (onCancelItem && f.id ? (
                      <button
                        type="button"
                        onClick={() => onCancelItem(f.id!)}
                        aria-label={`Xóa thông báo lỗi ${f.name}`}
                        title="Xóa khỏi danh sách"
                        className="inline-flex size-5.5 shrink-0 cursor-pointer items-center justify-center rounded-full transition-opacity duration-150 hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--drive-upload-link)]"
                      >
                        <DriveErrorBadge />
                      </button>
                    ) : (
                      <span
                        className="inline-flex size-5.5 shrink-0 items-center justify-center"
                        aria-label="Tải lên thất bại"
                      >
                        <DriveErrorBadge />
                      </span>
                    ))}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
