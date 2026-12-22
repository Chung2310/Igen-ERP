import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../../../../../context/AuthContext";
import { authService } from "../../../../../services/authService";
import type { TelegramLinkStatus } from "../../../../../types";
import { primaryCreateButtonClass } from "../../../../../components/common/primaryCreateButton";

export default function PersonalIntegrationsTab() {
  const { userProfile } = useAuth();
  if (!userProfile?.canUseCompanyCommunications) return null;
  return <TelegramLink key={userProfile.uid} />;
}

function TelegramLink() {
  const [status, setStatus] = useState<TelegramLinkStatus>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const request = useRef(0);
  const run = useCallback(async (operation: () => Promise<TelegramLinkStatus>) => {
    const version = ++request.current;
    setBusy(true);
    setError("");
    try {
      const result = await operation();
      if (version === request.current) setStatus(result);
    } catch (cause) {
      if (version === request.current) setError(cause instanceof Error ? cause.message : "Không thể kết nối Telegram.");
    } finally {
      if (version === request.current) setBusy(false);
    }
  }, []);

  useEffect(() => {
    const refresh = () => void run(() => authService.getTelegramLinkStatus());
    refresh();
    window.addEventListener("focus", refresh);
    return () => {
      ++request.current;
      window.removeEventListener("focus", refresh);
    };
  }, [run]);

  return (
    <div className="space-y-3 text-sm text-on-surface">
      <p role="status" className="text-pretty">
        {status?.linked ? "Tài khoản đã liên kết Telegram." : status?.pendingCode
          ? "Mở bot Telegram và nhấn Bắt đầu để hoàn tất liên kết."
          : status ? "Tạo mã để liên kết tài khoản ERP với Telegram." : busy ? "Đang kiểm tra liên kết…" : ""}
      </p>
      {error && <p role="alert" className="text-pretty text-error">{error}</p>}
      {!status?.linked && status?.pendingCode && (
        <>
          <a href={`https://t.me/${encodeURIComponent(status.botUsername)}?start=${encodeURIComponent(status.pendingCode)}`}
            target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center font-semibold text-primary underline focus-visible:outline-2">
            Mở @{status.botUsername}
          </a>
          <p className="text-pretty text-on-surface-variant">Nếu bot chưa nhận mã, gửi lệnh <code className="select-all">/link {status.pendingCode}</code> trong Telegram.</p>
        </>
      )}
      <div>
        <button type="button" className={primaryCreateButtonClass} disabled={busy}
          onClick={() => void run(() => !status ? authService.getTelegramLinkStatus()
            : status.linked ? authService.unlinkTelegram() : authService.createTelegramLinkCode())}>
          {busy ? "Đang xử lý…" : !status ? "Thử lại" : status.linked ? "Gỡ liên kết" : status.pendingCode ? "Tạo lại mã" : "Tạo mã"}
        </button>
      </div>
    </div>
  );
}
