import { useEffect, useRef, useState, type FormEvent } from "react";
import { Check, ExternalLink, LoaderCircle, Mic, RefreshCw, ShieldCheck, Square, Trash2, Upload, UserRound, Volume2, Image } from "lucide-react";
import { ErpModal } from "../../../../../components/common/ErpModal";
import { ConfirmDialog } from "../../../../../components/common/ConfirmDialog";
import { StyledSelect } from "../../../../../components/common/StyledSelect";
import { cn } from "../../../../student-management/lib/utils";
import { HeyGenConsentQrCode } from "./HeyGenConsentQrCode";
import { localizeHeyGenConsentMessage } from "./heygenConsentMessages";
import {
  heygenApi,
  type HeyGenAssetKind,
  type HeyGenAvatarGroup,
  type HeyGenCompanyAsset,
  type HeyGenVoiceStatus,
} from "../../api/heygen";

type ManagerTab = "avatar" | "voice" | "scene";
type CreatedConsent = { url: string; expiresAt: string };
type PendingConsentRequest = { groupId: string; avatarName: string; idempotencyKey: string };

const fieldClass = "h-10 w-full rounded-md border border-outline-variant bg-surface-container-lowest px-3 text-sm text-on-surface focus:border-primary focus:outline-none";
const buttonClass = "inline-flex min-h-10 items-center justify-center gap-2 rounded-md border border-outline-variant bg-surface-container-lowest px-3 text-sm font-medium text-on-surface hover:bg-surface-container-low focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60";
const primaryButtonClass = "inline-flex min-h-10 items-center justify-center gap-2 rounded-md bg-primary px-4 text-sm font-semibold text-on-primary hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60";

function makeIdempotencyKey() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `erp-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function formatBytes(bytes: number) {
  if (!bytes) return "";
  return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function getGroupId(group: any) {
  return String(group?.id || group?.avatar_group_id || group?.group_id || "");
}

function getAvatarId(avatar: any) {
  return String(avatar?.id || avatar?.avatar_id || avatar?.avatarId || "");
}

function normalizeConsentStatus(value: unknown) {
  const status = String(value || "").toLowerCase().replace(/[\s-]+/g, "_");
  if (["approved", "verified", "granted"].includes(status)) return "accepted";
  if (["declined", "denied"].includes(status)) return "rejected";
  return status || "not_submitted";
}

function isConsentUnderReview(group?: HeyGenAvatarGroup) {
  if (!group) return false;
  const consentStatus = normalizeConsentStatus(group.consentStatus);
  if (["accepted", "rejected"].includes(consentStatus)) return false;
  const groupStatus = String(group.status || "").toLowerCase().replace(/[\s-]+/g, "_");
  return ["submitted", "processing", "in_review", "under_review", "reviewing", "verifying", "pending_review"].includes(consentStatus)
    || (consentStatus === "pending" && ["processing", "in_review", "under_review", "reviewing", "verifying"].includes(groupStatus))
    || ["in_review", "under_review", "reviewing", "verifying", "pending_review"].includes(groupStatus);
}

function canCreateAvatarConsent(group?: HeyGenAvatarGroup) {
  if (!group) return false;
  const consentStatus = normalizeConsentStatus(group.consentStatus);
  if (consentStatus === "accepted" || isConsentUnderReview(group)) return false;
  return consentStatus === "pending" || consentStatus === "rejected"
    || String(group.status || "").toLowerCase().replace(/[\s-]+/g, "_") === "pending_consent";
}

function getAvatarConsentFeedback(group?: HeyGenAvatarGroup) {
  if (!group) return "";
  if (isConsentUnderReview(group)) {
    return `HeyGen đã nhận video xác nhận cho avatar “${group.name}” và đang xác minh. ERP sẽ tự cập nhật trạng thái mỗi 30 giây.`;
  }
  const consentStatus = normalizeConsentStatus(group.consentStatus);
  if (consentStatus === "rejected") {
    return "HeyGen chưa chấp nhận video xác nhận. Hãy tạo link mới để người trong video xác thực lại.";
  }
  if (consentStatus === "pending" || String(group.status || "").toLowerCase().replace(/[\s-]+/g, "_") === "pending_consent") {
    return "Avatar này cần người trong video gửi video xác nhận consent qua link hoặc mã QR.";
  }
  return "";
}

function getAvatarConsentErrorMessage(error: unknown) {
  const message = error instanceof Error ? error.message : "Không thể tạo link consent.";
  if (/please follow the consent script and read it clearly|consent validation failed/i.test(message)) {
    return "Video xác nhận chưa được chấp nhận. Vui lòng xác thực lại bằng cách đọc đúng nguyên văn kịch bản, rõ tiếng và giữ khuôn mặt ổn định trong khung hình.";
  }
  if (/avatar group does not contain|does not contain one/i.test(message)) {
    return "Nhóm này chưa có digital twin. Hãy tạo digital twin từ video trong đúng nhóm trước; nếu nhóm chỉ có ảnh hoặc prompt thì bỏ qua consent.";
  }
  return localizeHeyGenConsentMessage(message);
}

function isActiveVoiceState(state: string) {
  return ["active", "ready", "completed", "complete", "success"].includes(state.toLowerCase());
}

function isFailedVoiceState(state: string) {
  return ["failed", "error", "canceled"].includes(state.toLowerCase());
}

function SelectedImagePreviews({ files, label }: { files: File[]; label: string }) {
  const [previews, setPreviews] = useState<Array<{ file: File; url: string }>>([]);

  useEffect(() => {
    const nextPreviews = files.map((file) => ({ file, url: URL.createObjectURL(file) }));
    setPreviews(nextPreviews);
    return () => nextPreviews.forEach(({ url }) => URL.revokeObjectURL(url));
  }, [files]);

  if (files.length === 0) return null;

  return (
    <ul aria-label={label} className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
      {previews.map(({ file, url }, index) => (
        <li key={`${file.name}-${file.lastModified}-${index}`} className="min-w-0 rounded-md border border-outline-variant bg-surface-container-lowest p-1.5">
          <img src={url} alt={`Xem trước ${file.name}`} className="aspect-square w-full rounded object-cover" />
          <span className="mt-1 block truncate text-xs text-on-surface-variant" title={file.name}>{file.name}</span>
        </li>
      ))}
    </ul>
  );
}

export function HeyGenResourceManagerDialog({
  onClose,
  onOpenConsentManager,
  onScenesChanged,
  onAvatarGroupsChanged,
}: {
  onClose: () => void;
  onOpenConsentManager?: () => void;
  onScenesChanged: (assets: HeyGenCompanyAsset[]) => void;
  onAvatarGroupsChanged?: (groups: HeyGenAvatarGroup[]) => void;
}) {
  const [tab, setTab] = useState<ManagerTab>("avatar");
  const [assets, setAssets] = useState<HeyGenCompanyAsset[]>([]);
  const [groups, setGroups] = useState<HeyGenAvatarGroup[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isWorking, setIsWorking] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pendingSceneDelete, setPendingSceneDelete] = useState<HeyGenCompanyAsset | null>(null);
  const [sceneDraftByGroupId, setSceneDraftByGroupId] = useState<Record<string, string>>({});
  const lastConsentRefreshAtRef = useRef(0);

  const [avatarType, setAvatarType] = useState<"photo" | "digital_twin" | "prompt">("photo");
  const [avatarName, setAvatarName] = useState("");
  const [avatarPrompt, setAvatarPrompt] = useState("");
  const [avatarFiles, setAvatarFiles] = useState<File[]>([]);
  const [avatarReferenceFiles, setAvatarReferenceFiles] = useState<File[]>([]);
  const [avatarGroupId, setAvatarGroupId] = useState("");
  const [consent, setConsent] = useState<CreatedConsent | null>(null);
  const [pendingConsentRequest, setPendingConsentRequest] = useState<PendingConsentRequest | null>(null);
  const [deferredConsentGroupId, setDeferredConsentGroupId] = useState("");
  const [consentConfirmationError, setConsentConfirmationError] = useState("");
  const [createdAvatarId, setCreatedAvatarId] = useState("");

  const [voiceMode, setVoiceMode] = useState<"instant" | "professional">("instant");
  const [voiceName, setVoiceName] = useState("");
  const [voiceLanguage, setVoiceLanguage] = useState("");
  const [voiceFiles, setVoiceFiles] = useState<File[]>([]);
  const [isStartingVoiceRecording, setIsStartingVoiceRecording] = useState(false);
  const [isVoiceRecording, setIsVoiceRecording] = useState(false);
  const [voiceRecordingPreviewUrl, setVoiceRecordingPreviewUrl] = useState("");
  const [voiceId, setVoiceId] = useState("");
  const [voiceStatus, setVoiceStatus] = useState<HeyGenVoiceStatus | null>(null);
  const [selectedVoiceAvatarGroupId, setSelectedVoiceAvatarGroupId] = useState("");
  const [pendingVoiceAvatarGroupId, setPendingVoiceAvatarGroupId] = useState("");
  const voiceRecorderRef = useRef<MediaRecorder | null>(null);
  const voiceRecordingStreamRef = useRef<MediaStream | null>(null);
  const voiceRecordingChunksRef = useRef<Blob[]>([]);
  const voiceRecordingPreviewRef = useRef("");
  const voiceRecorderUnmountedRef = useRef(false);

  const sceneAssets = assets.filter((asset) => asset.kind === "scene");
  const avatarGroupsForVoice = groups;
  const pendingVoiceAvatarGroup = groups.find((group) => group.id === pendingVoiceAvatarGroupId);
  const selectedVoiceAvatarGroup = groups.find((group) => group.id === selectedVoiceAvatarGroupId);
  const selectedAvatarGroup = groups.find((group) => group.id === avatarGroupId);
  const selectedGroupHasAcceptedConsent = normalizeConsentStatus(selectedAvatarGroup?.consentStatus) === "accepted";
  const canRequestConsentForSelectedGroup = canCreateAvatarConsent(selectedAvatarGroup);
  const selectedGroupConsentFeedback = getAvatarConsentFeedback(selectedAvatarGroup);

  async function refreshData() {
    setIsLoading(true);
    setError("");
    try {
      const [nextAssets, nextGroups] = await Promise.all([heygenApi.listAssets(), heygenApi.getAvatarGroups()]);
      setAssets(nextAssets);
      onScenesChanged(nextAssets.filter((asset) => asset.kind === "scene"));
      setGroups(nextGroups);
      onAvatarGroupsChanged?.(nextGroups);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Không thể tải dữ liệu HeyGen.");
    } finally {
      setIsLoading(false);
    }
  }

  useEffect(() => {
    void refreshData();
  }, []);

  useEffect(() => {
    voiceRecorderUnmountedRef.current = false;
    return () => {
      voiceRecorderUnmountedRef.current = true;
      const recorder = voiceRecorderRef.current;
      if (recorder && recorder.state !== "inactive") {
        recorder.ondataavailable = null;
        recorder.onstop = null;
        try {
          recorder.stop();
        } catch {
          // The recorder may have stopped between the state check and stop().
        }
      }
      voiceRecordingStreamRef.current?.getTracks().forEach((track) => track.stop());
      if (voiceRecordingPreviewRef.current) URL.revokeObjectURL(voiceRecordingPreviewRef.current);
    };
  }, []);

  useEffect(() => {
    let isRefreshingConsent = false;
    const refreshConsentStatus = async () => {
      if (document.visibilityState !== "visible" || isRefreshingConsent) return;
      if (Date.now() - lastConsentRefreshAtRef.current < 1000) return;
      lastConsentRefreshAtRef.current = Date.now();
      isRefreshingConsent = true;
      try {
        const nextGroups = await heygenApi.getAvatarGroups();
        setGroups(nextGroups);
        onAvatarGroupsChanged?.(nextGroups);
      } catch {
        // Keep the current statuses; the visible refresh action reports errors.
      } finally {
        isRefreshingConsent = false;
      }
    };

    window.addEventListener("focus", refreshConsentStatus);
    window.addEventListener("pageshow", refreshConsentStatus);
    document.addEventListener("visibilitychange", refreshConsentStatus);
    const refreshInterval = window.setInterval(refreshConsentStatus, 30_000);
    return () => {
      window.removeEventListener("focus", refreshConsentStatus);
      window.removeEventListener("pageshow", refreshConsentStatus);
      document.removeEventListener("visibilitychange", refreshConsentStatus);
      window.clearInterval(refreshInterval);
    };
  }, []);

  async function handleCreateAvatar(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    setConsent(null);
    setPendingConsentRequest(null);
    setDeferredConsentGroupId("");
    setConsentConfirmationError("");
    setCreatedAvatarId("");
    setIsWorking(true);
    try {
      if (avatarType === "photo") {
        if (avatarFiles.length === 0) throw new Error("Hãy chọn ít nhất một ảnh để tạo avatar.");

        let targetGroupId = avatarGroupId;
        let createdCount = 0;
        let firstAvatarId = "";
        let failureMessage = "";
        let failedFileName = "";

        for (const [index, file] of avatarFiles.entries()) {
          try {
            const uploaded = await heygenApi.uploadAsset(file, "avatar_photo");
            const result = await heygenApi.createAvatar({
              type: "photo",
              name: avatarName.trim(),
              fileAssetId: uploaded.assetId,
              avatarGroupId: targetGroupId || undefined,
              idempotencyKey: makeIdempotencyKey(),
            });
            createdCount += 1;
            firstAvatarId ||= getAvatarId(result.avatar);
            if (!targetGroupId) targetGroupId = getGroupId(result.group);
            if (index < avatarFiles.length - 1 && !targetGroupId) {
              failedFileName = avatarFiles[index + 1].name;
              failureMessage = "HeyGen chưa trả mã nhóm avatar để gộp các ảnh còn lại vào cùng nhóm.";
              break;
            }
          } catch (photoError) {
            failedFileName = file.name;
            failureMessage = photoError instanceof Error ? photoError.message : "Không thể gửi ảnh lên HeyGen.";
            break;
          }
        }

        if (createdCount > 0) {
          setCreatedAvatarId(firstAvatarId || "submitted");
          heygenApi.clearLibraryCache();
          setNotice(`Đã gửi ${createdCount}/${avatarFiles.length} ảnh thành look cho avatar “${avatarName.trim()}”. HeyGen sẽ xử lý từng look.`);
          await refreshData();
          if (failureMessage) {
            setError(`Đã gửi ${createdCount}/${avatarFiles.length} ảnh. Dừng tại “${failedFileName}”: ${failureMessage}`);
          }
          return;
        }

        throw new Error(failureMessage ? `Không thể xử lý “${failedFileName}”: ${failureMessage}` : "Không thể gửi ảnh lên HeyGen.");
      }

      let fileAssetId: string | undefined;
      let referenceImageAssetIds: string[] | undefined;
      if (avatarType !== "prompt") {
        const avatarFile = avatarFiles[0];
        if (!avatarFile) throw new Error("Hãy chọn video training để tạo digital twin.");
        const kind: HeyGenAssetKind = "avatar_footage";
        const uploaded = await heygenApi.uploadAsset(avatarFile, kind);
        fileAssetId = uploaded.assetId;
      } else if (avatarReferenceFiles.length) {
        if (avatarReferenceFiles.length > 3) throw new Error("Chỉ chọn tối đa 3 ảnh tham chiếu cho avatar tạo từ mô tả.");
        const uploadedReferences = await Promise.all(avatarReferenceFiles.map((file) => heygenApi.uploadAsset(file, "avatar_photo")));
        referenceImageAssetIds = uploadedReferences.map((asset) => asset.assetId);
      }
      const result = await heygenApi.createAvatar({
        type: avatarType,
        name: avatarName.trim(),
        fileAssetId,
        prompt: avatarType === "prompt" ? avatarPrompt.trim() : undefined,
        referenceImageAssetIds,
        avatarGroupId: avatarGroupId || undefined,
        idempotencyKey: makeIdempotencyKey(),
      });
      const nextAvatarId = getAvatarId(result.avatar);
      const groupId = getGroupId(result.group) || (avatarType === "digital_twin" ? avatarGroupId : "");
      const groupConsentAccepted = selectedGroupHasAcceptedConsent || String(result.group?.consent_status || "").toLowerCase() === "accepted";
      setCreatedAvatarId(nextAvatarId);
      heygenApi.clearLibraryCache();
      setNotice(nextAvatarId ? `Đã gửi yêu cầu tạo avatar${result.avatar?.name ? ` “${result.avatar.name}”` : ""}. Avatar sẽ xuất hiện trong thư viện sau khi HeyGen xử lý.` : "Đã gửi yêu cầu tạo avatar. Tải lại thư viện sau ít phút để xem kết quả.");
      if (avatarType === "digital_twin" && groupId && !groupConsentAccepted) {
        setAvatarGroupId(groupId);
        setPendingConsentRequest({ groupId, avatarName: avatarName.trim(), idempotencyKey: makeIdempotencyKey() });
        setNotice("Avatar đã được gửi. Xác nhận để ERP tạo link consent cho người trong video.");
      } else if (avatarType === "digital_twin" && groupId && groupConsentAccepted) {
        setNotice("Digital twin đã được thêm vào nhóm có consent được chấp thuận; không cần tạo link mới.");
      } else if (avatarType === "digital_twin") {
        setNotice("Đã gửi yêu cầu digital twin. HeyGen chưa trả mã nhóm avatar; tải lại danh sách avatar nhóm rồi tạo link consent.");
      }
      await refreshData();
    } catch (createError) {
      const message = createError instanceof Error ? createError.message : "Không thể tạo avatar.";
      setError(avatarType === "digital_twin" ? localizeHeyGenConsentMessage(message) : message);
    } finally {
      setIsWorking(false);
    }
  }

  async function handleCreateConsent() {
    if (!avatarGroupId) return;
    if (!canRequestConsentForSelectedGroup) {
      setError("Nhóm này chưa có digital twin cần xác nhận consent.");
      return;
    }
    setError("");
    setIsWorking(true);
    try {
      const link = await heygenApi.createAvatarConsent(avatarGroupId, makeIdempotencyKey());
      setConsent({ url: link.consentUrl, expiresAt: link.expiresAt });
      setDeferredConsentGroupId("");
      setNotice("Đã tạo link consent. Quét mã QR bằng điện thoại; ERP tự kiểm tra trạng thái mỗi 30 giây.");
      await refreshData();
    } catch (consentError) {
      setError(getAvatarConsentErrorMessage(consentError));
    } finally {
      setIsWorking(false);
    }
  }

  async function handleConfirmCreatedConsent() {
    if (!pendingConsentRequest) return;
    setConsentConfirmationError("");
    setIsWorking(true);
    try {
      const link = await heygenApi.createAvatarConsent(pendingConsentRequest.groupId, pendingConsentRequest.idempotencyKey);
      setConsent({ url: link.consentUrl, expiresAt: link.expiresAt });
      setNotice(`Đã tạo link consent cho avatar “${pendingConsentRequest.avatarName}”. Quét mã QR để gửi video; ERP tự kiểm tra trạng thái mỗi 30 giây.`);
      setDeferredConsentGroupId("");
      setPendingConsentRequest(null);
      await refreshData();
    } catch (consentError) {
      setConsentConfirmationError(getAvatarConsentErrorMessage(consentError));
    } finally {
      setIsWorking(false);
    }
  }

  async function assignVoiceToAvatar(voiceIdToAssign: string, groupId: string) {
    if (!groupId) return;
    const targetGroup = groups.find((group) => group.id === groupId);
    if (!targetGroup) {
      setError("Không tìm thấy avatar cần gắn voice. Hãy tải lại danh sách tài nguyên.");
      return;
    }
    try {
      await heygenApi.setAvatarDefaultVoice(groupId, voiceIdToAssign);
      heygenApi.clearLibraryCache();
      setGroups((current) => current.map((group) => group.id === groupId ? { ...group, defaultVoiceId: voiceIdToAssign } : group));
      onAvatarGroupsChanged?.(groups.map((group) => group.id === groupId ? { ...group, defaultVoiceId: voiceIdToAssign } : group));
      setSelectedVoiceAvatarGroupId("");
      setPendingVoiceAvatarGroupId("");
      setNotice(`Voice “${voiceName.trim()}” đã được gắn làm voice mặc định cho avatar “${targetGroup.name}”${targetGroup.defaultVoiceId ? " (đã thay voice trước đó)" : ""}.`);
    } catch (assignError) {
      const reason = assignError instanceof Error ? ` ${assignError.message}` : "";
      setError(`Voice đã tạo xong nhưng chưa gắn được vào avatar “${targetGroup.name}”.${reason}`);
    }
  }

  function clearVoiceRecordingPreview() {
    if (voiceRecordingPreviewRef.current) URL.revokeObjectURL(voiceRecordingPreviewRef.current);
    voiceRecordingPreviewRef.current = "";
    setVoiceRecordingPreviewUrl("");
  }

  async function startVoiceRecording() {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError("Trình duyệt chưa hỗ trợ thu âm trực tiếp. Hãy dùng HTTPS hoặc tải tệp ghi âm lên.");
      return;
    }
    if (voiceMode === "professional" && voiceFiles.length >= 10) {
      setError("Voice chuyên nghiệp nhận tối đa 10 tệp ghi âm.");
      return;
    }

    setError("");
    setNotice("");
    setIsStartingVoiceRecording(true);
    clearVoiceRecordingPreview();
    const recordingMode = voiceMode;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (voiceRecorderUnmountedRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      voiceRecordingStreamRef.current = stream;
      voiceRecordingChunksRef.current = [];
      const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4;codecs=mp4a.40.2", "audio/mp4"];
      const mimeType = typeof MediaRecorder.isTypeSupported === "function"
        ? candidates.find((candidate) => MediaRecorder.isTypeSupported(candidate))
        : "";
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      voiceRecorderRef.current = recorder;
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) voiceRecordingChunksRef.current.push(event.data);
      };
      recorder.onerror = () => {
        setError("Đã xảy ra lỗi khi thu âm. Vui lòng thử lại hoặc tải tệp ghi âm lên.");
      };
      recorder.onstop = () => {
        voiceRecordingStreamRef.current?.getTracks().forEach((track) => track.stop());
        voiceRecordingStreamRef.current = null;
        voiceRecorderRef.current = null;
        setIsVoiceRecording(false);
        const chunks = voiceRecordingChunksRef.current;
        voiceRecordingChunksRef.current = [];
        if (!chunks.some((chunk) => chunk.size > 0)) {
          setError("Bản ghi chưa có âm thanh. Hãy thử thu lại.");
          return;
        }

        const recordedMimeType = recorder.mimeType || chunks[0]?.type || "audio/webm";
        const uploadMimeType = recordedMimeType.split(";")[0].trim().toLowerCase() || "audio/webm";
        const extension = uploadMimeType === "audio/mp4" ? "m4a" : "webm";
        const file = new File(chunks, `ghi-am-heygen-${Date.now()}.${extension}`, { type: uploadMimeType });
        if (recordingMode === "professional" && voiceFiles.length >= 10) {
          setError("Voice chuyên nghiệp nhận tối đa 10 tệp ghi âm.");
          return;
        }
        setVoiceFiles((current) => recordingMode === "professional" ? [...current, file] : [file]);
        const previewUrl = URL.createObjectURL(file);
        voiceRecordingPreviewRef.current = previewUrl;
        setVoiceRecordingPreviewUrl(previewUrl);
        setNotice("Đã thu âm xong. Nghe thử rồi chọn Tạo voice để tiếp tục.");
      };
      recorder.start();
      setIsVoiceRecording(true);
    } catch (recordingError) {
      voiceRecordingStreamRef.current?.getTracks().forEach((track) => track.stop());
      voiceRecordingStreamRef.current = null;
      const errorName = recordingError instanceof Error ? recordingError.name : "";
      if (!voiceRecorderUnmountedRef.current) {
        setError(errorName === "NotAllowedError" || errorName === "SecurityError"
          ? "Chưa được cấp quyền micro. Hãy cho phép ERP dùng micro trong trình duyệt rồi thử lại."
          : errorName === "NotFoundError"
            ? "Không tìm thấy micro. Hãy kết nối micro hoặc tải tệp ghi âm lên."
            : "Không thể bắt đầu thu âm. Hãy kiểm tra micro hoặc tải tệp ghi âm lên.");
      }
    } finally {
      if (!voiceRecorderUnmountedRef.current) setIsStartingVoiceRecording(false);
    }
  }

  function stopVoiceRecording() {
    const recorder = voiceRecorderRef.current;
    if (!recorder || recorder.state === "inactive") return;
    try {
      recorder.stop();
    } catch {
      setError("Không thể dừng bản ghi. Vui lòng thử lại.");
    }
  }

  async function refreshVoiceStatus(id = voiceId) {
    if (!id) return;
    setError("");
    setIsWorking(true);
    try {
      const next = await heygenApi.getVoiceStatus(id);
      setVoiceStatus(next);
      if (isActiveVoiceState(next.state)) {
        heygenApi.clearLibraryCache();
        if (pendingVoiceAvatarGroupId) {
          await assignVoiceToAvatar(id, pendingVoiceAvatarGroupId);
        } else {
          setNotice("Voice đã sẵn sàng và được thêm vào thư viện HeyGen.");
        }
      } else if (isFailedVoiceState(next.state)) {
        setPendingVoiceAvatarGroupId("");
        setError(next.errorMessage || "HeyGen không thể hoàn tất voice này.");
      }
    } catch (statusError) {
      setError(statusError instanceof Error ? statusError.message : "Không thể lấy trạng thái voice.");
    } finally {
      setIsWorking(false);
    }
  }

  async function handleCreateVoice(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    setVoiceStatus(null);
    setVoiceId("");
    const targetGroupId = selectedVoiceAvatarGroupId;
    setPendingVoiceAvatarGroupId(targetGroupId);
    if (!voiceFiles.length) {
      setError("Hãy chọn tệp ghi âm để tạo voice.");
      return;
    }
    if (voiceMode === "instant" && voiceFiles.length !== 1) {
      setError("Voice tức thì chỉ nhận một tệp ghi âm.");
      return;
    }
    if (voiceMode === "professional" && voiceFiles.length > 10) {
      setError("Voice chuyên nghiệp nhận tối đa 10 tệp ghi âm.");
      return;
    }
    setIsWorking(true);
    try {
      const uploaded = [];
      for (const file of voiceFiles) uploaded.push(await heygenApi.uploadAsset(file, "voice_recording"));
      const created = await heygenApi.createVoice({
        mode: voiceMode,
        name: voiceName.trim(),
        language: voiceLanguage.trim() || undefined,
        audioAssetIds: uploaded.map((asset) => asset.assetId),
        idempotencyKey: makeIdempotencyKey(),
      });
      setVoiceId(created.voiceId);
      setNotice(`Đã gửi yêu cầu tạo voice “${voiceName.trim()}”.`);
      const initialStatus = await heygenApi.getVoiceStatus(created.voiceId);
      setVoiceStatus(initialStatus);
      if (isActiveVoiceState(initialStatus.state)) {
        heygenApi.clearLibraryCache();
        if (targetGroupId) {
          await assignVoiceToAvatar(created.voiceId, targetGroupId);
        } else {
          setNotice("Voice đã sẵn sàng và được thêm vào thư viện HeyGen.");
        }
      } else if (isFailedVoiceState(initialStatus.state)) {
        setPendingVoiceAvatarGroupId("");
        setError(initialStatus.errorMessage || "HeyGen không thể hoàn tất voice này.");
      } else {
        setNotice("HeyGen đang xử lý voice. Dùng “Làm mới trạng thái” để kiểm tra lại.");
      }
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : "Không thể tạo voice.");
    } finally {
      setIsWorking(false);
    }
  }

  async function handleUploadSceneFile(file: File | undefined) {
    if (!file) {
      setError("Hãy chọn ảnh hoặc video làm khung cảnh.");
      return;
    }
    setError("");
    setNotice("");
    setIsWorking(true);
    try {
      await heygenApi.uploadAsset(file, "scene");
      setNotice("Đã lưu khung cảnh cho doanh nghiệp.");
      await refreshData();
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : "Không thể tải khung cảnh lên.");
    } finally {
      setIsWorking(false);
    }
  }

  async function saveAvatarDefaultScene(groupId: string) {
    const group = groups.find((item) => item.id === groupId);
    if (!group) return;
    const sceneAssetId = sceneDraftByGroupId[groupId] ?? group.defaultSceneAssetId ?? "";
    const scene = sceneAssets.find((asset) => asset.assetId === sceneAssetId);
    setError("");
    setNotice("");
    setIsWorking(true);
    try {
      await heygenApi.setAvatarDefaultScene(groupId, sceneAssetId);
      const nextGroups = groups.map((item) => item.id === groupId ? { ...item, defaultSceneAssetId: sceneAssetId } : item);
      setGroups(nextGroups);
      onAvatarGroupsChanged?.(nextGroups);
      setNotice(scene
        ? `Đã đặt “${scene.name}” làm khung cảnh mặc định cho avatar “${group.name}”.`
        : `Đã bỏ khung cảnh mặc định của avatar “${group.name}”.`);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Không thể lưu khung cảnh mặc định cho avatar.");
    } finally {
      setIsWorking(false);
    }
  }

  async function handleDeleteScene() {
    if (!pendingSceneDelete) return;
    const deletedAssetId = pendingSceneDelete.assetId;
    setError("");
    setIsWorking(true);
    try {
      await heygenApi.deleteSceneAsset(deletedAssetId);
      setSceneDraftByGroupId((current) => Object.fromEntries(
        Object.entries(current).map(([groupId, assetId]) => [groupId, assetId === deletedAssetId ? "" : assetId]),
      ));
      setPendingSceneDelete(null);
      await refreshData();
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Không thể xóa khung cảnh.");
    } finally {
      setIsWorking(false);
    }
  }

  return (
    <ErpModal isOpen native onClose={onClose} title="Quản lý tài nguyên HeyGen" maxWidth="max-w-4xl" className="space-y-3 sm:max-h-[94dvh]">
      <div className="flex flex-wrap gap-2">
        <button type="button" aria-pressed={tab === "avatar"} disabled={isVoiceRecording || isStartingVoiceRecording} onClick={() => setTab("avatar")} className={cn(buttonClass, tab === "avatar" && "border-primary text-primary")}><UserRound className="size-4" aria-hidden="true" /> Avatar</button>
        <button type="button" aria-pressed={tab === "voice"} disabled={isVoiceRecording || isStartingVoiceRecording} onClick={() => setTab("voice")} className={cn(buttonClass, tab === "voice" && "border-primary text-primary")}><Volume2 className="size-4" aria-hidden="true" /> Voice</button>
        <button type="button" aria-pressed={tab === "scene"} disabled={isVoiceRecording || isStartingVoiceRecording} onClick={() => setTab("scene")} className={cn(buttonClass, tab === "scene" && "border-primary text-primary")}><Image className="size-4" aria-hidden="true" /> Khung cảnh</button>
        <button type="button" onClick={() => void refreshData()} disabled={isLoading || isWorking || isVoiceRecording || isStartingVoiceRecording} className={`${buttonClass} ml-auto`}><RefreshCw className={`size-4 ${isLoading ? "animate-spin" : ""}`} aria-hidden="true" /> Làm mới</button>
      </div>

      {error && <p id="heygen-resource-error" role="alert" className="rounded-md border border-error/40 bg-error/10 p-3 text-sm text-on-surface">{error}</p>}
      {notice && (
        <div className="space-y-2 rounded-md border border-primary/30 bg-primary/5 p-3 text-sm text-on-surface">
          <p role="status">{notice}</p>
          {deferredConsentGroupId && onOpenConsentManager && (
            <button type="button" className={buttonClass} disabled={isWorking || isLoading} onClick={onOpenConsentManager}>
              <ShieldCheck className="size-4" aria-hidden="true" />
              Mở quản lý consent
            </button>
          )}
        </div>
      )}

      {tab === "avatar" && (
        <form onSubmit={handleCreateAvatar} className="space-y-4" aria-busy={isWorking}>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5 text-sm font-medium text-on-surface">
              <span className="block">Cách tạo avatar</span>
              <StyledSelect
                ariaLabel="Cách tạo avatar"
                className="h-10"
                value={avatarType}
                options={[
                  { value: "photo", label: "Từ ảnh" },
                  { value: "digital_twin", label: "Digital twin từ video" },
                  { value: "prompt", label: "Từ mô tả" },
                ]}
                onChange={(nextValue) => {
                  setAvatarType(nextValue as typeof avatarType);
                  setAvatarFiles([]);
                  setAvatarReferenceFiles([]);
                }}
              />
            </div>
            <label className="space-y-1.5 text-sm font-medium text-on-surface">Tên avatar
              <input className={fieldClass} value={avatarName} onChange={(event) => setAvatarName(event.target.value)} required maxLength={120} />
            </label>
          </div>
          {avatarType === "prompt" ? (
            <div className="space-y-3">
              <label className="block space-y-1.5 text-sm font-medium text-on-surface">Mô tả avatar
                <textarea className="min-h-24 w-full rounded-md border border-outline-variant bg-surface-container-lowest p-3 text-sm text-on-surface focus:border-primary focus:outline-none" value={avatarPrompt} onChange={(event) => setAvatarPrompt(event.target.value)} required maxLength={1000} />
              </label>
              <div className="space-y-1.5">
                <span className="block text-sm font-medium text-on-surface">Ảnh tham chiếu (không bắt buộc)</span>
                <div className="flex flex-wrap items-center gap-2.5">
                  <label className={cn(buttonClass, "cursor-pointer")}>
                    <Upload className="size-4" aria-hidden="true" />
                    <span>Tải lên</span>
                    <input className="sr-only" type="file" accept="image/jpeg,image/png" multiple aria-label="Ảnh tham chiếu (không bắt buộc)" aria-describedby="heygen-avatar-reference-help" onChange={(event) => setAvatarReferenceFiles(Array.from(event.target.files || []))} />
                  </label>
                  {avatarReferenceFiles.length > 0 && (
                    <span role="status" className="truncate text-xs text-on-surface-variant">
                      Đã chọn {avatarReferenceFiles.length} ảnh
                    </span>
                  )}
                </div>
                <span id="heygen-avatar-reference-help" className="block text-xs font-normal text-on-surface-variant">Tối đa 3 ảnh tham chiếu.</span>
              </div>
              <SelectedImagePreviews files={avatarReferenceFiles} label="Ảnh tham chiếu đã chọn" />
            </div>
          ) : (
            <div className="space-y-2">
              <div className="space-y-1.5">
                <span className="block text-sm font-medium text-on-surface">{avatarType === "photo" ? "Ảnh avatar" : "Video training"}</span>
                <div className="flex flex-wrap items-center gap-2.5">
                  <label className={cn(buttonClass, "cursor-pointer")}>
                    <Upload className="size-4" aria-hidden="true" />
                    <span>Tải lên</span>
                    <input className="sr-only" type="file" accept={avatarType === "photo" ? "image/jpeg,image/png" : "video/mp4,video/webm"} multiple={avatarType === "photo"} aria-label={avatarType === "photo" ? "Ảnh avatar" : "Video training"} onChange={(event) => setAvatarFiles(Array.from(event.target.files || []))} aria-describedby="heygen-avatar-upload-help" />
                  </label>
                  {avatarFiles.length > 0 && (
                    <span role="status" className="truncate text-xs text-on-surface-variant">
                      {avatarType === "photo" ? `Đã chọn ${avatarFiles.length} ảnh` : avatarFiles[0].name}
                    </span>
                  )}
                </div>
                <span id="heygen-avatar-upload-help" className="block text-xs font-normal text-on-surface-variant">Tối đa 50 MB mỗi tệp; ảnh tối đa 32 MB. Với Photo Avatar, mỗi ảnh sẽ tạo một look trong cùng nhóm. Tệp được gửi trực tiếp tới HeyGen bằng key của doanh nghiệp.</span>
              </div>
              {avatarType === "photo" && <SelectedImagePreviews files={avatarFiles} label="Ảnh avatar đã chọn" />}
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
            <div className="space-y-1.5 text-sm font-medium text-on-surface">
              <span className="block">Nhóm avatar (không bắt buộc)</span>
              <StyledSelect
                ariaLabel="Nhóm avatar (không bắt buộc)"
                className="h-10"
                value={avatarGroupId}
                options={[
                  { value: "", label: "Tạo nhóm mới" },
                  ...groups.map((group) => ({ value: group.id, label: group.name })),
                ]}
                onChange={setAvatarGroupId}
              />
            </div>
            {canRequestConsentForSelectedGroup && <button type="button" className={buttonClass} disabled={isWorking || isLoading} onClick={() => void handleCreateConsent()}>Tạo link consent</button>}
          </div>
          {selectedGroupHasAcceptedConsent ? (
            <p className="text-xs text-on-surface-variant">Nhóm này đã xác thực consent.</p>
          ) : avatarType === "digital_twin" ? (
            <p className="text-xs text-on-surface-variant">Digital twin tạo từ video cần consent; ERP sẽ hỏi trước khi gửi link xác nhận.</p>
          ) : selectedAvatarGroup && !canRequestConsentForSelectedGroup ? (
            <p className="text-xs text-on-surface-variant">Chỉ digital twin tạo từ video mới cần consent.</p>
          ) : null}
          {selectedGroupConsentFeedback && (
            <div role="status" aria-live="polite" className="rounded-md border border-primary/30 bg-primary/5 p-3 text-sm text-on-surface">
              <p className="text-pretty">{selectedGroupConsentFeedback}</p>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" className={primaryButtonClass} disabled={isWorking || isLoading}><Upload className="size-4" aria-hidden="true" />{isWorking ? "Đang gửi..." : "Tạo avatar"}</button>
            {createdAvatarId && <span className="inline-flex items-center gap-1 text-sm text-on-surface-variant"><Check className="size-4 text-primary" aria-hidden="true" /> Đã gửi yêu cầu</span>}
          </div>
          {consent && (
            <div className="flex flex-col gap-3 rounded-md border border-outline-variant bg-surface-container-low p-3 text-sm sm:flex-row sm:items-center">
              <HeyGenConsentQrCode url={consent.url} />
              <div className="min-w-0 space-y-1">
                <a
                  className="inline-flex items-center gap-1 font-medium text-primary underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                  href={consent.url}
                  target="_blank"
                  rel="noreferrer"
                >
                  Mở trang xác nhận consent <ExternalLink className="size-3.5" aria-hidden="true" />
                </a>
                <p className="break-all text-xs text-on-surface-variant">{consent.url}</p>
                <p className="text-xs text-on-surface-variant">
                  Link hết hạn: {new Date(consent.expiresAt).toLocaleString("vi-VN")}. Sau khi gửi video, ERP tự cập nhật trạng thái mỗi 30 giây.
                </p>
              </div>
            </div>
          )}
        </form>
      )}

      {tab === "voice" && (
        <form onSubmit={handleCreateVoice} className="space-y-3" aria-busy={isWorking}>
          <section aria-labelledby="heygen-voice-avatar-title" className="space-y-2.5 rounded-md border border-outline-variant bg-surface-container-low p-3">
            <div>
              <h3 id="heygen-voice-avatar-title" className="text-sm font-semibold text-on-surface">Avatar và voice mặc định ({avatarGroupsForVoice.length})</h3>
              <p className="mt-0.5 text-pretty text-xs text-on-surface-variant">Chọn avatar để thêm hoặc thay voice mặc định. Có thể bỏ qua nếu chỉ muốn tạo voice riêng.</p>
            </div>
            {isLoading ? (
              <p role="status" className="text-sm text-on-surface-variant">Đang tải danh sách avatar…</p>
            ) : avatarGroupsForVoice.length > 0 ? (
              <ul className="grid max-h-44 gap-2 overflow-y-auto pr-0.5 sm:grid-cols-2 lg:grid-cols-3">
                {avatarGroupsForVoice.map((group) => {
                  const selected = selectedVoiceAvatarGroupId === group.id;
                  return (
                    <li key={group.id}>
                      <button
                        type="button"
                        aria-pressed={selected}
                        disabled={isWorking}
                        onClick={() => setSelectedVoiceAvatarGroupId(selected ? "" : group.id)}
                        className={cn(
                          buttonClass,
                          "min-h-14 w-full justify-start p-2 text-left",
                          selected && "border-primary bg-primary/10",
                        )}
                      >
                        {group.previewImage ? (
                          <img src={group.previewImage} alt="" className="size-10 shrink-0 rounded-md object-cover" />
                        ) : (
                          <span className="flex size-10 shrink-0 items-center justify-center rounded-md bg-surface-container text-on-surface-variant">
                            <UserRound className="size-5" aria-hidden="true" />
                          </span>
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold text-on-surface">{group.name}</span>
                          <span className="block text-xs text-on-surface-variant">{group.defaultVoiceId ? "Đã có voice mặc định · chọn để thay" : "Chưa gắn voice"}</span>
                        </span>
                        {selected && <Check className="size-4 shrink-0 text-primary" aria-hidden="true" />}
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className="space-y-2">
                <p className="text-sm text-on-surface-variant">Chưa có avatar. Hãy tạo avatar trước rồi quay lại để thêm hoặc thay voice.</p>
                <button type="button" className={buttonClass} onClick={() => setTab("avatar")}>Tạo avatar</button>
              </div>
            )}
            {selectedVoiceAvatarGroup && (
              <p className="text-xs text-on-surface-variant">Voice tiếp theo sẽ thành voice mặc định của avatar “{selectedVoiceAvatarGroup.name}” sau khi HeyGen xử lý xong{selectedVoiceAvatarGroup.defaultVoiceId ? ", thay voice hiện tại" : ""}.</p>
            )}
          </section>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5 text-sm font-medium text-on-surface">
              <span className="block">Chế độ tạo</span>
              <StyledSelect
                ariaLabel="Chế độ tạo"
                className="h-10"
                value={voiceMode}
                disabled={isWorking || isVoiceRecording || isStartingVoiceRecording}
                options={[
                  { value: "instant", label: "Voice tức thì" },
                  { value: "professional", label: "Voice chuyên nghiệp" },
                ]}
                onChange={(nextValue) => {
                  setVoiceMode(nextValue as typeof voiceMode);
                  setVoiceFiles([]);
                  clearVoiceRecordingPreview();
                }}
              />
            </div>
            <label className="space-y-1.5 text-sm font-medium text-on-surface">Tên voice
              <input className={fieldClass} value={voiceName} onChange={(event) => setVoiceName(event.target.value)} required maxLength={120} />
            </label>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1.5 text-sm font-medium text-on-surface">Ngôn ngữ (mã tùy chọn)
              <input className={fieldClass} value={voiceLanguage} onChange={(event) => setVoiceLanguage(event.target.value)} placeholder="vi-VN" />
            </label>
            <div className="space-y-1.5">
              <span className="block text-sm font-medium text-on-surface">Tệp ghi âm</span>
              <div className="flex flex-wrap items-center gap-2">
                <label className={cn(buttonClass, "cursor-pointer", (isWorking || isVoiceRecording || isStartingVoiceRecording) && "pointer-events-none opacity-60")}>
                  <Upload className="size-4" aria-hidden="true" />
                  <span>Tải lên</span>
                  <input className="sr-only" type="file" accept="audio/mpeg,audio/wav,audio/mp4,audio/webm,.mp3,.wav,.m4a" multiple={voiceMode === "professional"} aria-label="Tệp ghi âm" disabled={isWorking || isVoiceRecording || isStartingVoiceRecording} onChange={(event) => { setVoiceFiles(Array.from(event.target.files || [])); clearVoiceRecordingPreview(); }} aria-describedby="heygen-voice-recording-help" />
                </label>
                <button
                  type="button"
                  className={isVoiceRecording ? buttonClass : primaryButtonClass}
                  aria-pressed={isVoiceRecording}
                  disabled={isWorking || isLoading || isStartingVoiceRecording || (!isVoiceRecording && voiceMode === "professional" && voiceFiles.length >= 10)}
                  onClick={() => isVoiceRecording ? stopVoiceRecording() : void startVoiceRecording()}
                >
                  {isVoiceRecording ? <Square className="size-4" aria-hidden="true" /> : <Mic className="size-4" aria-hidden="true" />}
                  {isVoiceRecording ? "Dừng thu âm" : isStartingVoiceRecording ? "Đang kết nối micro..." : "Thu âm trực tiếp"}
                </button>
              </div>
            </div>
          </div>
          <p id="heygen-voice-recording-help" className="text-xs text-on-surface-variant">Tải tệp lên hoặc thu âm trực tiếp bằng micro. Voice tức thì nhận một tệp; voice chuyên nghiệp nhận tối đa 10 tệp và thường cần khoảng 20 phút ghi âm sạch. Quyền dùng phụ thuộc gói HeyGen.</p>
          {isVoiceRecording && <p role="status" aria-live="polite" className="text-sm text-on-surface-variant">Đang thu âm qua micro. Chọn “Dừng thu âm” khi đã xong.</p>}
          {voiceFiles.length > 0 && <p role="status" className="text-xs text-on-surface-variant">Đã sẵn sàng {voiceFiles.length} tệp ghi âm.</p>}
          {voiceRecordingPreviewUrl && <audio className="w-full" controls aria-label="Nghe thử bản ghi voice" src={voiceRecordingPreviewUrl}>Trình phát âm thanh không khả dụng.</audio>}
          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" className={primaryButtonClass} disabled={isWorking || isLoading || isVoiceRecording || isStartingVoiceRecording}><Volume2 className="size-4" aria-hidden="true" />{isWorking ? "Đang xử lý..." : "Tạo voice"}</button>
            {voiceId && <button type="button" className={buttonClass} disabled={isWorking} onClick={() => void refreshVoiceStatus()}><RefreshCw className="size-4" aria-hidden="true" /> Làm mới trạng thái</button>}
          </div>
          {voiceStatus && <div className="rounded-md border border-outline-variant bg-surface-container-low p-3 text-sm"><p>Trạng thái: <strong>{voiceStatus.state}</strong></p>{pendingVoiceAvatarGroup && <p className="mt-1 text-on-surface-variant">Khi sẵn sàng, voice sẽ thành voice mặc định của avatar “{pendingVoiceAvatarGroup.name}”{pendingVoiceAvatarGroup.defaultVoiceId ? " và thay voice hiện tại" : ""}.</p>}{voiceStatus.previewAudioUrl && <audio className="mt-2 w-full" controls src={voiceStatus.previewAudioUrl}>Trình phát âm thanh không khả dụng.</audio>}</div>}
          {voiceStatus && isActiveVoiceState(voiceStatus.state) && pendingVoiceAvatarGroupId && (
            <button type="button" className={buttonClass} disabled={isWorking} onClick={() => void assignVoiceToAvatar(voiceId, pendingVoiceAvatarGroupId)}>
              Gắn voice vào avatar
            </button>
          )}
        </form>
      )}

      {tab === "scene" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2" aria-busy={isWorking}>
            <span className="text-sm font-medium text-on-surface">Ảnh hoặc video khung cảnh</span>
            <label className={cn(primaryButtonClass, "cursor-pointer", (isWorking || isLoading) && "pointer-events-none opacity-60")}>
              {isWorking ? <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Upload className="size-4" aria-hidden="true" />}
              <span>{isWorking ? "Đang tải lên..." : "Tải lên"}</span>
              <input
                name="sceneFile"
                className="sr-only"
                type="file"
                accept="image/jpeg,image/png,video/mp4,video/webm"
                aria-label="Ảnh hoặc video khung cảnh"
                disabled={isWorking || isLoading}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file) void handleUploadSceneFile(file);
                }}
              />
            </label>
          </div>
          {groups.length > 0 && (
            <section aria-labelledby="heygen-avatar-default-scenes-title" aria-busy={isWorking} className="space-y-3 rounded-md border border-outline-variant bg-surface-container-low p-3">
              <div>
                <h3 id="heygen-avatar-default-scenes-title" className="text-sm font-semibold text-on-surface">Cảnh mặc định theo avatar</h3>
                <p className="mt-1 text-xs text-on-surface-variant">Cảnh được lưu trong ERP và tự chọn khi tạo video với avatar tương ứng.</p>
              </div>
              {sceneAssets.length === 0 && <p className="text-xs text-on-surface-variant">Tải cảnh lên trước để có thể gán cho avatar.</p>}
              <ul className="space-y-2">
                {groups.map((group) => {
                  const sceneAssetId = sceneDraftByGroupId[group.id] ?? group.defaultSceneAssetId ?? "";
                  const hasChanged = sceneAssetId !== (group.defaultSceneAssetId || "");
                  return (
                    <li key={group.id} className="flex flex-col gap-2 rounded-md border border-outline-variant bg-surface p-3 sm:flex-row sm:items-end">
                      <div className="min-w-0 flex-1 space-y-1.5 text-sm font-medium text-on-surface">
                        <span className="block truncate">Khung cảnh mặc định · {group.name}</span>
                        <StyledSelect
                          ariaLabel={`Khung cảnh mặc định · ${group.name}`}
                          className="h-10"
                          value={sceneAssetId}
                          disabled={isWorking || isLoading}
                          options={[
                            { value: "", label: "Không dùng cảnh mặc định" },
                            ...sceneAssets.map((asset) => ({ value: asset.assetId, label: asset.name })),
                          ]}
                          onChange={(nextValue) => setSceneDraftByGroupId((current) => ({ ...current, [group.id]: nextValue }))}
                        />
                      </div>
                      <button type="button" className={buttonClass} disabled={isWorking || isLoading || !hasChanged} onClick={() => void saveAvatarDefaultScene(group.id)}>
                        Lưu cảnh
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
          {isLoading ? <div role="status" className="flex items-center gap-2 py-4 text-sm text-on-surface-variant"><LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />Đang tải tài nguyên...</div> : sceneAssets.length ? (
            <ul className="divide-y divide-outline-variant rounded-md border border-outline-variant">
              {sceneAssets.map((asset) => <li key={asset.assetId} className="flex items-center gap-3 p-3">
                {asset.url && asset.mimeType.startsWith("image/") ? <img src={asset.url} alt="" className="size-12 rounded-md object-cover" /> : <div className="flex size-12 items-center justify-center rounded-md bg-surface-container text-on-surface-variant"><Image className="size-5" aria-hidden="true" /></div>}
                <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium text-on-surface">{asset.name}</p><p className="text-xs text-on-surface-variant">{asset.mimeType} {formatBytes(asset.sizeBytes)}</p></div>
                <button type="button" aria-label={`Xóa khung cảnh ${asset.name}`} className={cn(buttonClass, "min-h-9 px-2 text-error")} disabled={isWorking} onClick={() => setPendingSceneDelete(asset)}><Trash2 className="size-4" aria-hidden="true" /></button>
              </li>)}
            </ul>
          ) : <p className="rounded-md border border-dashed border-outline-variant p-6 text-center text-sm text-on-surface-variant">Chưa có khung cảnh. Tải ảnh hoặc video lên để dùng khi tạo video.</p>}
        </div>
      )}
      <ConfirmDialog
        appearance="erp"
        native
        icon="question"
        tone="warning"
        isOpen={Boolean(pendingConsentRequest)}
        title="Tạo link consent cho digital twin?"
        description={`Avatar “${pendingConsentRequest?.avatarName || ""}” đã được gửi lên HeyGen. Xác nhận để tạo link consent cho người trong video. Việc tạo link không thay cho bước người đó tự mở link và đồng ý trên HeyGen.`}
        error={consentConfirmationError}
        cancelLabel="Để sau"
        confirmLabel="Tạo link consent"
        isSubmitting={isWorking}
        onClose={() => {
          if (isWorking) return;
          if (pendingConsentRequest) setDeferredConsentGroupId(pendingConsentRequest.groupId);
          setPendingConsentRequest(null);
          setConsentConfirmationError("");
          setNotice(`Avatar “${pendingConsentRequest?.avatarName || ""}” đã được gửi. Bạn có thể tạo link consent sau.`);
        }}
        onConfirm={handleConfirmCreatedConsent}
      />
      <ConfirmDialog
        appearance="erp"
        native
        isOpen={Boolean(pendingSceneDelete)}
        title="Xóa khung cảnh?"
        description={`Khung cảnh “${pendingSceneDelete?.name || ""}” sẽ bị xóa khỏi HeyGen và không thể dùng cho video mới.`}
        confirmLabel="Xóa khung cảnh"
        isSubmitting={isWorking}
        onClose={() => setPendingSceneDelete(null)}
        onConfirm={handleDeleteScene}
      />
    </ErpModal>
  );
}
