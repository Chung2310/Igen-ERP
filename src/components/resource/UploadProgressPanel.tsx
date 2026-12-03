import React from "react";
import { CheckCircle2, XCircle, Loader2, Upload, X, FileIcon } from "lucide-react";

export interface UploadQueueItem {
  id?: string;
  name: string;
  status: "pending" | "uploading" | "done" | "error";
  error?: string;
}

/** Panel nổi góc phải dưới hiển thị tiến trình tải lên nhiều tệp. */
export default function UploadProgressPanel({
  queue,
  onClose,
}: {
  queue: UploadQueueItem[];
  onClose: () => void;
}) {
  if (queue.length === 0) return null;

  const done = queue.filter((q) => q.status === "done").length;
  const failed = queue.filter((q) => q.status === "error").length;
  const finished = done + failed === queue.length;
  const percent = Math.round(((done + failed) / queue.length) * 100);

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 right-4 z-[70] w-80 max-w-[calc(100vw-2rem)] rounded-2xl border border-outline-variant bg-surface-container-lowest shadow-2xl overflow-hidden animate-in fade-in slide-in-from-bottom-2 duration-200"
    >
      <div className="flex items-center justify-between gap-2 px-4 py-3 bg-surface border-b border-outline-variant">
        <div className="flex items-center gap-2 min-w-0">
          {finished ? (
            failed > 0 ? (
              <XCircle aria-hidden="true" className="size-4.5 text-red-500 shrink-0" />
            ) : (
              <CheckCircle2 aria-hidden="true" className="size-4.5 text-emerald-500 shrink-0" />
            )
          ) : (
            <Upload aria-hidden="true" className="size-4.5 text-primary shrink-0" />
          )}
          <span className="text-sm font-semibold text-on-surface truncate tabular-nums">
            {finished
              ? failed > 0
                ? `Đã tải lên ${done}/${queue.length} tệp (${failed} lỗi)`
                : `Đã tải lên ${done} tệp`
              : `Đang tải lên ${done + failed}/${queue.length} tệp...`}
          </span>
        </div>
        {finished && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng tiến trình tải lên"
            className="p-1 rounded-lg hover:bg-surface-container-high text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer"
            title="Đóng"
          >
            <X aria-hidden="true" className="size-4" />
          </button>
        )}
      </div>

      {/* Thanh tiến trình tổng */}
      <div className="h-1 bg-surface">
        <div
          className={`h-full transition-all duration-200 ${failed > 0 && finished ? "bg-amber-500" : "bg-primary"}`}
          style={{ width: `${percent}%` }}
        />
      </div>

      {/* Danh sách từng tệp */}
      <div className="max-h-44 overflow-y-auto divide-y divide-outline-variant/40">
        {queue.map((f, idx) => (
          <div key={f.id ?? `${f.name}-${idx}`} className="flex items-center gap-2.5 px-4 py-2">
            <FileIcon aria-hidden="true" className="size-3.5 text-on-surface-variant shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium text-on-surface truncate">{f.name}</p>
              {f.status === "error" && f.error && (
                <p className="text-[11px] text-red-500 truncate">{f.error}</p>
              )}
            </div>
            {f.status === "pending" && (
              <span className="text-[11px] text-on-surface-variant shrink-0">Chờ...</span>
            )}
            {f.status === "uploading" && (
              <Loader2 aria-hidden="true" className="size-3.5 text-primary animate-spin shrink-0" />
            )}
            {f.status === "done" && (
              <CheckCircle2 aria-hidden="true" className="size-3.5 text-emerald-500 shrink-0" />
            )}
            {f.status === "error" && (
              <XCircle aria-hidden="true" className="size-3.5 text-red-500 shrink-0" />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
