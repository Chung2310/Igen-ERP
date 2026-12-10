import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Copy, ExternalLink, LoaderCircle, RefreshCw, ShieldCheck } from "lucide-react";
import { ErpModal } from "../../../../../components/common/ErpModal";
import { heygenApi, type HeyGenAvatarConsentLink, type HeyGenAvatarGroup } from "../../api/heygen";
import { cn } from "../../../../student-management/lib/utils";

function getConsentLabel(status: string) {
  switch (status.toLowerCase()) {
    case "accepted": return "Đã đồng ý";
    case "pending":
    case "submitted":
    case "in_review": return "Đang xác minh";
    case "rejected": return "Cần gửi lại";
    case "not_submitted": return "Chưa gửi";
    default: return status || "Chưa rõ trạng thái";
  }
}

function getGroupStatusLabel(status: string) {
  switch (status.toLowerCase()) {
    case "completed": return "Sẵn sàng";
    case "processing":
    case "pending": return "Đang tạo avatar";
    case "failed": return "Tạo avatar lỗi";
    default: return status || "Chưa rõ";
  }
}

export function HeyGenConsentDialog({ onClose, onSetupAvatar }: { onClose: () => void; onSetupAvatar: () => void }) {
  const [groups, setGroups] = useState<HeyGenAvatarGroup[]>([]);
  const [selectedGroupId, setSelectedGroupId] = useState("");
  const [consentLink, setConsentLink] = useState<HeyGenAvatarConsentLink | null>(null);
  const [requestKey, setRequestKey] = useState("");
  const [loadError, setLoadError] = useState("");
  const [requestError, setRequestError] = useState("");
  const [copyMessage, setCopyMessage] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isCreating, setIsCreating] = useState(false);

  const selectedGroup = useMemo(
    () => groups.find((group) => group.id === selectedGroupId) || null,
    [groups, selectedGroupId],
  );

  const loadGroups = useCallback(async () => {
    setIsLoading(true);
    setLoadError("");
    try {
      const result = await heygenApi.getAvatarGroups();
      setGroups(result);
      setSelectedGroupId((current) => result.some((group) => group.id === current) ? current : result[0]?.id || "");
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Không thể lấy danh sách avatar.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadGroups();
  }, [loadGroups]);

  const handleSelectGroup = (groupId: string) => {
    setSelectedGroupId(groupId);
    setConsentLink(null);
    setRequestKey("");
    setRequestError("");
    setCopyMessage("");
  };

  const handleCreateConsentLink = async () => {
    if (!selectedGroupId || selectedGroup?.consentStatus.toLowerCase() === "accepted") return;
    const key = requestKey || crypto.randomUUID();
    setRequestKey(key);
    setRequestError("");
    setCopyMessage("");
    setIsCreating(true);
    try {
      const result = await heygenApi.createAvatarConsent(selectedGroupId, key);
      setConsentLink(result);
      setRequestKey("");
    } catch (error) {
      setRequestError(error instanceof Error ? error.message : "Không thể tạo link consent.");
    } finally {
      setIsCreating(false);
    }
  };

  const handleCopyLink = async () => {
    if (!consentLink) return;
    try {
      await navigator.clipboard.writeText(consentLink.consentUrl);
      setCopyMessage("Đã sao chép link consent.");
    } catch {
      setCopyMessage("Không thể sao chép tự động. Hãy mở link để sao chép từ thanh địa chỉ.");
    }
  };

  const expiryLabel = consentLink
    ? new Intl.DateTimeFormat("vi-VN", {
      dateStyle: "short",
      timeStyle: "short",
      timeZone: "Asia/Ho_Chi_Minh",
    }).format(new Date(consentLink.expiresAt))
    : "";

  return (
    <ErpModal
      isOpen
      native
      title="Avatar Consent"
      onClose={onClose}
      closeDisabled={isCreating}
      maxWidth="max-w-2xl"
    >
      <div className="space-y-4">
        <div className="flex gap-3 rounded-lg border border-outline-variant bg-surface-container-low p-3">
          <ShieldCheck className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true" />
          <p className="text-pretty text-sm leading-5 text-on-surface-variant">
            Chọn avatar riêng của doanh nghiệp để tạo link xác nhận. Người trong video mở link và đồng ý trên trang HeyGen; link dùng một lần và hết hạn sau 24 giờ.
          </p>
        </div>

        {isLoading ? (
          <p role="status" aria-busy="true" className="flex items-center gap-2 py-5 text-sm text-on-surface-variant">
            <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
            Đang tải danh sách avatar…
          </p>
        ) : loadError ? (
          <div role="alert" className="space-y-3 rounded-lg border border-error/30 bg-error-container p-3 text-sm text-on-error-container">
            <p>{loadError}</p>
            <button type="button" onClick={() => void loadGroups()} className="inline-flex min-h-9 items-center gap-2 rounded-full border border-outline-variant bg-surface-container-lowest px-3 font-medium text-on-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
              <RefreshCw className="size-4" aria-hidden="true" />
              Tải lại danh sách
            </button>
          </div>
        ) : groups.length === 0 ? (
          <div className="space-y-3 rounded-lg border border-outline-variant bg-surface-container-low p-4 text-sm text-on-surface-variant">
            <p className="text-pretty">Chưa có avatar riêng trong tài khoản HeyGen của doanh nghiệp. Cần có avatar group trước khi gửi yêu cầu consent.</p>
            <button type="button" onClick={onSetupAvatar} className="inline-flex min-h-9 items-center gap-2 rounded-full bg-primary px-3 font-semibold text-on-primary hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
              <ShieldCheck className="size-4" aria-hidden="true" />
              Đăng ký setup avatar
            </button>
          </div>
        ) : (
          <ul aria-label="Avatar riêng của doanh nghiệp" className="max-h-64 space-y-2 overflow-y-auto pr-1">
            {groups.map((group) => {
              const selected = group.id === selectedGroupId;
              return (
                <li key={group.id}>
                  <button
                    type="button"
                    aria-pressed={selected}
                    onClick={() => handleSelectGroup(group.id)}
                    className={cn(
                      "flex min-h-16 w-full items-center gap-3 rounded-lg border p-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                      selected ? "border-primary bg-primary/10" : "border-outline-variant bg-surface-container-lowest hover:bg-surface-container-low",
                    )}
                  >
                    {group.previewImage ? (
                      <img src={group.previewImage} alt="" className="size-10 shrink-0 rounded-md object-cover" />
                    ) : (
                      <span className="flex size-10 shrink-0 items-center justify-center rounded-md bg-surface-container text-on-surface-variant">
                        <ShieldCheck className="size-5" aria-hidden="true" />
                      </span>
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-on-surface">{group.name}</span>
                      <span className="mt-0.5 block text-xs text-on-surface-variant">
                        {getGroupStatusLabel(group.status)} · Consent: {getConsentLabel(group.consentStatus)}
                      </span>
                      {group.errorMessage && group.status.toLowerCase() === "failed" && (
                        <span className="mt-1 block text-xs text-error">{group.errorMessage}</span>
                      )}
                    </span>
                    {selected && <Check className="size-4 shrink-0 text-primary" aria-hidden="true" />}
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        {selectedGroup?.consentStatus.toLowerCase() === "accepted" && (
          <p role="status" className="rounded-lg border border-outline-variant bg-surface-container-low p-3 text-sm text-on-surface-variant">
            Avatar này đã được xác nhận consent.
          </p>
        )}

        {requestError && <p role="alert" className="rounded-lg border border-error/30 bg-error-container p-3 text-sm text-on-error-container">{requestError}</p>}

        {consentLink && (
          <div className="space-y-3 rounded-lg border border-outline-variant bg-surface-container-low p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold text-on-surface">Link consent đã sẵn sàng</p>
              <p className="text-xs tabular-nums text-on-surface-variant">Hết hạn: {expiryLabel}</p>
            </div>
            <a href={consentLink.consentUrl} target="_blank" rel="noopener noreferrer" className="block break-all text-sm text-primary underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
              {consentLink.consentUrl}
            </a>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => void handleCopyLink()} className="inline-flex min-h-9 items-center gap-2 rounded-full border border-outline-variant bg-surface-container-lowest px-3 text-sm font-medium text-on-surface hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
                <Copy className="size-4" aria-hidden="true" />
                Sao chép link
              </button>
              <a href={consentLink.consentUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-9 items-center gap-2 rounded-full bg-primary px-3 text-sm font-semibold text-on-primary hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
                <ExternalLink className="size-4" aria-hidden="true" />
                Mở trang xác nhận
              </a>
            </div>
            {copyMessage && <p role="status" aria-live="polite" className="text-xs text-on-surface-variant">{copyMessage}</p>}
          </div>
        )}

        <div className="flex flex-wrap justify-end gap-2 border-t border-outline-variant pt-3">
          <button type="button" onClick={() => void loadGroups()} disabled={isLoading || isCreating} className="inline-flex min-h-10 items-center gap-2 rounded-full border border-outline-variant bg-surface-container-lowest px-4 text-sm font-medium text-on-surface hover:bg-surface-container-low disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
            <RefreshCw className="size-4" aria-hidden="true" />
            Làm mới
          </button>
          <button type="button" onClick={() => void handleCreateConsentLink()} disabled={!selectedGroup || isLoading || isCreating || selectedGroup.consentStatus.toLowerCase() === "accepted"} className="inline-flex min-h-10 items-center gap-2 rounded-full bg-primary px-4 text-sm font-semibold text-on-primary hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
            {isCreating ? <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <ShieldCheck className="size-4" aria-hidden="true" />}
            {isCreating ? "Đang tạo link…" : "Tạo link consent"}
          </button>
        </div>
      </div>
    </ErpModal>
  );
}
