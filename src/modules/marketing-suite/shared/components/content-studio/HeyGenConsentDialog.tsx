import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy, ExternalLink, LoaderCircle, RefreshCw, ShieldCheck } from "lucide-react";
import { ErpModal } from "../../../../../components/common/ErpModal";
import { heygenApi, type HeyGenAvatarConsentLink, type HeyGenAvatarGroup } from "../../api/heygen";
import { cn } from "../../../../student-management/lib/utils";
import { HeyGenConsentQrCode } from "./HeyGenConsentQrCode";
import { localizeHeyGenConsentMessage } from "./heygenConsentMessages";

function isDigitalTwinGroup(group: HeyGenAvatarGroup) {
  const consentStatus = getConsentStatus(group);
  const groupStatus = String(group.status || "").toLowerCase().replace(/[\s-]+/g, "_");
  return Boolean(group.hasDigitalTwin)
    || ["pending_consent", "in_review", "under_review", "reviewing", "verifying", "pending_review"].includes(groupStatus)
    || ["accepted", "pending", "submitted", "processing", "in_review", "under_review", "reviewing", "verifying", "pending_review", "rejected"].includes(consentStatus);
}

function getConsentStatus(group: HeyGenAvatarGroup) {
  const status = String(group.consentStatus || "").toLowerCase().replace(/[\s-]+/g, "_");
  if (["approved", "verified", "granted"].includes(status)) return "accepted";
  if (["declined", "denied"].includes(status)) return "rejected";
  return status || "not_submitted";
}

function isConsentUnderReview(group: HeyGenAvatarGroup) {
  const consentStatus = getConsentStatus(group);
  if (["accepted", "rejected"].includes(consentStatus)) return false;
  const groupStatus = String(group.status || "").toLowerCase().replace(/[\s-]+/g, "_");
  return ["submitted", "processing", "in_review", "under_review", "reviewing", "verifying", "pending_review"].includes(consentStatus)
    || (consentStatus === "pending" && ["processing", "in_review", "under_review", "reviewing", "verifying"].includes(groupStatus))
    || ["in_review", "under_review", "reviewing", "verifying"].includes(groupStatus);
}

function needsConsentVerification(group: HeyGenAvatarGroup) {
  return isDigitalTwinGroup(group) && getConsentStatus(group) !== "accepted";
}

function getConsentLabel(group: HeyGenAvatarGroup) {
  if (isConsentUnderReview(group)) return "HeyGen đang xác minh";
  const status = getConsentStatus(group);
  switch (status) {
    case "accepted": return "Đã xác thực";
    case "submitted":
    case "in_review":
    case "under_review":
    case "reviewing":
    case "verifying":
    case "pending_review": return "HeyGen đang xác minh";
    case "pending": return isConsentUnderReview(group) ? "HeyGen đang xác minh" : "Chờ người trong video xác nhận";
    case "rejected": return "Cần xác thực lại";
    case "not_submitted": return isDigitalTwinGroup(group) ? "Chưa xác thực" : "Chưa tạo link";
    default: return isDigitalTwinGroup(group) ? "Chưa xác thực" : "Chưa rõ trạng thái";
  }
}

function getConsentErrorMessage(message: string) {
  return localizeHeyGenConsentMessage(message);
}

function getGroupStatusLabel(status: string) {
  switch (status.toLowerCase().replace(/[\s-]+/g, "_")) {
    case "completed": return "Sẵn sàng";
    case "processing":
    case "pending": return "Đang xử lý tại HeyGen";
    case "pending_consent": return "Chờ consent";
    case "in_review":
    case "under_review":
    case "reviewing":
    case "verifying": return "HeyGen đang xác minh";
    case "failed": return "Tạo avatar lỗi";
    default: return "Chưa rõ trạng thái";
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
  const isRefreshingRef = useRef(false);
  const lastSilentRefreshAtRef = useRef(0);

  const selectedGroup = useMemo(
    () => groups.find((group) => group.id === selectedGroupId) || null,
    [groups, selectedGroupId],
  );
  const digitalTwinGroups = groups.filter(isDigitalTwinGroup);
  const unverifiedGroups = digitalTwinGroups.filter(needsConsentVerification);
  const verifiedGroups = digitalTwinGroups.filter((group) => !needsConsentVerification(group));
  const reviewingGroups = digitalTwinGroups.filter(isConsentUnderReview);
  const processingGroups = digitalTwinGroups.filter((group) =>
    !isConsentUnderReview(group) && ["processing", "pending"].includes(String(group.status || "").toLowerCase()),
  );
  const consentGroupSections = [
    { title: "Chưa xác thực", groups: unverifiedGroups },
    { title: "Đã xác thực", groups: verifiedGroups },
  ].filter((section) => section.groups.length > 0);

  const loadGroups = useCallback(async (silent = false) => {
    if (isRefreshingRef.current) return;
    if (silent && Date.now() - lastSilentRefreshAtRef.current < 1000) return;
    if (silent) lastSilentRefreshAtRef.current = Date.now();
    isRefreshingRef.current = true;
    if (!silent) setIsLoading(true);
    setLoadError("");
    try {
      const result = await heygenApi.getAvatarGroups();
      setGroups(result);
      const consentGroups = result.filter(isDigitalTwinGroup);
      const firstActionableGroup = consentGroups.find(needsConsentVerification) || consentGroups[0];
      setSelectedGroupId((current) => consentGroups.some((group) => group.id === current) ? current : firstActionableGroup?.id || "");
    } catch (error) {
      setLoadError(localizeHeyGenConsentMessage(error instanceof Error ? error.message : ""));
    } finally {
      if (!silent) setIsLoading(false);
      isRefreshingRef.current = false;
    }
  }, []);

  useEffect(() => {
    void loadGroups();
  }, [loadGroups]);

  useEffect(() => {
    const refreshWhenReturning = () => {
      if (document.visibilityState === "visible") void loadGroups(true);
    };
    window.addEventListener("focus", refreshWhenReturning);
    window.addEventListener("pageshow", refreshWhenReturning);
    document.addEventListener("visibilitychange", refreshWhenReturning);
    const refreshInterval = window.setInterval(refreshWhenReturning, 30_000);
    return () => {
      window.removeEventListener("focus", refreshWhenReturning);
      window.removeEventListener("pageshow", refreshWhenReturning);
      document.removeEventListener("visibilitychange", refreshWhenReturning);
      window.clearInterval(refreshInterval);
    };
  }, [loadGroups]);

  const handleSelectGroup = (groupId: string) => {
    setSelectedGroupId(groupId);
    setConsentLink(null);
    setRequestKey("");
    setRequestError("");
    setCopyMessage("");
  };

  const handleCreateConsentLink = async () => {
    if (!selectedGroupId || (selectedGroup && getConsentStatus(selectedGroup) === "accepted")) return;
    const key = requestKey || crypto.randomUUID();
    setRequestKey(key);
    setRequestError("");
    setCopyMessage("");
    setIsCreating(true);
    try {
      const result = await heygenApi.createAvatarConsent(selectedGroupId, key);
      setConsentLink(result);
      setRequestKey("");
      await loadGroups(true);
    } catch (error) {
      setRequestError(localizeHeyGenConsentMessage(error instanceof Error ? error.message : ""));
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
      title="Quản lý consent avatar"
      onClose={onClose}
      closeDisabled={isCreating}
      maxWidth="max-w-2xl"
    >
      <div className="space-y-4">
        <div className="flex gap-3 rounded-lg border border-outline-variant bg-surface-container-low p-3">
          <ShieldCheck className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true" />
          <p className="text-pretty text-sm leading-5 text-on-surface-variant">
            Xem trạng thái consent của từng nhóm avatar tại đây. Nếu xác minh bằng điện thoại, ERP tự kiểm tra trạng thái mỗi 30 giây; bạn cũng có thể bấm Làm mới. Link hết hạn sau 24 giờ.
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
        ) : digitalTwinGroups.length === 0 ? (
          <div className="rounded-lg border border-outline-variant bg-surface-container-low p-4 text-sm text-on-surface-variant">
            <p className="text-pretty">Chưa có digital twin cần xác thực. Avatar tạo từ ảnh không cần consent.</p>
          </div>
        ) : (
          <div className="space-y-4">
            {reviewingGroups.length > 0 && (
              <div role="status" aria-live="polite" className="rounded-lg border border-primary/30 bg-primary/5 p-3 text-sm text-on-surface">
                <p className="text-balance font-semibold">HeyGen đang xác minh video consent</p>
                <p className="mt-1 text-pretty text-on-surface-variant">
                  HeyGen đã nhận video xác nhận cho {reviewingGroups.map((group) => group.name).join(", ")}. Không cần tạo link mới; ERP sẽ tự cập nhật khi có kết quả.
                </p>
              </div>
            )}
            {processingGroups.length > 0 && (
              <div role="status" aria-live="polite" className="rounded-lg border border-outline-variant bg-surface-container-low p-3 text-sm text-on-surface">
                <p className="text-balance font-semibold">HeyGen đang xử lý avatar</p>
                <p className="mt-1 text-pretty text-on-surface-variant">
                  Trạng thái của {processingGroups.map((group) => group.name).join(", ")} sẽ tự cập nhật tại đây khi HeyGen xử lý xong.
                </p>
              </div>
            )}
            <div className="max-h-64 space-y-4 overflow-y-auto pr-1">
              {consentGroupSections.map((section) => (
                <section key={section.title} aria-labelledby={`heygen-consent-${section.title === "Chưa xác thực" ? "unverified" : "verified"}`}>
                  <h3 id={`heygen-consent-${section.title === "Chưa xác thực" ? "unverified" : "verified"}`} className="mb-2 text-sm font-semibold text-on-surface">
                    {section.title} ({section.groups.length})
                  </h3>
                  <ul className="space-y-2">
                    {section.groups.map((group) => {
                      const selected = group.id === selectedGroupId;
                      const needsVerification = needsConsentVerification(group);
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
                              <span className="mt-0.5 block text-xs text-on-surface-variant">{getGroupStatusLabel(group.status)}</span>
                            </span>
                            <span className={cn(
                              "shrink-0 rounded-full border px-2 py-1 text-xs font-medium",
                              needsVerification ? "border-error/30 bg-error-container text-on-error-container" : "border-primary/30 bg-primary/5 text-on-surface",
                            )}>
                              {getConsentLabel(group)}
                            </span>
                            {selected && <Check className="size-4 shrink-0 text-primary" aria-hidden="true" />}
                          </button>
                          {group.errorMessage && (
                            <p className="mt-1 pl-3 text-xs text-error">{getConsentErrorMessage(group.errorMessage)}</p>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
            </div>
          </div>
        )}

        {requestError && <p role="alert" className="rounded-lg border border-error/30 bg-error-container p-3 text-sm text-on-error-container">{requestError}</p>}

        {consentLink && (
          <div className="space-y-3 rounded-lg border border-outline-variant bg-surface-container-low p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold text-on-surface">Link consent đã sẵn sàng</p>
              <p className="text-xs tabular-nums text-on-surface-variant">Hết hạn: {expiryLabel}</p>
            </div>
            <div className="grid gap-3 sm:grid-cols-[14rem_minmax(0,1fr)] sm:items-center">
              <HeyGenConsentQrCode url={consentLink.consentUrl} />
              <div className="min-w-0 space-y-3">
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
            </div>
          </div>
        )}

        <div className="flex flex-wrap justify-end gap-2 border-t border-outline-variant pt-3">
          <button type="button" onClick={() => void loadGroups()} disabled={isLoading || isCreating} className="inline-flex min-h-10 items-center gap-2 rounded-full border border-outline-variant bg-surface-container-lowest px-4 text-sm font-medium text-on-surface hover:bg-surface-container-low disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
            <RefreshCw className="size-4" aria-hidden="true" />
            Làm mới
          </button>
          <button type="button" onClick={() => void handleCreateConsentLink()} disabled={!selectedGroup || isLoading || isCreating || getConsentStatus(selectedGroup) === "accepted" || isConsentUnderReview(selectedGroup)} className="inline-flex min-h-10 items-center gap-2 rounded-full bg-primary px-4 text-sm font-semibold text-on-primary hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
            {isCreating ? <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <ShieldCheck className="size-4" aria-hidden="true" />}
            {isCreating ? "Đang tạo link…" : "Tạo link consent"}
          </button>
        </div>
      </div>
    </ErpModal>
  );
}
