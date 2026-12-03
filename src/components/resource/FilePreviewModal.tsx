import React, { useEffect, useState } from "react";
import { Download, ExternalLink, Loader2, X, Share2, ZoomIn, ZoomOut } from "lucide-react";
import type { ResourceItem } from "../../types";
import { toast } from "../../pages/Toast";
import { primaryCreateButtonClass } from "../common/primaryCreateButton";
import { cn } from "../../modules/student-management/lib/utils";
import { getFileIcon, getPreviewKind, formatBytes } from "./resourceHelpers";
import { TextPreview } from "./TextPreview";
import { SystemManagedResourceBadge, isSystemManagedResource } from "./SystemManagedResource";

// Lazy: tách thư viện xlsx / docx-preview thành chunk riêng, chỉ tải khi xem trước đúng loại file
const ExcelPreview = React.lazy(() => import("./ExcelPreview").then((m) => ({ default: m.ExcelPreview })));
const DocxPreview = React.lazy(() => import("./DocxPreview").then((m) => ({ default: m.DocxPreview })));

const PreviewChunkLoader = () => (
  <div className="flex h-full min-h-[200px] items-center justify-center text-slate-400">
    <Loader2 className="w-6 h-6 animate-spin" />
  </div>
);

interface FilePreviewModalProps {
  item: ResourceItem | null;
  onClose: () => void;
  hideDownload?: boolean;
  hideShare?: boolean;
}

/** Cửa sổ xem trước tài liệu: ảnh, video, audio, PDF, tài liệu Office, văn bản. */
export const FilePreviewModal: React.FC<FilePreviewModalProps> = ({
  item,
  onClose,
  hideDownload = false,
  hideShare = false,
}) => {
  const [downloading, setDownloading] = useState(false);
  // Preview nâng cao (Excel/Word/Text) lỗi → rơi về fallback thay vì màn hình trống
  const [previewFailed, setPreviewFailed] = useState(false);
  const [imageZoom, setImageZoom] = useState(1);

  const MIN_IMAGE_ZOOM = 0.5;
  const MAX_IMAGE_ZOOM = 3;
  const ZOOM_STEP = 0.25;

  const zoomInImage = () =>
    setImageZoom((prev) => Math.min(MAX_IMAGE_ZOOM, Math.round((prev + ZOOM_STEP) * 100) / 100));
  const zoomOutImage = () =>
    setImageZoom((prev) => Math.max(MIN_IMAGE_ZOOM, Math.round((prev - ZOOM_STEP) * 100) / 100));
  const resetImageZoom = () => setImageZoom(1);

  useEffect(() => {
    setPreviewFailed(false);
    setImageZoom(1);
  }, [item]);

  useEffect(() => {
    if (!item) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [item, onClose]);

  if (!item || !item.fileUrl) return null;

  const url = item.fileUrl;
  const kind = getPreviewKind(item.mimeType, item.name);
  const token = localStorage.getItem("accessToken") || "";
  const downloadHref = `/api/v1/media/download?url=${encodeURIComponent(url)}&filename=${encodeURIComponent(item.name)}&token=${encodeURIComponent(token)}`;
  const officeViewer = `https://docs.google.com/viewer?url=${encodeURIComponent(url)}&embedded=true`;
  const { Icon, color } = getFileIcon(item.mimeType, item.name);
  const lowerName = item.name.toLowerCase();
  const lowerMime = (item.mimeType || "").toLowerCase();
  const isExcel =
    /\.(xlsx|xls|csv)$/.test(lowerName) ||
    lowerMime.includes("sheet") ||
    lowerMime.includes("excel") ||
    lowerMime.includes("csv");
  // docx-preview chỉ hỗ trợ định dạng .docx (không hỗ trợ .doc cũ)
  const isDocx = /\.docx$/.test(lowerName) || lowerMime.includes("wordprocessingml");
  const isCsv = /\.csv$/.test(lowerName) || lowerMime.includes("csv");
  const ext = lowerName.includes(".") ? lowerName.split(".").pop() || "" : "";
  const isArchive = ["zip", "rar", "7z", "tar", "gz"].includes(ext) || lowerMime.includes("zip") || lowerMime.includes("rar") || lowerMime.includes("compressed");
  const fileTypeLabel = ext ? ext.toUpperCase() : (item.mimeType || "Tệp").replace(/^application\//, "");

  const handleDownload = async (e: React.MouseEvent) => {
    e.preventDefault();
    if (downloading) return;
    try {
      setDownloading(true);
      const token = localStorage.getItem("accessToken");
      const headers: Record<string, string> = {};
      if (token) {
        headers["Authorization"] = `Bearer ${token}`;
      }

      const res = await fetch(downloadHref, { headers });
      if (!res.ok) {
        throw new Error(`Không thể tải xuống tệp. Mã phản hồi: ${res.status}`);
      }

      const blob = await res.blob();
      const blobUrl = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = item.name;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(blobUrl);
    } catch (err: any) {
      console.error("[Download Error]:", err);
      toast.error(err.message || "Tải xuống thất bại.");
    } finally {
      setDownloading(false);
    }
  };

  // Helper to convert standard Google view/edit links to embeddable /preview links
  const getEmbeddableGoogleUrl = (rawUrl: string): string => {
    try {
      if (rawUrl.includes("drive.google.com/file/d/")) {
        return rawUrl.replace(/\/view(\?.*)?$/, "/preview");
      }
      if (rawUrl.includes("docs.google.com/document/d/")) {
        return rawUrl.replace(/\/edit(\?.*)?$/, "/preview");
      }
      if (rawUrl.includes("docs.google.com/spreadsheets/d/")) {
        return rawUrl.replace(/\/edit(\?.*)?$/, "/preview");
      }
      if (rawUrl.includes("docs.google.com/presentation/d/")) {
        return rawUrl.replace(/\/edit(\?.*)?$/, "/preview");
      }
    } catch (e) {
      console.error("Error formatting Google embed URL", e);
    }
    return rawUrl;
  };

  const isGoogleDoc = item.mimeType?.startsWith("application/vnd.google-apps") || url.includes("drive.google.com") || url.includes("docs.google.com");
  const embedUrl = isGoogleDoc ? getEmbeddableGoogleUrl(url) : url;

  const handleShare = async () => {
    try {
      const itemId = item._id || (item as any).id;
      const shareUrl = `${window.location.origin}${window.location.pathname}?id=${itemId}`;

      if (navigator.share) {
        await navigator.share({ title: item.name, url: shareUrl });
        return;
      }
      await navigator.clipboard.writeText(shareUrl);
      toast.success("Đã sao chép liên kết tài liệu vào clipboard.");
    } catch (e) {
      if ((e as Error)?.name === "AbortError") return;
      toast.error("Không sao chép được liên kết. Vui lòng thử lại.");
    }
  };

  try {
    return (
      <div
        className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/70 p-4 backdrop-blur-sm"
        onClick={onClose}
      >
        <div
          className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="flex shrink-0 items-center gap-3 border-b border-outline-variant px-5 py-4">
            <Icon className={cn("size-6 shrink-0", color)} strokeWidth={1.6} aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-on-surface" title={item.name}>
                {item.name}
              </p>
              {isSystemManagedResource(item) && (
                <div className="mt-1.5">
                  <SystemManagedResourceBadge item={item} showSourceLink compact />
                </div>
              )}
            </div>
            {!hideShare && !isSystemManagedResource(item) && (
              <button
                type="button"
                onClick={handleShare}
                aria-label="Chia sẻ"
                className="rounded-lg p-2 text-on-surface-variant hover:bg-surface-container-high hover:text-primary transition-colors"
                title="Chia sẻ (sao chép liên kết)"
              >
                <Share2 className="size-4.5" aria-hidden="true" />
              </button>
            )}
            {!hideDownload && (
              <button
                type="button"
                onClick={handleDownload}
                disabled={downloading}
                aria-label="Tải xuống"
                className="rounded-lg p-2 text-on-surface-variant hover:bg-surface-container-high hover:text-primary transition-colors disabled:opacity-50"
                title="Tải xuống"
              >
                {downloading ? (
                  <Loader2 className="size-4.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Download className="size-4.5" aria-hidden="true" />
                )}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng"
              className="rounded-lg p-2 text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface transition-colors"
              title="Đóng (Esc)"
              data-erp-modal-close
            >
              <X className="size-5" aria-hidden="true" />
            </button>
          </div>

          {/* Nội dung preview */}
          <div className="visible-scrollbar flex min-h-0 flex-1 flex-col overflow-auto bg-slate-50">
            {isGoogleDoc ? (
              <iframe
                src={embedUrl}
                title={item.name}
                className="h-[80vh] w-full border-0 bg-white"
                allow="autoplay; encrypted-media; clipboard-write; clipboard-read"
              />
            ) : kind === "image" && (
              <div className="relative flex min-h-[54vh] flex-1 flex-col">
                <div className="flex flex-1 items-center justify-center overflow-auto p-6 pb-20">
                  <img
                    src={url}
                    alt={item.name}
                    onDoubleClick={() => setImageZoom((prev) => (prev === 1 ? 2 : 1))}
                    style={{ transform: `scale(${imageZoom})`, transformOrigin: "center center" }}
                    className="max-h-[72vh] max-w-full cursor-zoom-in rounded-xl object-contain shadow-sm transition-transform duration-150 ease-out"
                  />
                </div>
                <div className="pointer-events-none sticky bottom-4 z-10 flex justify-center px-4 pb-2">
                  <div className="pointer-events-auto inline-flex items-center gap-1 rounded-full border border-outline-variant bg-surface-container-lowest/95 px-2 py-1 shadow-md backdrop-blur-xs">
                    <button
                      type="button"
                      onClick={zoomOutImage}
                      disabled={imageZoom <= MIN_IMAGE_ZOOM}
                      aria-label="Thu nhỏ ảnh"
                      title="Thu nhỏ"
                      className="flex size-8 cursor-pointer items-center justify-center rounded-full text-on-surface-variant transition-colors hover:bg-surface-container-high hover:text-on-surface disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <ZoomOut className="size-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={resetImageZoom}
                      aria-label="Đặt lại tỷ lệ 100%"
                      title="Đặt lại 100%"
                      className="min-w-12 cursor-pointer rounded-full px-2 py-1 text-xs font-medium tabular-nums text-on-surface transition-colors hover:bg-surface-container-high"
                    >
                      {Math.round(imageZoom * 100)}%
                    </button>
                    <button
                      type="button"
                      onClick={zoomInImage}
                      disabled={imageZoom >= MAX_IMAGE_ZOOM}
                      aria-label="Phóng to ảnh"
                      title="Phóng to"
                      className="flex size-8 cursor-pointer items-center justify-center rounded-full text-on-surface-variant transition-colors hover:bg-surface-container-high hover:text-on-surface disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <ZoomIn className="size-4" aria-hidden="true" />
                    </button>
                    {!hideDownload && (
                      <>
                        <span className="mx-1 h-4 w-px bg-outline-variant" aria-hidden="true" />
                        <button
                          type="button"
                          onClick={handleDownload}
                          disabled={downloading}
                          aria-label="Tải ảnh xuống"
                          title="Tải xuống"
                          className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs font-medium text-on-surface transition-colors hover:bg-surface-container-high hover:text-primary disabled:opacity-50"
                        >
                          {downloading ? (
                            <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                          ) : (
                            <Download className="size-3.5" aria-hidden="true" />
                          )}
                          <span>Tải xuống</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            )}

            {kind === "video" && (
              <div className="flex min-h-[50vh] items-center justify-center bg-black p-2">
                <video src={url} controls autoPlay className="max-h-[80vh] max-w-full rounded-lg">
                  Trình duyệt không hỗ trợ phát video này.
                </video>
              </div>
            )}

            {kind === "audio" && (
              <div className="flex min-h-[30vh] flex-col items-center justify-center gap-6 p-8">
                <div className={`flex h-24 w-24 items-center justify-center rounded-3xl bg-white shadow-sm ${color}`}>
                  <Icon className="w-12 h-12" strokeWidth={1.4} />
                </div>
                <audio src={url} controls autoPlay className="w-full max-w-md">
                  Trình duyệt không hỗ trợ phát audio này.
                </audio>
              </div>
            )}

            {kind === "pdf" && (
              <iframe src={`https://docs.google.com/gview?url=${encodeURIComponent(url)}&embedded=true`} title={item.name} className="h-[80vh] w-full border-0 bg-white" />
            )}

            {kind === "text" && (
              previewFailed ? (
                <iframe src={url} title={item.name} className="h-[80vh] w-full border-0 bg-white" />
              ) : isCsv ? (
                <React.Suspense fallback={<PreviewChunkLoader />}>
                  <ExcelPreview
                    downloadHref={downloadHref}
                    fileName={item.name}
                    onError={() => setPreviewFailed(true)}
                  />
                </React.Suspense>
              ) : (
                <TextPreview
                  downloadHref={downloadHref}
                  fileName={item.name}
                  onError={() => setPreviewFailed(true)}
                />
              )
            )}

            {kind === "link" && (
              <div className="flex min-h-[50vh] flex-col items-center justify-center gap-6 p-8 text-center max-w-xl mx-auto">
                <div className="flex h-16 w-16 items-center justify-center rounded-3xl bg-cyan-50 text-cyan-600 shadow-sm border border-cyan-100/50">
                  <Icon className="w-8 h-8" />
                </div>
                <div className="space-y-2">
                  <p className="font-bold text-slate-800 text-lg">Không thể hiển thị liên kết trực tiếp</p>
                  <p className="text-sm text-slate-500 leading-relaxed">
                    Vì lý do bảo mật, hầu hết các trang web bên ngoài đều chặn việc nhúng trang của họ vào khung phụ (iframe) của trang khác (chính sách bảo mật chống Clickjacking).
                  </p>
                  <div className="p-3 bg-slate-100 rounded-2xl break-all text-xs font-mono text-slate-600 select-all border border-slate-200/50">
                    {url}
                  </div>
                </div>
                <div className="flex gap-3">
                  <a
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 hover:shadow-lg transition cursor-pointer"
                  >
                    <ExternalLink className="w-4 h-4" />
                    Mở trong tab mới
                  </a>
                  {!hideShare && (
                    <button
                      onClick={handleShare}
                      className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition cursor-pointer"
                    >
                      <Share2 className="w-4 h-4" />
                      Sao chép liên kết
                    </button>
                  )}
                </div>
              </div>
            )}

            {kind === "office" && (
              url.includes("drive.google.com") || url.includes("docs.google.com") ? (
                <div className="relative h-[80vh] w-full">
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-slate-300">
                    <Loader2 className="w-6 h-6 animate-spin" />
                  </div>
                  <iframe
                    src={officeViewer}
                    title={item.name}
                    className="relative h-full w-full border-0 bg-white"
                  />
                </div>
              ) : isExcel && !previewFailed ? (
                <React.Suspense fallback={<PreviewChunkLoader />}>
                  <ExcelPreview
                    downloadHref={downloadHref}
                    fileName={item.name}
                    onError={() => setPreviewFailed(true)}
                  />
                </React.Suspense>
              ) : isDocx && !previewFailed ? (
                <React.Suspense fallback={<PreviewChunkLoader />}>
                  <DocxPreview
                    downloadHref={downloadHref}
                    fileName={item.name}
                    onError={() => setPreviewFailed(true)}
                  />
                </React.Suspense>
              ) : (
                <div className="relative h-[80vh] w-full">
                  <iframe
                    src={`https://docs.google.com/gview?url=${encodeURIComponent(url)}&embedded=true`}
                    title={item.name}
                    className="relative h-full w-full border-0 bg-white"
                  />
                </div>
              )
            )}

            {!isGoogleDoc && kind === "unsupported" && (
              <div className="flex min-h-[52vh] flex-1 flex-col items-center justify-center bg-surface px-6 py-10 text-center">
                <div className="flex w-full max-w-md flex-col items-center rounded-2xl border border-outline-variant bg-surface-container-lowest px-6 py-8 shadow-xs">
                  <div className={cn("flex size-16 items-center justify-center rounded-2xl border border-outline-variant bg-surface-container-low", color)}>
                    <Icon className="size-8" strokeWidth={1.6} aria-hidden="true" />
                  </div>
                  <h3 className="mt-4 text-base font-semibold text-on-surface text-balance">
                    Không thể xem trước tệp này
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-on-surface-variant text-pretty">
                    {isArchive
                      ? "Trình duyệt không hỗ trợ xem trực tiếp tệp nén. Vui lòng tải tệp về máy để giải nén và mở bằng phần mềm phù hợp."
                      : "Định dạng tệp này chưa được hỗ trợ xem trực tiếp trên trình duyệt. Vui lòng tải tệp về máy để mở bằng ứng dụng phù hợp."}
                  </p>
                  <div className="mt-4 inline-flex items-center gap-2 rounded-full border border-outline-variant bg-surface-container-low px-3 py-1 text-xs font-medium tabular-nums text-on-surface-variant">
                    <span>{fileTypeLabel}</span>
                    {Boolean(item.size) && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{formatBytes(item.size)}</span>
                      </>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={handleDownload}
                    disabled={downloading}
                    className={cn(primaryCreateButtonClass, "mt-6 h-10 px-5 text-sm")}
                  >
                    {downloading ? (
                      <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Download className="size-4" aria-hidden="true" />
                    )}
                    {downloading ? "Đang tải xuống..." : "Tải tệp về"}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  } catch (err: any) {
    console.error("FilePreviewModal Render Error:", err);
    return (
      <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/70 p-4 backdrop-blur-sm">
        <div className="bg-white p-6 rounded-3xl max-w-md text-center max-h-[90dvh] overflow-y-auto overscroll-contain">
          <p className="text-red-500 font-bold mb-2">Đã xảy ra lỗi khi hiển thị tệp</p>
          <p className="text-xs text-slate-500 mb-4">{err?.message || String(err)}</p>
          <button onClick={onClose} className="px-4 py-2 bg-slate-100 hover:bg-slate-200 rounded-xl text-xs font-bold text-slate-600">Đóng</button>
        </div>
      </div>
    );
  }
};
