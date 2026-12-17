import React, { useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileSpreadsheet,
  FileText,
  Film,
  Image as ImageIcon,
  Music,
  Presentation,
  Sparkles,
  X,
  XCircle,
} from "lucide-react";
import { cn } from "../../modules/student-management/lib/utils";

export interface UploadQueueItem {
  id?: string;
  name: string;
  detail?: string;
  status: "pending" | "uploading" | "done" | "error";
  error?: string;
}

function renderFileTypeIcon(fileName: string, dimmed: boolean) {
  const lower = fileName.toLowerCase();
  const baseClass = cn("mt-0.5 size-5 shrink-0 transition-opacity", dimmed && "opacity-45");
  if (/\.(mp4|mov|webm|avi|mkv|m4v|wmv)$/.test(lower)) {
    return <Film aria-hidden="true" className={cn(baseClass, "text-rose-500")} />;
  }
  if (/\.pdf$/.test(lower)) {
    return <FileText aria-hidden="true" className={cn(baseClass, "text-error")} />;
  }
  if (/\.(png|jpe?g|gif|webp|svg|bmp|heic)$/.test(lower)) {
    return <ImageIcon aria-hidden="true" className={cn(baseClass, "text-primary")} />;
  }
  if (/\.(xlsx?|csv|ods)$/.test(lower)) {
    return <FileSpreadsheet aria-hidden="true" className={cn(baseClass, "text-emerald-600")} />;
  }
  if (/\.(pptx?|key|odp)$/.test(lower)) {
    return <Presentation aria-hidden="true" className={cn(baseClass, "text-amber-500")} />;
  }
  if (/\.(mp3|wav|m4a|ogg|flac|aac)$/.test(lower)) {
    return <Music aria-hidden="true" className={cn(baseClass, "text-violet-500")} />;
  }
  return <FileText aria-hidden="true" className={cn(baseClass, "text-primary")} />;
}

/** Vòng tròn tiến trình kiểu Google Drive khi tệp đang tải lên. */
function DriveCircularSpinner() {
  return (
    <span className="inline-flex size-6 shrink-0 items-center justify-center" aria-label="Đang tải lên">
      <svg
        viewBox="0 0 24 24"
        className="size-6 animate-spin motion-reduce:animate-none"
        fill="none"
        aria-hidden="true"
      >
        <circle
          cx="12"
          cy="12"
          r="9"
          stroke="currentColor"
          strokeWidth="3"
          className="text-outline-variant/75"
        />
        <path
          d="M12 3a9 9 0 0 1 9 9"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
          className="text-primary"
        />
      </svg>
    </span>
  );
}

/** Vòng tròn chờ kiểu Google Drive khi tệp chưa bắt đầu tải lên. */
function DrivePendingRing() {
  return (
    <span
      className="inline-flex size-6 shrink-0 items-center justify-center"
      aria-label="Đang chờ tải lên"
      title="Đang chờ"
    >
      <svg viewBox="0 0 24 24" className="size-6" fill="none" aria-hidden="true">
        <circle
          cx="12"
          cy="12"
          r="9"
          stroke="currentColor"
          strokeWidth="3"
          className="text-outline-variant/75"
        />
      </svg>
    </span>
  );
}

/** Panel nổi góc phải dưới theo phong cách Google Drive hiển thị tiến trình tải lên tệp. */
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
  const remaining = queue.length - done - failed;
  const finished = remaining === 0;
  const justStarted = !finished && done === 0 && failed === 0;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-0 right-4 sm:right-6 z-50 w-md max-w-[calc(100vw-2rem)] overflow-hidden rounded-t-2xl border border-b-0 border-outline-variant/80 bg-surface-container-lowest shadow-2xl animate-in fade-in slide-in-from-bottom-2 duration-200"
    >
      {/* Lớp 1: Thanh tiêu đề nền sáng mát (#F8FAFD) kiểu Google Drive */}
      <div className="flex items-center justify-between gap-3 bg-surface px-5 py-3.5">
        <span className="min-w-0 truncate text-base font-medium text-on-surface tabular-nums">
          {finished
            ? failed > 0
              ? isTask
                ? `Đã xử lý ${done}/${queue.length} mục (${failed} lỗi)`
                : `Đã tải lên ${done}/${queue.length} mục (${failed} lỗi)`
              : isTask
                ? `Đã xử lý xong ${done} mục`
                : `Đã tải xong ${done} mục`
            : isTask
              ? `Đang xử lý ${remaining} yêu cầu`
              : `Đang tải ${remaining} mục lên`}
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
            className="flex size-9 cursor-pointer items-center justify-center rounded-full text-on-surface transition-colors hover:bg-outline-variant/35 focus-visible:outline-2 focus-visible:outline-primary"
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
              className="flex size-9 cursor-pointer items-center justify-center rounded-full text-on-surface transition-colors hover:bg-outline-variant/35 focus-visible:outline-2 focus-visible:outline-primary"
            >
              <X aria-hidden="true" className="size-5" />
            </button>
          )}
        </div>
      </div>

      {!collapsed && (
        <>
          {/* Lớp 2: Dải trạng thái nền xanh nhạt (#E9F0FB) không viền gắt kiểu Google Drive */}
          <div className="flex items-center justify-between gap-3 bg-surface-container px-5 py-2.5 text-sm">
            <span
              className={cn(
                "font-normal",
                finished
                  ? failed > 0
                    ? "text-error"
                    : "text-emerald-600"
                  : "text-on-surface-variant"
              )}
            >
              {finished
                ? failed > 0
                  ? isTask
                    ? `${failed} yêu cầu chưa hoàn tất`
                    : `${failed} mục tải lên thất bại`
                  : isTask
                    ? "Hoàn tất xử lý"
                    : "Hoàn tất tải lên"
                : justStarted
                  ? isTask
                    ? "Đang bắt đầu xử lý..."
                    : "Đang bắt đầu tải lên..."
                  : isTask
                    ? "Đang phân tích dữ liệu..."
                    : "Còn chưa đầy một phút"}
            </span>
            {!finished && onCancel ? (
              <button
                type="button"
                onClick={onCancel}
                className="shrink-0 cursor-pointer rounded-md px-1.5 py-0.5 text-sm font-medium text-primary transition-colors hover:bg-primary/10 focus-visible:outline-2 focus-visible:outline-primary"
              >
                Huỷ
              </button>
            ) : (
              <span className="shrink-0 text-xs font-medium text-on-surface-variant tabular-nums">
                {done}/{queue.length}
              </span>
            )}
          </div>

          {/* Lớp 3: Danh sách từng tệp trên nền trắng sạch */}
          <ul
            id="upload-progress-list"
            className="max-h-72 overflow-y-auto divide-y divide-outline-variant/35 bg-surface-container-lowest"
          >
            {queue.map((f, idx) => {
              const isInProgress = f.status === "pending" || f.status === "uploading";
              return (
                <li
                  key={f.id ?? `${f.name}-${idx}`}
                  className={cn(
                    "group flex gap-4 px-5 py-3.5 transition-colors hover:bg-surface/50",
                    f.status === "error" ? "items-start" : "items-center"
                  )}
                >
                  {isTask ? (
                    <Sparkles
                      aria-hidden="true"
                      className={cn(
                        "mt-0.5 size-5 shrink-0 text-primary transition-opacity",
                        isInProgress && "opacity-75"
                      )}
                    />
                  ) : (
                    renderFileTypeIcon(f.name, isInProgress)
                  )}
                  <div className="min-w-0 flex-1">
                    <p
                      className={cn(
                        "text-sm font-normal leading-snug text-on-surface",
                        f.status === "error" ? "break-words" : "truncate"
                      )}
                      title={f.name}
                    >
                      {f.name}
                    </p>
                    {f.status !== "error" && f.detail && (
                      <p className="mt-0.5 truncate text-xs text-on-surface-variant tabular-nums">
                        {f.detail}
                      </p>
                    )}
                    {f.status === "error" && f.error && (
                      <p className="mt-1 text-xs leading-relaxed text-error whitespace-normal break-words text-pretty">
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
                      className="relative inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-primary"
                    >
                      <span aria-hidden="true" className="inline-flex size-6 items-center justify-center transition-opacity duration-150 group-hover:opacity-0 group-focus-within:opacity-0 motion-reduce:transition-none">
                        {f.status === "uploading" ? <DriveCircularSpinner /> : <DrivePendingRing />}
                      </span>
                      <span
                        aria-hidden="true"
                        className="absolute inset-0 flex items-center justify-center rounded-full bg-on-surface-variant text-surface-container-lowest opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100 motion-reduce:transition-none"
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
                  {f.status === "done" && (
                    <CheckCircle2
                      aria-hidden="true"
                      className="size-6 shrink-0 text-emerald-600"
                    />
                  )}
                  {f.status === "error" && (
                    onCancelItem && f.id ? (
                      <button
                        type="button"
                        onClick={() => onCancelItem(f.id!)}
                        aria-label={`Xóa thông báo lỗi ${f.name}`}
                        title="Xóa khỏi danh sách"
                        className="mt-0.5 inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-full text-error transition-colors hover:bg-error/10 focus-visible:outline-2 focus-visible:outline-primary"
                      >
                        <XCircle aria-hidden="true" className="size-6" />
                      </button>
                    ) : (
                      <XCircle
                        aria-hidden="true"
                        className="mt-0.5 size-6 shrink-0 text-error"
                      />
                    )
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
