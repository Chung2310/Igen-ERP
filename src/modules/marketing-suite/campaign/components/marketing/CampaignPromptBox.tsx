import React from 'react';
import { Paperclip, Image as ImageIcon, FileText, Trash2, X, Loader2, SendHorizontal } from 'lucide-react';
import './CampaignPromptBox.css';

interface CampaignPromptBoxProps {
  prompt: string;
  setPrompt: (value: string) => void;
  uploadedDocName: string;
  uploadedImageBase64: string;
  loadingDoc: boolean;
  isDragging: boolean;
  handleDragOver: (e: React.DragEvent) => void;
  handleDragLeave: () => void;
  handleDrop: (e: React.DragEvent) => void;
  handleDocumentUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
  handleRemoveDocument: () => void;
  onClearAll: () => void;
  onSend?: () => void;
  sending?: boolean;
  allowAttachments?: boolean;
  placeholder?: string;
  variant?: 'landing' | 'conversation';
}

export default function CampaignPromptBox({
  prompt,
  setPrompt,
  uploadedDocName,
  uploadedImageBase64,
  loadingDoc,
  isDragging,
  handleDragOver,
  handleDragLeave,
  handleDrop,
  handleDocumentUpload,
  handleRemoveDocument,
  onClearAll,
  onSend,
  sending = false,
  allowAttachments = true,
  placeholder = 'Mô tả chiến dịch bạn muốn tạo...',
  variant = 'landing',
}: CampaignPromptBoxProps) {
  const isLanding = variant === 'landing';
  return (
    <div
      className={`${isLanding ? 'campaign-chat-home-composer p-3 sm:p-4' : 'campaign-chat-conversation-composer px-3 py-2.5'} relative flex w-full flex-col font-sans ${isDragging ? 'is-dragging' : ''}`}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <textarea
        value={prompt}
        onChange={(event) => setPrompt(event.target.value)}
        onKeyDown={(event) => {
          if (onSend && event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            if (prompt.trim() && !sending && !loadingDoc) onSend();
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

      {/* Bottom toolbar with attachment icons */}
      <div className="-mb-2 flex w-full shrink-0 items-center gap-1 pt-2">
        {/* Attach document */}
        {allowAttachments && <label
          className="campaign-chat-home-tool group relative flex size-9 cursor-pointer items-center justify-center rounded-full transition-colors"
          title="Đính kèm tài liệu (PDF, DOCX, TXT, MD, Excel, CSV)"
        >
          <Paperclip className="h-4 w-4" />
          <input
            type="file"
            accept=".txt,.md,.pdf,.docx,.xlsx,.xls,.csv"
            onChange={handleDocumentUpload}
            className="hidden"
            disabled={loadingDoc}
          />
        </label>}

        {/* Attach image */}
        {allowAttachments && <label
          className="campaign-chat-home-tool group relative flex size-9 cursor-pointer items-center justify-center rounded-full transition-colors"
          title="Đính kèm ảnh"
        >
          <ImageIcon className="h-4 w-4" />
          <input
            type="file"
            accept="image/*"
            onChange={handleDocumentUpload}
            className="hidden"
            disabled={loadingDoc}
          />
        </label>}

        <div className="flex-1" />

        {(prompt || uploadedDocName) && (
          <button
            type="button"
            onClick={onClearAll}
            aria-label="Xóa nội dung đã nhập"
            title="Xóa nội dung đã nhập"
            className="campaign-chat-home-tool flex size-9 items-center justify-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <Trash2 className="h-4.5 w-4.5" />
          </button>
        )}
        {onSend && (
          <button
            type="button"
            onClick={onSend}
            disabled={!prompt.trim() || sending || loadingDoc}
            aria-label="Gửi tin nhắn"
            title="Gửi tin nhắn (Enter)"
            className="campaign-chat-home-send flex size-9 items-center justify-center rounded-full text-white transition-colors disabled:cursor-not-allowed"
          >
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <SendHorizontal className="h-4 w-4" />}
          </button>
        )}
      </div>
    </div>
  );
}
