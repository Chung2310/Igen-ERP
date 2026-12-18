import { MarketingDialog } from "../../../shared/components/common/MarketingDialog";
import React, { useEffect, useState } from "react";
import {
  AlertTriangle, CheckCircle2, Info, Loader2, MessageSquare,
  Music, Repeat, Scissors, ShieldCheck, Tag, X,
} from "lucide-react";
import { ContentApprovalCard } from "../../../shared/types/index";
import { extractDraftContent } from "../../services/marketingService";
import {
  socialIntegrationService,
  type TikTokCreatorInfo,
  type TikTokPrivacyLevel,
} from "../../../shared/services/socialIntegrationService";

interface TikTokPublishModalProps {
  isOpen: boolean;
  onClose: () => void;
  card: ContentApprovalCard | null;
  tiktokAccount: { isConnected?: boolean; integrationId?: string; source?: "personal" | "company" } | null;
  onConfirmPublish: (params: {
    caption: string;
    privacyLevel: TikTokPrivacyLevel;
    allowComment: boolean;
    allowDuet: boolean;
    allowStitch: boolean;
    brandContentToggle: boolean;
    brandContent: boolean;
    brandOrganic: boolean;
    isAigc: boolean;
    videoDurationSeconds: number;
    consentAccepted: boolean;
  }) => Promise<void>;
  isPublishing: boolean;
}

const PRIVACY_LABELS: Record<TikTokPrivacyLevel, string> = {
  PUBLIC_TO_EVERYONE: "Công khai / Public to everyone",
  MUTUAL_FOLLOW_FRIENDS: "Bạn bè / Friends",
  FOLLOWER_OF_CREATOR: "Người theo dõi / Followers",
  SELF_ONLY: "Chỉ mình tôi / Only me (Private)",
};

type TikTokPublishPreset = {
  allowComment?: boolean;
  allowDuet?: boolean;
  allowStitch?: boolean;
  brandContentToggle?: boolean;
  brandContent?: boolean;
  brandOrganic?: boolean;
  isAigc?: boolean;
};

const getPreferenceKey = (integrationId?: string) => `tiktok-publish-preset:${integrationId || "default"}`;

export default function TikTokPublishModal({
  isOpen, onClose, card, tiktokAccount, onConfirmPublish, isPublishing,
}: TikTokPublishModalProps) {
  const [creatorInfo, setCreatorInfo] = useState<TikTokCreatorInfo | null>(null);
  const [creatorError, setCreatorError] = useState("");
  const [loadingCreator, setLoadingCreator] = useState(false);
  const [reloadCreatorKey, setReloadCreatorKey] = useState(0);
  const [caption, setCaption] = useState("");
  const [privacyLevel, setPrivacyLevel] = useState<TikTokPrivacyLevel | "">("");
  const [allowComment, setAllowComment] = useState(false);
  const [allowDuet, setAllowDuet] = useState(false);
  const [allowStitch, setAllowStitch] = useState(false);
  const [brandContentToggle, setBrandContentToggle] = useState(false);
  const [brandContent, setBrandContent] = useState(false);
  const [brandOrganic, setBrandOrganic] = useState(false);
  const [isAigc, setIsAigc] = useState(false);
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [videoDurationSeconds, setVideoDurationSeconds] = useState<number | null>(null);
  const [videoMetadataError, setVideoMetadataError] = useState("");
  const activeCardId = card?.id || "";
  const initialCaption = card ? extractDraftContent(card.bodyText || card.title || "") : "";

  useEffect(() => {
    if (!isOpen || !activeCardId) return;
    let preset: TikTokPublishPreset = {};
    try {
      const saved = window.localStorage.getItem(getPreferenceKey(tiktokAccount?.integrationId));
      preset = saved ? JSON.parse(saved) as TikTokPublishPreset : {};
    } catch {
      preset = {};
    }

    // eslint-disable-next-line react-hooks/set-state-in-effect -- Reset the legacy approval form, media validation and consent for the newly opened post/account.
    setCaption(initialCaption);
    setPrivacyLevel("");
    setAllowComment(Boolean(preset.allowComment));
    setAllowDuet(Boolean(preset.allowDuet));
    setAllowStitch(Boolean(preset.allowStitch));
    setBrandContentToggle(Boolean(preset.brandContentToggle));
    setBrandContent(Boolean(preset.brandContent));
    setBrandOrganic(Boolean(preset.brandOrganic));
    setIsAigc(Boolean(preset.isAigc));
    setConsentAccepted(false);
    setVideoDurationSeconds(null);
    setVideoMetadataError("");
  }, [isOpen, activeCardId, initialCaption, tiktokAccount?.integrationId]);

  useEffect(() => {
    if (!isOpen || !activeCardId) return;
    let cancelled = false;
    setCreatorInfo(null);
    setCreatorError("");
    setLoadingCreator(true);

    socialIntegrationService.getTikTokCreatorInfo(tiktokAccount?.integrationId)
      .then((info) => {
        if (cancelled) return;
        if (!info.creatorNickname || !info.maxVideoPostDurationSec || info.privacyLevelOptions.length === 0) {
          throw new Error("TikTok chưa trả đủ thông tin để đăng video. Vui lòng thử lại.");
        }
        if (info.commentDisabled) setAllowComment(false);
        if (info.duetDisabled) setAllowDuet(false);
        if (info.stitchDisabled) setAllowStitch(false);
        setCreatorInfo(info);
      })
      .catch((error: unknown) => {
        if (!cancelled) setCreatorError(error instanceof Error ? error.message : "Không thể tải creator info từ TikTok.");
      })
      .finally(() => {
        if (!cancelled) setLoadingCreator(false);
      });

    return () => { cancelled = true; };
  }, [isOpen, activeCardId, tiktokAccount?.integrationId, reloadCreatorKey]);

  if (!isOpen || !card) return null;

  const maxDuration = creatorInfo?.maxVideoPostDurationSec || 0;
  const captionTooLong = caption.length > 2200;
  const durationTooLong = videoDurationSeconds !== null && maxDuration > 0 && videoDurationSeconds > maxDuration;
  const commercialSelectionMissing = brandContentToggle && !brandContent && !brandOrganic;
  const brandedPrivate = brandContent && privacyLevel === "SELF_ONLY";
  const commercialLabel = brandContent
    ? "Your video will be labeled as 'Paid partnership'"
    : brandOrganic
      ? "Your video will be labeled as 'Promotional content'"
      : "";
  const canPublish = Boolean(
    creatorInfo && privacyLevel && creatorInfo.privacyLevelOptions.includes(privacyLevel) && consentAccepted && videoDurationSeconds && !videoMetadataError &&
    !captionTooLong && !durationTooLong && !commercialSelectionMissing && !brandedPrivate && !isPublishing
  );

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!canPublish || !privacyLevel || videoDurationSeconds === null) return;
    const publishOptions = {
      caption, privacyLevel, allowComment, allowDuet, allowStitch, brandContentToggle,
      brandContent, brandOrganic, isAigc, videoDurationSeconds,
      consentAccepted: true,
    };
    window.localStorage.setItem(getPreferenceKey(tiktokAccount?.integrationId), JSON.stringify({
      allowComment,
      allowDuet,
      allowStitch,
      brandContentToggle,
      brandContent,
      brandOrganic,
      isAigc,
    }));
    await onConfirmPublish(publishOptions);
  };

  const toggleCommercialDisclosure = (enabled: boolean) => {
    setBrandContentToggle(enabled);
    if (!enabled) {
      setBrandContent(false);
      setBrandOrganic(false);
    }
  };

  const setBrandedContent = (enabled: boolean) => {
    setBrandContent(enabled);
  };

  return (
    <MarketingDialog open labelledBy="tiktok-publish-title" onClose={() => { if (!isPublishing) onClose(); }} className="p-2 sm:p-4">
      <div className="flex max-h-full [&_button:focus-visible]:outline-2 [&_button:focus-visible]:outline-primary w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-outline-variant bg-surface-container-lowest text-on-surface shadow-2xl">
        <div className="flex shrink-0 items-center justify-between border-b border-outline-variant bg-surface-container-lowest px-6 py-4">
          <div>
            <div className="flex items-center gap-2">
              <h3 id="tiktok-publish-title" className="text-base font-extrabold">Share to TikTok</h3>
            </div>
            <p className="mt-1 text-xs text-on-surface-variant">Kiểm tra tài khoản và xác nhận trước khi gửi video.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Đóng cửa sổ đăng TikTok" disabled={isPublishing} className="rounded-xl bg-surface-container p-2 text-on-surface-variant hover:text-on-surface disabled:opacity-50"><X className="h-5 w-5" /></button>
        </div>

        <form onSubmit={handleSubmit} className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4 sm:p-6">
          {loadingCreator ? (
            <div role="status" className="flex items-center gap-3 rounded-2xl border border-primary/20 bg-primary/10 p-4 text-sm text-primary"><Loader2 className="h-5 w-5 animate-spin" />Đang lấy quyền đăng mới nhất từ TikTok...</div>
          ) : creatorError ? (
            <div role="alert" className="rounded-2xl border border-error/30 bg-error/10 p-4 text-sm text-error">
              <div className="flex items-start gap-2"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /><span>{creatorError}</span></div>
              <button type="button" onClick={() => setReloadCreatorKey((value) => value + 1)} className="mt-3 rounded-lg bg-error/20 px-3 py-1.5 text-xs font-bold hover:bg-error/30">Thử lại</button>
            </div>
          ) : creatorInfo ? (
            <div className="flex items-center gap-3 rounded-2xl border border-outline-variant bg-surface-container-lowest p-4">
              {creatorInfo.creatorAvatarUrl ? <img src={creatorInfo.creatorAvatarUrl} alt="" className="h-11 w-11 rounded-full object-cover" /> : <div className="flex h-11 w-11 items-center justify-center rounded-full bg-surface-container text-on-surface"><Music size={20} /></div>}
              <div><p className="text-xs text-on-surface-variant">Đăng vào tài khoản / Posting to TikTok Account:</p><p className="font-extrabold text-sm text-on-surface">{creatorInfo.creatorNickname}</p><p className="text-xs text-on-surface-variant">@{creatorInfo.creatorUsername}</p></div>
            </div>
          ) : null}

          <div className="grid gap-6 md:grid-cols-[260px_1fr]">
            <div>
              <div className="mx-auto aspect-[9/16] max-w-64 overflow-hidden rounded-2xl border-4 border-outline-variant bg-inverse-surface">
                <video src={card.videoUrl || ""} controls muted className="h-full w-full object-contain"
                  onLoadedMetadata={(event) => {
                    const duration = event.currentTarget.duration;
                    if (Number.isFinite(duration) && duration > 0) {
                      setVideoDurationSeconds(duration);
                      setVideoMetadataError("");
                    } else setVideoMetadataError("Không đọc được thời lượng video.");
                  }}
                  onError={() => setVideoMetadataError("Không thể tải video preview. Vui lòng upload lại video.")}
                />
              </div>
              <div className={`mt-2 rounded-xl border p-2 text-center text-xs ${durationTooLong || videoMetadataError ? "border-error/30 bg-error/10 text-error" : "border-outline-variant bg-surface-container text-on-surface-variant"}`}>
                {videoMetadataError || (videoDurationSeconds ? `${Math.ceil(videoDurationSeconds)}s / Max ${maxDuration || "..."}s allowed (max_video_post_duration_sec)` : "Đang kiểm tra thời lượng video...")}
              </div>
            </div>

            <div className="space-y-5">
              <div className="space-y-2">
                <div className="flex items-center justify-between"><label htmlFor="tiktok-post-title" className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider"><Tag className="h-4 w-4 text-primary" />Tiêu đề / Caption và hashtag</label><span className={`text-xs ${captionTooLong ? "font-bold text-error" : "text-on-surface-variant"}`}>{caption.length}/2200</span></div>
                <textarea id="tiktok-post-title" value={caption} onChange={(event) => setCaption(event.target.value)} maxLength={2200} rows={5} className="w-full resize-none rounded-2xl border border-outline-variant bg-surface-container-lowest p-3.5 text-xs focus-visible:outline-2 focus-visible:outline-primary" />
                {captionTooLong && <p className="text-xs text-error">Caption đang vượt 2.200 ký tự. Hãy rút gọn trước khi đăng; hệ thống không tự cắt nội dung.</p>}
              </div>

              <div className="space-y-2">
                <label htmlFor="tiktok-privacy-level" className="text-xs font-extrabold uppercase tracking-wider">Quyền riêng tư / Privacy Status *</label>
                <p className="text-xs text-on-surface-variant">Chọn một trong các chế độ TikTok cho phép.</p>
                <select
                  id="tiktok-privacy-level" required disabled={!creatorInfo}
                  value={privacyLevel}
                  onChange={(event) => setPrivacyLevel(event.target.value as TikTokPrivacyLevel | "")}
                  className="w-full rounded-2xl border border-outline-variant bg-surface-container-lowest h-10 px-3 py-1 text-sm text-on-surface focus-visible:outline-2 focus-visible:outline-primary"
                >
                  <option value="">Chọn quyền riêng tư</option>
                  {(creatorInfo?.privacyLevelOptions || []).map((option) => (
                    <option key={option} value={option} disabled={option === "SELF_ONLY" && brandContent}>
                      {PRIVACY_LABELS[option]}
                    </option>
                  ))}
                </select>
                {brandContent && <p className="text-xs text-error">Branded content visibility cannot be set to private.</p>}
              </div>
            </div>
          </div>

          <div className="space-y-3 rounded-2xl border border-outline-variant bg-surface-container-lowest p-4">
            <h4 className="text-xs font-extrabold uppercase tracking-wider">Cho phép tương tác / Interaction Settings</h4>
            <p className="text-xs text-on-surface-variant">Tắt theo mặc định / Turned off by default. Tùy chọn bị TikTok vô hiệu hóa sẽ bị khóa.</p>
            <div className="grid gap-2 sm:grid-cols-3">
              {[
                { label: "Bình luận (Comment)", icon: <MessageSquare className="h-4 w-4" />, checked: allowComment, disabled: creatorInfo?.commentDisabled, set: setAllowComment },
                { label: "Duet", icon: <Repeat className="h-4 w-4" />, checked: allowDuet, disabled: creatorInfo?.duetDisabled, set: setAllowDuet },
                { label: "Stitch", icon: <Scissors className="h-4 w-4" />, checked: allowStitch, disabled: creatorInfo?.stitchDisabled, set: setAllowStitch },
              ].map((item) => <label key={item.label} className={`flex items-center justify-between rounded-xl border border-outline-variant bg-surface-container-lowest p-3 text-xs ${item.disabled ? "cursor-not-allowed opacity-35" : "cursor-pointer"}`}><span className="flex items-center gap-2">{item.icon}{item.label}</span><input type="checkbox" checked={Boolean(creatorInfo && !item.disabled && item.checked)} disabled={!creatorInfo || item.disabled} onChange={(event) => item.set(event.target.checked)} className="h-4 w-4 accent-primary" /></label>)}
            </div>
          </div>

          <div className="space-y-3 rounded-2xl border border-outline-variant bg-surface-container-lowest p-4">
            <label className="flex cursor-pointer items-center justify-between gap-4">
              <span><span className="flex items-center gap-1.5 text-xs font-bold"><Info className="h-4 w-4 text-error" />Nội dung thương mại / Commercial Content Disclosure</span><span className="mt-1 block text-xs text-on-surface-variant">Quảng bá bản thân hoặc thương hiệu / Promotes yourself, a brand, product or service (Off by default)</span></span>
              <input type="checkbox" checked={brandContentToggle} onChange={(event) => toggleCommercialDisclosure(event.target.checked)} className="h-4 w-4 accent-primary" />
            </label>
            {brandContentToggle && <div className="grid gap-2 border-t border-outline-variant pt-3 sm:grid-cols-2">
              <label className="cursor-pointer rounded-xl border border-outline-variant bg-surface-container-lowest p-3 text-xs"><span className="flex items-center gap-2 font-bold"><input type="checkbox" checked={brandOrganic} onChange={(event) => setBrandOrganic(event.target.checked)} className="accent-primary" />Your Brand</span><span className="mt-1 block text-xs text-on-surface-variant">Promoting yourself or your own business</span></label>
              <label title={privacyLevel === "SELF_ONLY" ? "Branded content visibility cannot be set to private." : undefined} className={`rounded-xl border border-outline-variant bg-surface-container-lowest p-3 text-xs ${privacyLevel === "SELF_ONLY" ? "cursor-not-allowed opacity-35" : "cursor-pointer"}`}><span className="flex items-center gap-2 font-bold"><input type="checkbox" checked={brandContent} disabled={privacyLevel === "SELF_ONLY"} onChange={(event) => setBrandedContent(event.target.checked)} className="accent-primary" />Branded Content</span><span className="mt-1 block text-xs text-on-surface-variant">Promoting another brand or a third party</span></label>
            </div>}
            {commercialLabel && <p className="text-xs text-error">{commercialLabel}</p>}
            {commercialSelectionMissing && <p className="text-xs text-error">You need to indicate if your content promotes yourself, a third party, or both.</p>}
          </div>

          <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-outline-variant bg-surface-container-lowest p-4">
            <input type="checkbox" checked={isAigc} onChange={(event) => setIsAigc(event.target.checked)} className="mt-0.5 h-4 w-4 accent-primary" />
            <span><span className="block text-xs font-bold">Nội dung do AI tạo</span><span className="mt-1 block text-xs text-on-surface-variant">Bật nếu video được tạo hoặc chỉnh sửa đáng kể bằng AI để TikTok gắn nhãn phù hợp.</span></span>
          </label>

          <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-primary/20 bg-primary/5 p-4 text-xs leading-relaxed text-on-surface-variant">
            <input type="checkbox" checked={consentAccepted} onChange={(event) => setConsentAccepted(event.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-primary" />
            <span><ShieldCheck className="mr-1 inline h-4 w-4 text-primary" />{brandContent ? <>By posting, you agree to TikTok&apos;s <a className="text-primary underline" href="https://www.tiktok.com/legal/page/global/bc-policy/en" target="_blank" rel="noreferrer">Branded Content Policy</a> and <a className="text-primary underline" href="https://www.tiktok.com/legal/page/global/music-usage-confirmation/en" target="_blank" rel="noreferrer">Music Usage Confirmation</a>.</> : <>By posting, you agree to TikTok&apos;s <a className="text-primary underline" href="https://www.tiktok.com/legal/page/global/music-usage-confirmation/en" target="_blank" rel="noreferrer">Music Usage Confirmation</a>.</>}</span>
          </label>

          <div className="flex items-center gap-2 rounded-xl bg-surface-container p-3 text-xs text-on-surface-variant"><Music className="h-4 w-4 shrink-0 text-primary" />Sau khi đăng, TikTok có thể cần vài phút để xử lý và hiển thị video trên hồ sơ.</div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-outline-variant pt-4">
            <span className="flex items-center gap-1.5 text-xs text-on-surface-variant">{canPublish ? <CheckCircle2 className="h-4 w-4 text-primary" /> : <AlertTriangle className="h-4 w-4 text-error" />}{canPublish ? "Sẵn sàng đăng" : "Hoàn tất các mục bắt buộc"}</span>
            <div className="flex gap-2"><button type="button" onClick={onClose} disabled={isPublishing} className="rounded-xl bg-surface-container px-4 py-2.5 text-xs font-bold disabled:opacity-50">Hủy</button><span title={commercialSelectionMissing ? "You need to indicate if your content promotes yourself, a third party, or both." : undefined}><button type="submit" disabled={!canPublish} className="flex items-center gap-2 rounded-xl bg-primary px-6 py-2.5 text-xs font-extrabold text-on-primary disabled:cursor-not-allowed disabled:opacity-40">{isPublishing ? <><Loader2 className="h-4 w-4 animate-spin" />Đang gửi...</> : "Share to TikTok"}</button></span></div>
          </div>
        </form>
      </div>
    </MarketingDialog>
  );
}
