import { lazy, Suspense, useEffect, useState } from "react";
import { assistantService } from "../../services/assistantService";
import type { AssistantGeneratedFile } from "../../shared/assistant-document";

const DocxPreview = lazy(() => import("../resource/DocxPreview").then(module => ({ default: module.DocxPreview })));
const ExcelPreview = lazy(() => import("../resource/ExcelPreview").then(module => ({ default: module.ExcelPreview })));
const loadingMessage = <p role="status" className="p-3 text-sm text-on-surface-variant">Đang tải bản xem trước…</p>;
const renderError = "Không đọc được nội dung tệp. Bạn có thể tải xuống để mở.";

type Preview = { url: string } | { text: string; truncated: boolean } | { error: string };

export function AssistantGeneratedFilePreview({ file, branchId }: { file: AssistantGeneratedFile; branchId?: string }) {
  const [preview, setPreview] = useState<Preview | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    let url: string | undefined;
    setPreview(null);
    async function load() {
      try {
        const blob = await assistantService.downloadFile(file, branchId, controller.signal);
        if (controller.signal.aborted) return;
        if (["txt", "md", "json"].includes(file.format)) {
          const limit = 500_000;
          const text = await blob.slice(0, limit).text();
          if (!controller.signal.aborted) setPreview({ text, truncated: blob.size > limit });
        } else {
          const content = file.format === "pdf" ? blob.slice(0, blob.size, "application/pdf") : blob;
          url = URL.createObjectURL(content);
          setPreview({ url });
        }
      } catch (cause) {
        if (!controller.signal.aborted) setPreview({ error: cause instanceof Error ? cause.message : renderError });
      }
    }
    void load();
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [file, branchId]);

  function content() {
    if (!preview) return loadingMessage;
    if ("error" in preview) return <p role="alert" className="p-3 text-pretty text-sm text-error">{preview.error}</p>;
    if ("text" in preview) return <>
      <pre className="whitespace-pre-wrap break-words p-3 text-sm text-on-surface">{preview.text || "Tệp trống."}</pre>
      {preview.truncated && <p className="p-3 text-xs text-on-surface-variant">Chỉ hiển thị phần đầu của tệp. Tải xuống để xem đầy đủ.</p>}
    </>;
    if (file.format === "pdf") return <iframe src={preview.url} title={`Nội dung ${file.fileName}`} className="block h-96 w-full" />;
    const props = { downloadHref: preview.url, fileName: file.fileName, onError: () => setPreview({ error: renderError }) };
    if (file.format === "docx") return <DocxPreview {...props} className="max-h-96" renderAltChunks={false} />;
    if (file.format === "xlsx" || file.format === "csv") return <ExcelPreview {...props} />;
    return <p className="p-3 text-sm">Định dạng này chưa hỗ trợ xem trước.</p>;
  }

  return <div className="mt-3 max-h-96 min-w-0 overflow-auto overscroll-contain rounded-lg border border-outline-variant">
    <Suspense fallback={loadingMessage}>{content()}</Suspense>
  </div>;
}
