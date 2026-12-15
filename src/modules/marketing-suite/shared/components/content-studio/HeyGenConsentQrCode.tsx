import { useEffect, useState } from "react";
import QRCode from "qrcode";

export function HeyGenConsentQrCode({ url, hideCaption = false }: { url: string; hideCaption?: boolean }) {
  const [qrDataUrl, setQrDataUrl] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    setQrDataUrl("");
    setError("");

    QRCode.toDataURL(url, { width: 360, margin: 2, errorCorrectionLevel: "M" })
      .then((dataUrl) => {
        if (!cancelled) setQrDataUrl(dataUrl);
      })
      .catch(() => {
        if (!cancelled) setError("Không thể tạo mã QR. Bạn vẫn có thể mở hoặc sao chép link consent.");
      });

    return () => {
      cancelled = true;
    };
  }, [url]);

  return (
    <figure className="mx-auto flex w-fit shrink-0 flex-col items-center gap-2 rounded-lg border border-outline-variant bg-surface-container-lowest p-3 text-center">
      {qrDataUrl ? (
        <img src={qrDataUrl} alt="Mã QR mở trang xác nhận consent HeyGen" className="size-48 rounded-md bg-white p-1" />
      ) : error ? (
        <p role="alert" className="flex size-48 items-center justify-center text-pretty text-xs text-on-surface-variant">{error}</p>
      ) : (
        <p role="status" aria-busy="true" className="flex size-48 items-center justify-center text-sm text-on-surface-variant">Đang tạo mã QR…</p>
      )}
      {!hideCaption && (
        <figcaption className="max-w-48 text-pretty text-xs text-on-surface-variant">
          Quét mã để mở trang xác nhận. Hãy đọc đúng nguyên văn kịch bản và rõ tiếng. Nếu video chưa được chấp nhận, vui lòng xác thực lại bằng cách quay và gửi video mới.
        </figcaption>
      )}
    </figure>
  );
}
