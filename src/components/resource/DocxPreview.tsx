import React, { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { renderAsync } from "docx-preview";

interface DocxPreviewProps {
  /** URL proxy download (same-origin, kèm token) để tải nội dung file */
  downloadHref: string;
  fileName: string;
  /** Gọi khi không tải/render được file — cha sẽ hiển thị fallback tải xuống */
  onError: () => void;
  className?: string;
  renderAltChunks?: boolean;
}

/** Xem trước file Word (.docx): tải qua proxy rồi render bằng docx-preview. */
export const DocxPreview: React.FC<DocxPreviewProps> = ({ downloadHref, fileName, onError, className = "min-h-0 flex-1 max-h-[calc(92vh-110px)]", renderAltChunks = true }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        setLoading(true);
        const token = localStorage.getItem("accessToken");
        const headers: Record<string, string> = {};
        if (token) headers.Authorization = `Bearer ${token}`;
        const res = await fetch(downloadHref, { headers });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const buffer = await res.arrayBuffer();
        if (cancelled || !containerRef.current) return;
        containerRef.current.innerHTML = "";
        await renderAsync(buffer, containerRef.current, undefined, {
          inWrapper: true,
          renderAltChunks,
          ignoreLastRenderedPageBreak: true,
        });
        if (!cancelled) setLoading(false);
      } catch (err) {
        console.error("[DocxPreview] Không render được file:", fileName, err);
        if (!cancelled) {
          setLoading(false);
          onError();
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [downloadHref, renderAltChunks]);

  return (
    <div className={`visible-scrollbar relative overflow-auto overscroll-contain bg-surface-container-low ${className}`}>
      {loading && (
        <div role="status" className="absolute inset-0 flex items-center justify-center gap-2 bg-surface-container-lowest text-sm text-on-surface-variant">
          <Loader2 className="size-5 animate-spin" aria-hidden="true" />
          Đang tải tài liệu...
        </div>
      )}
      <div ref={containerRef} className="docx-preview-container [&_.docx-wrapper]:bg-slate-100 [&_.docx-wrapper]:p-4" />
    </div>
  );
};
