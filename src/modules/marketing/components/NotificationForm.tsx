import { useRef, useState, type ReactNode } from "react";
import { CheckSquare, Eye, Mail, MessageCircle, Send, Smartphone } from "lucide-react";
import { StyledSelect } from "../../../components/common/StyledSelect";
import { primaryCreateButtonClass } from "../../../components/common/primaryCreateButton";
import { BROADCAST_GROUPS, BROADCAST_VARIABLES } from "../../../../shared/marketing-broadcast";
import type { Broadcast, BroadcastAudience, BroadcastSource } from "../api/broadcast.api";
import { cn } from "../../student-management/lib/utils";
import "./notification-form.css";
import { VietnameseDatePicker } from "../../student-management/components/Batches/VietnameseDatePicker";
import { VietnameseTimePicker } from "../../student-management/components/Batches/VietnameseTimePicker";
import { broadcastVietnamDay } from "../../../../shared/marketing-broadcast";

export const notificationFieldClass = "notification-text-field w-full rounded-lg border border-outline-variant bg-surface-container-lowest px-3 py-2 text-sm font-normal text-on-surface placeholder:text-on-surface/60 placeholder:opacity-100 dark:placeholder:text-on-surface-variant focus:border-primary focus:outline-none disabled:opacity-50";
const smallButton = "rounded-md border border-outline-variant bg-surface-container-lowest px-2.5 py-1.5 text-xs text-on-surface hover:border-primary hover:bg-primary/5 focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50";
type Props = {
  source: BroadcastSource; title: string; content: string; search: string; group: string;
  templates: Array<{ label: string; title: string; content: string }>;
  busy: boolean; error: string; notice: string; audience?: BroadcastAudience; audienceLoading: boolean; audienceError: string;
  preview?: Broadcast; sample: number;
  onTitle(value: string): void; onContent(value: string): void; onSearch(value: string): void; onGroup(value: string): void;
  onTemplate(template: Props["templates"][number]): void; onSample(value: number): void;
  onPrepare(): void;
  scheduled: boolean; sendDay: string; sendTime: string;
  onScheduled(value: boolean): void; onSendDay(value: string): void; onSendTime(value: string): void;
  selectedTemplate?: string; invoiceAutomation?: ReactNode;
};
export function NotificationForm(props: Props) {
  const textarea = useRef<HTMLTextAreaElement>(null);
  const [groupWasChosen, setGroupWasChosen] = useState(false);
  const insert = (key: string) => {
    const token = `{${key}}`;
    const field = textarea.current;
    const start = field?.selectionStart ?? props.content.length;
    const end = field?.selectionEnd ?? start;
    props.onContent(props.content.slice(0, start) + token + props.content.slice(end));
    requestAnimationFrame(() => { field?.focus(); field?.setSelectionRange(start + token.length, start + token.length); });
  };
  const people = props.preview?.recipients || [];
  const sendable = people.filter(person => person.status === "queued").length;
  const sample = people[props.sample];
  return <section className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-outline-variant bg-surface-container-lowest shadow-sm">
    <header className="flex items-center gap-2 border-b border-outline-variant px-4 py-3">
      <span className="rounded-lg bg-primary/10 p-2 text-primary"><Send className="size-4" aria-hidden="true" /></span>
      <h3 className="text-balance text-sm font-medium text-on-surface">Soạn thông báo</h3>
    </header>
    <form className="marketing-notification-form flex flex-1 flex-col gap-4 p-4" aria-busy={props.busy} aria-describedby={props.error ? "notification-form-error" : undefined} onSubmit={event => { event.preventDefault(); props.onPrepare(); }}>
      <fieldset disabled={props.busy} className="min-w-0 space-y-4">
        <div className="space-y-2"><p className="text-xs font-medium text-on-surface">Đối tượng nhận</p><StyledSelect ariaLabel="Đối tượng nhận" value={props.group === "all" && !groupWasChosen ? "" : props.group} placeholder={BROADCAST_GROUPS[props.source][0].label} options={BROADCAST_GROUPS[props.source]} onChange={value => { setGroupWasChosen(true); props.onGroup(value); }} disabled={props.busy} className="h-10" /></div>
        <label className="block space-y-2 text-xs font-medium text-on-surface">Lọc người nhận<input className={notificationFieldClass} value={props.search} maxLength={100} onChange={event => props.onSearch(event.target.value)} placeholder="Nhập tên, email hoặc số điện thoại để chọn người nhận" /></label>
        <label className="block space-y-2 text-xs font-medium text-on-surface">Tiêu đề<input required className={notificationFieldClass} maxLength={200} value={props.title} onChange={event => props.onTitle(event.target.value)} placeholder="Tiêu đề thông báo..." /></label>
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2"><label htmlFor="notification-content" className="text-xs font-medium text-on-surface">Nội dung</label><div className="flex flex-wrap items-center gap-1.5"><span className="text-xs text-on-surface-variant">Mẫu:</span>{props.templates.map(template => <button key={template.label} type="button" aria-pressed={props.selectedTemplate === template.label} className={cn(smallButton, "border-primary/20 bg-primary/5 text-primary aria-pressed:border-primary aria-pressed:bg-primary/10")} onClick={() => props.onTemplate(template)}>{template.label}</button>)}</div></div>
          {props.invoiceAutomation}
          <textarea id="notification-content" ref={textarea} required rows={5} className={notificationFieldClass} maxLength={10000} value={props.content} onChange={event => props.onContent(event.target.value)} placeholder="Nhập nội dung thông báo..." aria-describedby="notification-variable-help" />
          <div className="space-y-2 rounded-lg border border-outline-variant bg-surface p-3"><p id="notification-variable-help" className="text-xs font-medium text-on-surface">Biến dùng được (Nhấp để chèn)</p><div className="flex flex-wrap gap-1.5">{BROADCAST_VARIABLES[props.source].map(variable => <button key={variable.key} type="button" className={smallButton} onClick={() => insert(variable.key)}><span className="text-primary">{`{${variable.key}}`}</span><span className="text-on-surface-variant"> — {variable.label}</span></button>)}</div></div>
        </div>
        <div className="space-y-2"><p className="text-xs font-medium text-on-surface">Kênh gửi</p><div className="flex flex-wrap items-center gap-4 text-sm"><span className="inline-flex items-center gap-2"><CheckSquare className="size-5 text-primary" aria-hidden="true" /><Mail className="size-4 text-primary" aria-hidden="true" />Email</span><span className="inline-flex items-center gap-1.5 text-xs text-on-surface-variant"><MessageCircle className="size-4" aria-hidden="true" />Zalo OA · Sắp có</span><span className="inline-flex items-center gap-1.5 text-xs text-on-surface-variant"><Smartphone className="size-4" aria-hidden="true" />SMS · Sắp có</span></div></div>
        <div className="space-y-3 border-t border-outline-variant pt-3">
          <label className="flex w-fit cursor-pointer items-center gap-2 text-sm text-on-surface"><input type="checkbox" className="size-4 accent-primary" checked={props.scheduled} onChange={event => props.onScheduled(event.target.checked)} />Hẹn giờ gửi</label>
          {props.scheduled && <div className="space-y-2">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2 text-xs font-medium"><p>Ngày gửi</p><VietnameseDatePicker ariaLabel="Ngày gửi" value={props.sendDay} onChange={props.onSendDay} min={broadcastVietnamDay()} required disabled={props.busy} variant="filter" className="h-10 rounded-lg focus-visible:ring-0" /></div>
              <div className="space-y-2 text-xs font-medium"><p>Giờ gửi</p><VietnameseTimePicker ariaLabel="Giờ gửi" required disabled={props.busy} value={props.sendTime} onChange={props.onSendTime} className="[&_input]:rounded-lg [&_input]:focus-visible:ring-0" /></div>
            </div>
          </div>}
        </div>
      </fieldset>
      {props.error && <p id="notification-form-error" role="alert" className="text-pretty text-sm text-on-surface">{props.error}</p>}
      {props.audienceError && <p role="alert" className="text-pretty text-sm text-on-surface">{props.audienceError}</p>}
      {props.notice && <p role="status" className="text-pretty text-sm text-on-surface">{props.notice}</p>}
      {props.preview && <div className="space-y-3 rounded-lg border border-outline-variant bg-surface p-3">
        <h4 className="flex items-center gap-2 text-balance text-sm font-medium"><Eye className="size-4 text-primary" aria-hidden="true" />Xem trước thông báo</h4>
        <p className="text-xs tabular-nums">{people.length} hồ sơ · {sendable} email sẽ gửi · {people.length - sendable} bỏ qua</p>
        <div className="space-y-2"><p className="text-xs">Xem nội dung của</p><StyledSelect ariaLabel="Xem nội dung của" className="h-10" disabled={props.busy} value={String(props.sample)} options={people.map((person, index) => ({ value: String(index), label: `${person.name} — ${person.email || "Thiếu email"}${person.status === "skipped" ? " (Bỏ qua)" : ""}` }))} onChange={value => props.onSample(Number(value))} /></div>
        {sample && <div className="space-y-2 break-words rounded-lg border border-outline-variant bg-surface-container-lowest p-3 text-sm"><p className="text-pretty font-medium">{sample.subject}</p><p className="whitespace-pre-wrap text-pretty">{sample.text}</p>{sample.error && <p className="text-pretty text-xs text-on-surface-variant">{sample.error}</p>}</div>}
      </div>}
      <footer className="mt-auto flex flex-wrap items-center justify-between gap-3 border-t border-outline-variant pt-3">
        <div className="space-y-1" role="status"><p className="rounded-lg bg-primary/5 px-3 py-2 text-xs tabular-nums text-primary">{props.preview ? `Sẽ gửi đến: ${sendable} địa chỉ email` : props.audienceLoading ? "Đang đếm người nhận…" : props.audience ? `Sẽ gửi đến: ${props.audience.sendable} địa chỉ email` : "Chưa xác định số người nhận"}</p>{props.audience && props.audience.skipped > 0 && <p className="text-xs text-on-surface-variant">{props.audience.skipped} hồ sơ thiếu email hợp lệ hoặc trùng địa chỉ</p>}</div>
        <button type="submit" className={cn(primaryCreateButtonClass, "h-10 rounded-lg text-sm")} disabled={props.busy}><Send className="size-4" aria-hidden="true" />{props.busy ? "Đang kiểm tra…" : props.scheduled ? "Hẹn gửi thông báo" : "Gửi thông báo"}</button>
      </footer>
    </form>
  </section>;
}
