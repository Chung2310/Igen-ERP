import { useEffect, useId, useRef, useState } from "react";
import { Camera, FileText, FileUp, ImageIcon, Upload, X } from "lucide-react";
import { cn } from "../../student-management/lib/utils";
import { buttonClass } from "../ui";

function formatFileSize(bytes: number) {
  if (!Number.isFinite(bytes) || bytes < 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function CatalogMediaFields({
  imageUrl,
  image,
  documents,
  onImage,
  onDocuments,
}: {
  imageUrl?: string;
  image?: File;
  documents: File[];
  onImage: (file?: File) => void;
  onDocuments: (files: File[]) => void;
}) {
  const imageInputId = useId();
  const cameraInputId = useId();
  const docsInputId = useId();
  const imageInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const docsInputRef = useRef<HTMLInputElement>(null);
  const [previewUrl, setPreviewUrl] = useState<string>();

  useEffect(() => {
    if (!image || typeof URL.createObjectURL !== "function") {
      setPreviewUrl(undefined);
      return;
    }
    const url = URL.createObjectURL(image);
    setPreviewUrl(url);
    return () => {
      if (typeof URL.revokeObjectURL === "function") {
        URL.revokeObjectURL(url);
      }
    };
  }, [image]);

  const activeImageSrc = previewUrl || imageUrl;

  function handleSelectImage(file?: File) {
    if (file) onImage(file);
  }

  function handleSelectDocuments(incoming: File[]) {
    if (incoming.length === 0) return;
    const merged = [...documents];
    for (const file of incoming) {
      const exists = merged.some(
        (item) =>
          item.name === file.name &&
          item.size === file.size &&
          item.lastModified === file.lastModified,
      );
      if (!exists) merged.push(file);
    }
    onDocuments(merged);
  }

  return (
    <div className="grid gap-4 md:grid-cols-2">
      {/* Cột trái: Ảnh minh họa sản phẩm */}
      <div className="flex min-w-0 flex-col gap-2">
        <p className="text-xs font-medium text-on-surface-variant">
          Ảnh minh họa sản phẩm
        </p>
        <div className="flex flex-1 flex-col justify-between gap-2.5 rounded-xl border border-outline-variant bg-surface-container-low/40 p-3">
          <div className="flex items-center gap-3.5">
            {activeImageSrc ? (
              image ? (
                <img
                  src={activeImageSrc}
                  alt={`Ảnh minh họa đã chọn: ${image.name}`}
                  className="size-20 shrink-0 rounded-lg border border-outline-variant bg-surface-container-lowest object-cover"
                />
              ) : (
                <a
                  href={activeImageSrc}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Mở ảnh vật tư hiện tại trong tab mới"
                  className="shrink-0 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                >
                  <img
                    src={activeImageSrc}
                    alt="Ảnh vật tư hiện tại"
                    className="size-20 rounded-lg border border-outline-variant bg-surface-container-lowest object-cover"
                  />
                </a>
              )
            ) : (
              <div className="flex size-20 shrink-0 flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-outline-variant bg-surface-container-lowest px-1 text-center text-on-surface-variant">
                <ImageIcon className="size-5 shrink-0" aria-hidden="true" />
                <span className="text-xs leading-tight">Chưa có ảnh</span>
              </div>
            )}

            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className={cn(buttonClass, "min-h-9 px-3 py-1.5 text-xs")}
                  onClick={() => imageInputRef.current?.click()}
                >
                  <Upload className="size-3.5 shrink-0" aria-hidden="true" />
                  {activeImageSrc ? "Đổi ảnh" : "Chọn ảnh"}
                </button>
                <button
                  type="button"
                  className={cn(buttonClass, "min-h-9 px-3 py-1.5 text-xs")}
                  onClick={() => cameraInputRef.current?.click()}
                >
                  <Camera className="size-3.5 shrink-0" aria-hidden="true" />
                  Chụp ảnh
                </button>
              </div>
              <p className="text-pretty text-xs text-on-surface-variant">
                Tải từ thiết bị hoặc chụp camera (JPG, PNG tối đa 5MB).
              </p>
            </div>
          </div>

          <input
            ref={imageInputRef}
            id={imageInputId}
            aria-label="Tải ảnh lên"
            type="file"
            tabIndex={-1}
            accept="image/png,image/jpeg"
            className="sr-only"
            onChange={(event) => {
              handleSelectImage(event.target.files?.[0]);
              event.target.value = "";
            }}
          />
          <input
            ref={cameraInputRef}
            id={cameraInputId}
            aria-label="Chụp ảnh"
            type="file"
            tabIndex={-1}
            accept="image/*"
            capture="environment"
            className="sr-only"
            onChange={(event) => {
              handleSelectImage(event.target.files?.[0]);
              event.target.value = "";
            }}
          />

          {image && (
            <div
              role="status"
              className="flex items-center justify-between gap-2 rounded-lg border border-outline-variant bg-surface-container-lowest px-2.5 py-1.5 text-xs"
            >
              <div className="flex min-w-0 items-center gap-2">
                <ImageIcon
                  className="size-3.5 shrink-0 text-primary"
                  aria-hidden="true"
                />
                <span className="truncate font-medium text-on-surface">
                  {image.name}
                </span>
                <span className="shrink-0 tabular-nums text-on-surface-variant">
                  {formatFileSize(image.size)}
                </span>
              </div>
              <button
                type="button"
                aria-label="Bỏ ảnh đã chọn"
                title="Bỏ ảnh đã chọn"
                className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-on-surface-variant transition-colors hover:bg-surface-container hover:text-on-surface focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary"
                onClick={() => onImage(undefined)}
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Cột phải: Tài liệu chứng nhận CO/CQ, HDSD */}
      <div className="flex min-w-0 flex-col gap-2">
        <p className="text-xs font-medium text-on-surface-variant">
          Tài liệu chứng nhận CO/CQ, HDSD
        </p>
        <div className="flex flex-1 flex-col justify-between gap-2.5 rounded-xl border border-outline-variant bg-surface-container-low/40 p-3">
          <button
            type="button"
            onClick={() => docsInputRef.current?.click()}
            className="flex w-full cursor-pointer items-center gap-3 rounded-lg border border-dashed border-outline-variant bg-surface-container-lowest px-3 py-2.5 text-left transition-colors hover:border-primary hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <FileUp className="size-4" aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium text-on-surface">
                Chọn tệp đính kèm
              </span>
              <span className="block text-xs text-on-surface-variant">
                Hỗ trợ PDF, JPG, PNG (có thể chọn nhiều tệp)
              </span>
            </span>
          </button>

          <input
            ref={docsInputRef}
            id={docsInputId}
            aria-label="Đính kèm tệp"
            type="file"
            tabIndex={-1}
            multiple
            accept=".pdf,.png,.jpg,.jpeg"
            className="sr-only"
            onChange={(event) => {
              handleSelectDocuments(Array.from(event.target.files || []));
              event.target.value = "";
            }}
          />

          {documents.length === 0 ? (
            <p className="text-pretty text-xs text-on-surface-variant">
              Chưa có tệp tài liệu nào đính kèm.
            </p>
          ) : (
            <ul className="space-y-1.5" aria-label="Danh sách tệp tài liệu đã chọn">
              {documents.map((file, index) => (
                <li
                  key={`${file.name}-${file.size}-${index}`}
                  className="flex items-center justify-between gap-2 rounded-lg border border-outline-variant bg-surface-container-lowest px-2.5 py-1.5 text-xs"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <FileText
                      className="size-3.5 shrink-0 text-on-surface-variant"
                      aria-hidden="true"
                    />
                    <span className="truncate font-medium text-on-surface">
                      {file.name}
                    </span>
                    <span className="shrink-0 tabular-nums text-on-surface-variant">
                      {formatFileSize(file.size)}
                    </span>
                  </div>
                  <button
                    type="button"
                    aria-label={`Bỏ tệp ${index + 1}: ${file.name}`}
                    title="Bỏ tệp"
                    className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-on-surface-variant transition-colors hover:bg-surface-container hover:text-on-surface focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary"
                    onClick={() =>
                      onDocuments(documents.filter((_, i) => i !== index))
                    }
                  >
                    <X className="size-3.5" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
