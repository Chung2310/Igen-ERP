import React from "react";
import { AudioLines, Check, ExternalLink, LoaderCircle, MicVocal, Play, RefreshCw, X } from "lucide-react";
import type { HeyGenLibraryItem } from "../../api/heygen";
import type { ElevenLabsAudioRecord } from "./HeyGenPopovers";
import { HEYGEN_THEME } from "./heygenTheme";

type VoiceSourceTab = "third-party" | "personal";

interface VoiceSourcePopoverProps {
  title: string;
  activeTab: VoiceSourceTab;
  onTabChange: (tab: VoiceSourceTab) => void;
  thirdPartyItems: ElevenLabsAudioRecord[];
  selectedThirdPartyId: string;
  isLoadingThirdParty: boolean;
  onRefreshThirdParty: () => void;
  onSelectThirdParty: (item: ElevenLabsAudioRecord) => void;
  personalItems: HeyGenLibraryItem[];
  selectedPersonalId: string;
  isRefreshingPersonalVoices: boolean;
  personalVoiceRefreshError: string;
  onRefreshPersonalVoices: () => void;
  onSelectPersonal: (item: HeyGenLibraryItem) => void;
  onClose: () => void;
}

export function VoiceSourcePopover({
  title,
  activeTab,
  onTabChange,
  thirdPartyItems,
  selectedThirdPartyId,
  isLoadingThirdParty,
  onRefreshThirdParty,
  onSelectThirdParty,
  personalItems,
  selectedPersonalId,
  isRefreshingPersonalVoices,
  personalVoiceRefreshError,
  onRefreshPersonalVoices,
  onSelectPersonal,
  onClose,
}: VoiceSourcePopoverProps) {
  return (
    <div role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
      <div className={`w-full max-w-[min(92vw,760px)] rounded-2xl border ${HEYGEN_THEME.border} ${HEYGEN_THEME.surface} p-4 shadow-xl`}>
        <div className="mb-3 flex items-center justify-between gap-3 px-1">
          <div>
            <h2 className="text-balance text-sm font-bold text-on-surface">{title}</h2>
            <p className={`text-pretty text-xs ${HEYGEN_THEME.textMuted}`}>
              Chọn tệp âm thanh có sẵn hoặc giọng đọc cá nhân của bạn.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {activeTab === "personal" ? (
              <button
                type="button"
                aria-busy={isRefreshingPersonalVoices}
                disabled={isRefreshingPersonalVoices}
                onClick={onRefreshPersonalVoices}
                className={`inline-flex h-8 items-center gap-1.5 rounded-full border ${HEYGEN_THEME.border} ${HEYGEN_THEME.surfaceMuted} px-3 text-xs font-medium text-on-surface-variant transition-colors hover:text-on-surface cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60`}
              >
                {isRefreshingPersonalVoices ? (
                  <LoaderCircle className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                ) : (
                  <RefreshCw className="size-3.5" aria-hidden="true" />
                )}
                {isRefreshingPersonalVoices ? "Đang cập nhật..." : "Làm mới"}
              </button>
            ) : null}
            {activeTab === "third-party" ? (
              <button hidden
                type="button"
                onClick={onRefreshThirdParty}
                className={`inline-flex h-8 items-center rounded-full border ${HEYGEN_THEME.border} ${HEYGEN_THEME.surfaceMuted} px-3 text-xs font-medium text-on-surface-variant transition-colors hover:text-on-surface cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary`}
              >
                Làm mới
              </button>
            ) : null}
            <button
              type="button"
              aria-label="Đóng"
              onClick={onClose}
              className={`flex size-8 items-center justify-center rounded-lg border ${HEYGEN_THEME.border} ${HEYGEN_THEME.surfaceMuted} text-on-surface-variant transition-colors hover:text-on-surface cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary`}
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className={`mb-3 grid grid-cols-2 gap-1.5 rounded-xl border ${HEYGEN_THEME.border} ${HEYGEN_THEME.surfaceMuted} p-1`}>
          <TabButton
            active={activeTab === "third-party"}
            icon={<AudioLines className="size-4" aria-hidden="true" />}
            label="Giọng nói bên thứ 3"
            onClick={() => onTabChange("third-party")}
          />
          <TabButton
            active={activeTab === "personal"}
            icon={<MicVocal className="size-4" aria-hidden="true" />}
            label="Giọng nói cá nhân"
            onClick={() => onTabChange("personal")}
          />
        </div>

        {activeTab === "third-party" ? (
          <ThirdPartyVoiceList
            items={thirdPartyItems}
            selectedId={selectedThirdPartyId}
            isLoading={isLoadingThirdParty}
            onSelect={onSelectThirdParty}
          />
        ) : (
          <PersonalHeyGenVoiceList
            items={personalItems}
            selectedId={selectedPersonalId}
            isRefreshing={isRefreshingPersonalVoices}
            refreshError={personalVoiceRefreshError}
            onSelect={onSelectPersonal}
          />
        )}
      </div>
    </div>
  );
}

function TabButton({
  active,
  icon,
  label,
  onClick,
}: {
  active: boolean;
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-sm font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
        active
          ? "bg-surface-container-lowest text-primary shadow-xs ring-1 ring-outline-variant"
          : "text-on-surface-variant hover:bg-surface-container-lowest hover:text-on-surface"
      }`}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}

function ThirdPartyVoiceList({
  items,
  selectedId,
  isLoading,
  onSelect,
}: {
  items: ElevenLabsAudioRecord[];
  selectedId: string;
  isLoading: boolean;
  onSelect: (item: ElevenLabsAudioRecord) => void;
}) {
  if (isLoading) {
    return (
      <div className={`flex min-h-[220px] items-center justify-center rounded-xl border border-dashed ${HEYGEN_THEME.border} ${HEYGEN_THEME.surfaceMuted} text-sm ${HEYGEN_THEME.textMuted}`}>
        <LoaderCircle className="mr-2 size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
        Đang tải audio...
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className={`rounded-2xl border border-dashed ${HEYGEN_THEME.border} ${HEYGEN_THEME.surfaceMuted} px-4 py-6 text-center text-sm ${HEYGEN_THEME.textMuted}`}>
        Chưa có tệp giọng đọc nào trong lịch sử.
      </div>
    );
  }

  return (
    <div className="grid max-h-[68vh] grid-cols-1 gap-2 overflow-y-auto pr-1">
      {items.map((item) => {
        const isSelected = item._id === selectedId;
        return (
          <div
            key={item._id}
            className={`flex items-center gap-2.5 rounded-xl border px-3 py-2 transition ${
              isSelected ? `${HEYGEN_THEME.accentBorder} ${HEYGEN_THEME.accentBg}` : `${HEYGEN_THEME.border} ${HEYGEN_THEME.surfaceMuted} hover:bg-surface-container-lowest`
            }`}
          >
            <button
              type="button"
              onClick={() => onSelect(item)}
              className="flex min-w-0 flex-1 items-center gap-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-lg"
            >
              <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <AudioLines className="size-4" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <p className="truncate text-sm font-semibold text-on-surface">{item.metadata?.title || item.metadata?.voiceName || "Giọng đọc đã tạo"}</p>
                  <span className="shrink-0 text-[11px] tabular-nums text-on-surface-variant">
                    {item.createdAt ? new Date(item.createdAt).toLocaleDateString("vi-VN") : "Mới tạo"}
                  </span>
                </div>
                <p className={`truncate text-xs ${HEYGEN_THEME.textMuted}`}>{item.prompt || "Không có mô tả"}</p>
              </div>
            </button>
            <div className="flex shrink-0 items-center gap-1.5">
              <a
                href={item.url}
                target="_blank"
                rel="noreferrer"
                aria-label="Nghe audio"
                title="Nghe audio"
                className={`inline-flex size-7 items-center justify-center rounded-full border ${HEYGEN_THEME.border} bg-surface-container-lowest text-on-surface-variant transition hover:text-on-surface`}
              >
                <Play className="size-3.5" aria-hidden="true" />
              </a>
              <a
                href={item.url}
                target="_blank"
                rel="noreferrer"
                aria-label="Mở file audio"
                title="Mở file"
                className={`inline-flex size-7 items-center justify-center rounded-full border ${HEYGEN_THEME.border} bg-surface-container-lowest text-on-surface-variant transition hover:text-on-surface`}
              >
                <ExternalLink className="size-3.5" aria-hidden="true" />
              </a>
              {isSelected ? (
                <span className="flex size-5 items-center justify-center rounded-full bg-primary text-on-primary">
                  <Check className="size-3" aria-hidden="true" />
                </span>
              ) : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function PersonalHeyGenVoiceList({
  items,
  selectedId,
  isRefreshing,
  refreshError,
  onSelect,
}: {
  items: HeyGenLibraryItem[];
  selectedId: string;
  isRefreshing: boolean;
  refreshError: string;
  onSelect: (item: HeyGenLibraryItem) => void;
}) {
  if (items.length === 0 && isRefreshing) {
    return (
      <div
        role="status"
        aria-live="polite"
        aria-busy="true"
        className={`flex min-h-[220px] items-center justify-center rounded-xl border border-dashed ${HEYGEN_THEME.border} ${HEYGEN_THEME.surfaceMuted} text-sm ${HEYGEN_THEME.textMuted}`}
      >
        <LoaderCircle className="mr-2 size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
        Đang cập nhật danh sách giọng...
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className={`rounded-2xl border border-dashed ${HEYGEN_THEME.border} ${HEYGEN_THEME.surfaceMuted} px-4 py-6 text-center text-sm ${HEYGEN_THEME.textMuted}`}>
        {refreshError ? <p role="alert" className="mb-2 text-error">{refreshError}</p> : null}
        Chưa có giọng nói cá nhân nào cho tài khoản này.
      </div>
    );
  }

  return (
    <div className="grid max-h-[68vh] grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
      {isRefreshing ? (
        <p role="status" aria-live="polite" className={`col-span-full text-xs ${HEYGEN_THEME.textMuted}`}>
          Đang cập nhật danh sách giọng...
        </p>
      ) : null}
      {refreshError ? (
        <p role="alert" className="col-span-full text-xs text-error">
          {refreshError}
        </p>
      ) : null}
      {items.map((item) => {
        const isSelected = item.id === selectedId;
        const hasPreviewAudio = Boolean(item.previewAudioUrl);
        return (
          <div
            key={item.id}
            className={`flex items-center gap-2.5 rounded-xl border px-3 py-2 transition ${
              isSelected ? `${HEYGEN_THEME.accentBorder} ${HEYGEN_THEME.accentBg}` : `${HEYGEN_THEME.border} ${HEYGEN_THEME.surfaceMuted} hover:bg-surface-container-lowest`
            }`}
          >
            <button
              type="button"
              disabled={isRefreshing}
              onClick={() => onSelect(item)}
              className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60"
            >
              <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <MicVocal className="size-4" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-on-surface">{item.name || item.id}</p>
                <p className={`truncate text-xs ${HEYGEN_THEME.textMuted}`}>
                  {[item.language, item.accent, item.gender].filter(Boolean).join(" • ") || "Giọng cá nhân"}
                </p>
              </div>
            </button>
            <div className="flex shrink-0 items-center gap-1.5">
              {hasPreviewAudio ? (
                <a
                  href={item.previewAudioUrl}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={`Nghe thử ${item.name || item.id}`}
                  title="Nghe thử voice"
                  className={`inline-flex size-7 items-center justify-center rounded-full border ${HEYGEN_THEME.border} bg-surface-container-lowest text-on-surface-variant transition hover:text-on-surface`}
                >
                  <Play className="size-3.5" aria-hidden="true" />
                </a>
              ) : (
                <span
                  aria-hidden="true"
                  title="Voice này chưa có file nghe thử"
                  className={`inline-flex size-7 cursor-not-allowed items-center justify-center rounded-full border ${HEYGEN_THEME.border} bg-surface-container-lowest text-on-surface-variant opacity-40`}
                >
                  <Play className="size-3.5" />
                </span>
              )}
              {isSelected ? (
                <span className="flex size-5 items-center justify-center rounded-full bg-primary text-on-primary">
                  <Check className="size-3" aria-hidden="true" />
                </span>
              ) : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}
