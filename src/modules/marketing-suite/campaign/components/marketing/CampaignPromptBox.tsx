import React, { useId, useLayoutEffect, useRef } from 'react';
import { CalendarClock, FileText, Zap, X, Loader2, SendHorizontal } from 'lucide-react';
import './CampaignPromptBox.css';

interface CampaignPromptBoxProps {
  channels: Array<{ platform: 'Facebook' | 'TikTok' | 'Zalo'; count: number }>;
  channelPicker: React.ReactNode;
  channelsOpen: boolean;
  onChannelsOpenChange: (open: boolean) => void;
  singlePost: boolean;
  onToggleMode: () => void;
  promptInput: React.Ref<HTMLTextAreaElement>;
  onQuickSetup: () => void;
  prompt: string;
  briefError: string;
  setPrompt: (value: string) => void;
  uploadedDocName: string;
  uploadedImageBase64: string;
  loadingDoc: boolean;
  isDragging: boolean;
  handleDragOver: (e: React.DragEvent) => void;
  handleDragLeave: () => void;
  handleDrop: (e: React.DragEvent) => void;
  handleRemoveDocument: () => void;
  onSend?: () => void;
  sending?: boolean;
  placeholder?: string;
  variant?: 'landing' | 'conversation';
}

export default function CampaignPromptBox({
  channels,
  channelPicker,
  channelsOpen,
  onChannelsOpenChange,
  singlePost,
  onToggleMode,
  promptInput,
  onQuickSetup,
  prompt,
  briefError,
  setPrompt,
  uploadedDocName,
  uploadedImageBase64,
  loadingDoc,
  isDragging,
  handleDragOver,
  handleDragLeave,
  handleDrop,
  handleRemoveDocument,
  onSend,
  sending = false,
  placeholder = 'Mô tả chiến dịch bạn muốn tạo...',
  variant = 'landing',
}: CampaignPromptBoxProps) {
  const isLanding = variant === 'landing';
  const supportsPopover = typeof HTMLElement !== 'undefined' && typeof HTMLElement.prototype.showPopover === 'function';
  const channelLabel = channels.map(({ platform, count }) =>
    platform === 'Facebook' ? `${count} Page Facebook` : platform === 'Zalo' ? `${count} Zalo OA` : `${count} tài khoản TikTok`
  ).join(', ');
  const sendDisabled = sending || loadingDoc;
  const pickerId = useId();
  const modeName = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const pickerRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const trigger = triggerRef.current;
    const picker = pickerRef.current;
    if (!picker || !trigger) return;
    if (!channelsOpen) {
      if (supportsPopover && picker.matches(':popover-open')) picker.hidePopover();
      return;
    }
    if (supportsPopover && !picker.matches(':popover-open')) picker.showPopover();

    const viewport = window.visualViewport;
    const position = () => {
      const rect = trigger.getBoundingClientRect();
      const gap = 8;
      const top = viewport?.offsetTop ?? 0;
      const left = viewport?.offsetLeft ?? 0;
      const bottom = top + (viewport?.height ?? window.innerHeight);
      const right = left + (viewport?.width ?? window.innerWidth);
      const above = rect.top - top - gap * 2;
      const below = bottom - rect.bottom - gap * 2;
      picker.style.maxWidth = Math.max(0, right - left - gap * 2) + 'px';
      const up = below < picker.scrollHeight + 2 && above > below;
      picker.style.maxHeight = Math.max(0, up ? above : below) + 'px';
      picker.style.left = Math.max(left + gap, Math.min(rect.left, right - gap - picker.offsetWidth)) + 'px';
      picker.style.top = (up ? rect.top - gap - picker.offsetHeight : rect.bottom + gap) + 'px';
    };
    position();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(position) : null;
    observer?.observe(trigger);
    if (picker.firstElementChild) observer?.observe(picker.firstElementChild);
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);
    viewport?.addEventListener('resize', position);
    viewport?.addEventListener('scroll', position);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', position, true);
      viewport?.removeEventListener('resize', position);
      viewport?.removeEventListener('scroll', position);
    };
  }, [channelsOpen, supportsPopover]);
  return (
    <div
      className={`${isLanding ? 'campaign-chat-home-composer p-3 sm:p-4' : 'campaign-chat-conversation-composer px-3 py-2.5'} relative flex w-full flex-col font-sans ${isDragging ? 'is-dragging' : ''}`}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <textarea
        ref={promptInput}
        aria-label={placeholder}
        aria-invalid={!!briefError}
        aria-description={briefError || undefined}
        value={prompt}
        onChange={(event) => setPrompt(event.target.value)}
        onKeyDown={(event) => {
          if (onSend && event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            if (!event.repeat && !sendDisabled) onSend();
          }
        }}
        rows={isLanding ? 2 : 1}
        placeholder={placeholder}
        className={`block w-full min-w-0 resize-none border-0 bg-transparent px-2.5 py-1.5 text-left font-sans font-normal text-on-surface outline-none placeholder:font-normal placeholder:text-on-surface/45 ${isLanding ? 'max-h-36 min-h-14 text-base leading-7 sm:text-lg' : 'max-h-28 min-h-9 text-sm leading-6'}`}
      />

      {/* Attached file chip */}
      {uploadedDocName && (
        <div className="px-1 pb-1.5">
          <div className="group inline-flex max-w-xs items-center gap-2 rounded-lg border border-outline-variant bg-surface-container-low py-1 pr-1 pl-1.5">
            <div className="flex size-7 shrink-0 items-center justify-center overflow-hidden rounded-md border border-outline-variant bg-surface-container-lowest">
              {uploadedImageBase64 ? (
                <img src={uploadedImageBase64} alt="Preview" className="h-full w-full object-cover rounded-sm" />
              ) : (
                <FileText className="size-3.5 text-primary" />
              )}
            </div>
            <div className="flex-1 min-w-0">
              <p className="truncate text-xs font-medium leading-tight text-on-surface">{uploadedDocName}</p>
              <p className="text-xs leading-tight text-on-surface-variant">
                {loadingDoc
                  ? "Đang đọc để AI hiểu brief..."
                  : uploadedImageBase64
                  ? "Hình ảnh"
                  : "Tài liệu"}
              </p>
            </div>
            <button
              type="button"
              onClick={handleRemoveDocument}
              className="cursor-pointer rounded-md p-0.5 text-on-surface-variant opacity-0 transition-colors hover:bg-surface-container-low hover:text-on-surface group-hover:opacity-100 focus-visible:opacity-100"
              title="Gỡ tập đính kèm"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Loading indicator */}
      {loadingDoc && (
        <div className="flex select-none items-center gap-1.5 px-1 pb-1.5 text-xs text-primary">
          <Loader2 className="size-3 animate-spin" />
          <span>Đang đọc tài liệu để AI phân tích...</span>
        </div>
      )}

      <div className="@container pt-2">
        <div className="flex flex-wrap items-center gap-1.5 @sm:gap-2">
          <button
            type="button"
            ref={triggerRef}
            popoverTarget={supportsPopover ? pickerId : undefined}
            aria-expanded={channelsOpen}
            aria-controls={pickerId}
            aria-haspopup="dialog"
            aria-label={`Chọn nền tảng và Page, ${channelLabel}`}
            title={channelLabel}
            onClick={() => {
              if (!supportsPopover) onChannelsOpenChange(!channelsOpen);
            }}
            disabled={sending}
            className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg border border-outline-variant bg-surface-container-lowest p-1.5 @sm:px-2 text-xs text-on-surface hover:bg-primary/5 focus-visible:border-primary focus-visible:outline-none aria-expanded:border-primary disabled:opacity-50"
          >
            {channels.map(({ platform, count }) => (
              <span key={platform} className="inline-flex items-center gap-1 font-medium tabular-nums">
                <img src={platform === 'Facebook' ? '/marketing-suite/facebook-logo.svg' : platform === 'Zalo' ? '/marketing-suite/zalo-logo.svg' : '/marketing-suite/tiktok-logo.svg'}
                  alt="" className={`size-4 object-contain ${platform === 'TikTok' ? '[.dark_&]:invert' : ''}`} />
                {count}
              </span>
            ))}
          </button>
          <button type="button" aria-haspopup="dialog" disabled={sendDisabled} onClick={onQuickSetup}
            className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg border border-outline-variant bg-surface-container-lowest px-2 text-xs font-medium text-on-surface hover:bg-primary/5 focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50">
            <Zap size={15} aria-hidden="true" className="hidden text-primary @sm:block" />Thiết lập nhanh
          </button>
          <div
            ref={pickerRef}
            id={pickerId}
            popover={supportsPopover ? 'auto' : undefined}
            hidden={!supportsPopover && !channelsOpen}
            role="dialog"
            aria-label="Chọn nền tảng và Page"
            onToggle={event => onChannelsOpenChange(event.newState === 'open')}
            className="fixed inset-auto m-0 w-96 overflow-y-auto overscroll-contain rounded-xl border border-outline-variant bg-surface-container-lowest text-on-surface shadow-lg"
          >
            {channelsOpen && channelPicker}
          </div>
          <div className="flex grow items-center gap-1.5 @sm:gap-2">
            <div role="radiogroup" aria-label="Hình thức đăng" className="inline-flex shrink-0 rounded-full border border-outline-variant bg-surface-container-low p-0.5">
              {[true, false].map(single => {
                const Icon = single ? Zap : CalendarClock;
                return (
                  <label key={String(single)} className="relative cursor-pointer rounded-full">
                    <input type="radio" name={modeName} checked={singlePost === single} disabled={sending}
                      onChange={onToggleMode} className="peer sr-only" />
                    <span className="flex min-h-8 items-center justify-center gap-1 whitespace-nowrap rounded-full px-2 @sm:px-2.5 text-xs font-medium text-on-surface-variant transition-colors hover:text-on-surface peer-checked:bg-primary peer-checked:text-on-primary peer-checked:shadow-xs peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-primary peer-disabled:opacity-50">
                      <Icon size={14} aria-hidden="true" className="hidden @sm:block" />
                      {single ? 'Một bài' : 'Nhiều bài'}
                    </span>
                  </label>
                );
              })}
            </div>
            {onSend && (
              <button
                type="button"
                onClick={onSend}
                disabled={sendDisabled}
                aria-label="Gửi tin nhắn"
                title="Gửi tin nhắn (Enter)"
                className="campaign-chat-home-send ml-auto flex size-9 shrink-0 items-center justify-center rounded-full text-on-primary transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed"
              >
                {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <SendHorizontal className="h-4 w-4" />}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
