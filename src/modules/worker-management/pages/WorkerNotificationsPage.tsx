import React, { useMemo, useRef, useState } from "react";
import {
  Bell,
  Check,
  CheckCircle2,
  Clock,
  History,
  Loader2,
  Lock,
  Mail,
  MessageCircle,
  Search,
  Send,
  Smartphone,
  Users,
  XCircle,
} from "lucide-react";
import { workerNotificationsApi } from "../api/workerNotifications.api";
import { useWorkers } from "../hooks/useWorkers";
import type { WorkerProjectSummary, WorkerScope } from "../types";
import { getApiErrorMessage } from "../../../utils/errorMessage";
import { toast } from "../../../pages/Toast";
import { HrEmptyIllustration } from "../../../components/hr/HrEmptyIllustration";
import { RoadmapPicker } from "../../student-management/components/ui/RoadmapPicker";
import { cn } from "../../student-management/lib/utils";

type WorkerNotificationChannel = "in-app" | "email";

type NotificationItem = {
  _id?: string;
  id?: string;
  title?: string;
  content?: string;
  subject?: string;
  message?: string;
  recipients?: string;
  recipientCount?: number;
  channels?: string[];
  status?: "sent" | "sending" | "failed";
  createdAt?: string;
};

interface WorkerNotificationTemplate {
  name: string;
  title: string;
  content: string;
}

const DEFAULT_RECIPIENT = "Tất cả lao động";

const WORKER_TEMPLATES: WorkerNotificationTemplate[] = [
  {
    name: "Lịch ca làm",
    title: "THÔNG BÁO LỊCH LÀM VIỆC - {ten}",
    content:
      "Xin chào {ten},\nBan quản lý thông báo lịch làm việc sắp tới của bạn tại {du_an}. Vui lòng có mặt đúng giờ và chấm công đầy đủ theo quy định.",
  },
  {
    name: "Nhắc hợp đồng",
    title: "NHẮC GIA HẠN HỢP ĐỒNG LAO ĐỘNG - {ten}",
    content:
      "Xin chào {ten},\nHợp đồng lao động của bạn sắp đến hạn. Vui lòng liên hệ bộ phận nhân sự để hoàn tất thủ tục gia hạn và bổ sung hồ sơ cần thiết.",
  },
  {
    name: "Chấm công",
    title: "XÁC NHẬN BẢNG CHẤM CÔNG THÁNG - {ten}",
    content:
      "Xin chào {ten},\nĐề nghị bạn kiểm tra lại dữ liệu chấm công trong kỳ và phản hồi cho quản lý trực tiếp nếu có sai sót trước khi chốt công.",
  },
  {
    name: "Thông báo chung",
    title: "THÔNG BÁO TỪ BAN QUẢN LÝ",
    content:
      "Xin chào {ten},\nBan quản lý gửi đến bạn thông báo quan trọng liên quan đến hoạt động làm việc. Vui lòng đọc kỹ và phối hợp thực hiện.",
  },
];

const WORKER_VARIABLES = [
  { name: "ten", label: "Tên lao động" },
  { name: "sdt", label: "Số điện thoại" },
  { name: "email", label: "Email" },
  { name: "loai", label: "Loại lao động" },
  { name: "du_an", label: "Dự án" },
] as const;

function formatNotificationTime(value?: string): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function formatChannelLabel(channel: string): string {
  if (channel === "in-app") return "Hệ thống";
  if (channel === "email") return "Email";
  return channel;
}

function formatRecipientLabel(recipients?: string): string {
  if (!recipients || recipients === "all") return DEFAULT_RECIPIENT;
  return recipients;
}

export function WorkerNotificationsPage({
  canManage = true,
  scope,
  projects = [],
}: {
  canManage?: boolean;
  scope?: WorkerScope;
  projects?: WorkerProjectSummary[];
}) {
  const { workers } = useWorkers(scope);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [recipientFilter, setRecipientFilter] = useState(DEFAULT_RECIPIENT);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [channels, setChannels] = useState<WorkerNotificationChannel[]>(["in-app"]);
  const [historySearch, setHistorySearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const load = React.useCallback(async (withSpinner = true) => {
    if (withSpinner) setLoading(true);
    try {
      const data = await workerNotificationsApi.list();
      setItems(Array.isArray(data) ? (data as NotificationItem[]) : []);
    } catch (e) {
      toast.error(getApiErrorMessage(e, "Không thể tải thông báo"));
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    let active = true;
    workerNotificationsApi
      .list()
      .then((data) => {
        if (active) setItems(Array.isArray(data) ? (data as NotificationItem[]) : []);
      })
      .catch((e) => {
        if (active) toast.error(getApiErrorMessage(e, "Không thể tải thông báo"));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const recipientOptions = useMemo(() => {
    const base = [
      { value: DEFAULT_RECIPIENT, label: DEFAULT_RECIPIENT },
      { value: "Lao động đang hoạt động", label: "Lao động đang hoạt động" },
      { value: "Lao động đang giao việc", label: "Lao động đang giao việc" },
      { value: "Lao động chính thức", label: "Lao động chính thức" },
      { value: "Lao động thời vụ", label: "Lao động thời vụ" },
      { value: "Lao động nước ngoài", label: "Lao động nước ngoài" },
    ];
    const projectOptions = projects
      .filter((project) => project.name?.trim())
      .map((project) => {
        const label = `Dự án: ${project.name.trim()}`.slice(0, 100);
        return { value: label, label };
      });
    return [...base, ...projectOptions];
  }, [projects]);

  const estimatedRecipientCount = useMemo(() => {
    if (!scope) return null;
    if (recipientFilter === DEFAULT_RECIPIENT) return workers.length;
    if (recipientFilter === "Lao động đang hoạt động") {
      return workers.filter((w) => w.status === "active").length;
    }
    if (recipientFilter === "Lao động đang giao việc") {
      return workers.filter((w) => w.status === "placed").length;
    }
    if (recipientFilter === "Lao động chính thức") {
      return workers.filter((w) => w.laborType === "official").length;
    }
    if (recipientFilter === "Lao động thời vụ") {
      return workers.filter((w) => w.laborType === "seasonal").length;
    }
    if (recipientFilter === "Lao động nước ngoài") {
      return workers.filter((w) => w.laborType === "foreign").length;
    }
    if (recipientFilter.startsWith("Dự án: ")) {
      const selectedProjectIds = new Set(projects
        .filter((project) => `Dự án: ${project.name.trim()}`.slice(0, 100) === recipientFilter)
        .map((project) => project.id));
      return workers.filter((w) =>
        (w.projectIds || []).some((id) => selectedProjectIds.has(id)),
      ).length;
    }
    return workers.length;
  }, [recipientFilter, scope, workers, projects]);

  const filteredHistory = useMemo(() => {
    const query = historySearch.trim().toLowerCase();
    if (!query) return items;
    return items.filter((item) => {
      const haystack = `${item.title || item.subject || ""} ${item.content || item.message || ""} ${item.recipients || ""}`.toLowerCase();
      return haystack.includes(query);
    });
  }, [historySearch, items]);

  const toggleChannel = (channel: WorkerNotificationChannel) => {
    setChannels((prev) => {
      if (prev.includes(channel)) {
        if (prev.length === 1) {
          toast.info("Cần chọn ít nhất 1 kênh gửi thông báo.");
          return prev;
        }
        return prev.filter((item) => item !== channel);
      }
      return [...prev, channel];
    });
  };

  const applyTemplate = (template: WorkerNotificationTemplate) => {
    setTitle(template.title);
    setContent(template.content);
  };

  const insertVariable = (varName: string) => {
    const token = `{${varName}}`;
    const textarea = textareaRef.current;
    if (!textarea) {
      setContent((prev) => `${prev}${token}`);
      return;
    }
    const start = textarea.selectionStart ?? content.length;
    const end = textarea.selectionEnd ?? content.length;
    const next = content.slice(0, start) + token + content.slice(end);
    setContent(next);
    requestAnimationFrame(() => {
      textarea.focus();
      const cursor = start + token.length;
      textarea.setSelectionRange(cursor, cursor);
    });
  };

  const send = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!title.trim() || !content.trim()) {
      toast.warning("Vui lòng nhập đầy đủ tiêu đề và nội dung thông báo.");
      return;
    }
    setSending(true);
    try {
      await workerNotificationsApi.create({
        title: title.trim(),
        content: content.trim(),
        recipients: recipientFilter.slice(0, 100),
        channels,
      });
      toast.success("Đã gửi thông báo thành công.");
      setTitle("");
      setContent("");
      await load();
    } catch (e) {
      toast.error(getApiErrorMessage(e, "Không thể gửi thông báo"));
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className={cn("grid grid-cols-1 gap-4", canManage && "lg:grid-cols-2")}>
        {/* Compose Card */}
        {canManage && (
          <section className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-3">
              <div className="rounded-lg bg-sky-50 p-1.5 text-cyan-600">
                <Send className="h-4 w-4" aria-hidden="true" />
              </div>
              <h2 className="text-sm font-medium text-slate-800">Soạn thông báo</h2>
            </div>

            <form onSubmit={(event) => void send(event)} className="flex flex-1 flex-col space-y-4 p-4">
              {/* Recipient Group */}
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-600">Đối tượng nhận</label>
                <RoadmapPicker
                  ariaLabel="Đối tượng nhận"
                  value={recipientFilter}
                  placeholder={DEFAULT_RECIPIENT}
                  allowClear={false}
                  options={recipientOptions}
                  onChange={(value) => setRecipientFilter(value || DEFAULT_RECIPIENT)}
                />
              </div>

              {/* Title */}
              <div className="space-y-1">
                <label htmlFor="worker-notif-title" className="block text-xs font-medium text-slate-600">
                  Tiêu đề
                </label>
                <input
                  id="worker-notif-title"
                  aria-label="Tiêu đề"
                  type="text"
                  maxLength={200}
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  placeholder="Tiêu đề thông báo..."
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm font-normal text-slate-700 outline-none transition-colors focus:border-cyan-500 focus:ring-2 focus:ring-cyan-100"
                />
              </div>

              {/* Content & Templates */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor="worker-notif-content" className="block text-xs font-medium text-slate-600">
                    Nội dung
                  </label>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-normal text-slate-500">Mẫu:</span>
                    <div className="flex flex-wrap gap-1">
                      {WORKER_TEMPLATES.map((tpl) => (
                        <button
                          key={tpl.name}
                          type="button"
                          onClick={() => applyTemplate(tpl)}
                          className="rounded-md border border-cyan-100 bg-cyan-50 px-2 py-1 text-[11px] font-medium text-cyan-700 transition-colors hover:bg-cyan-600 hover:text-white"
                        >
                          {tpl.name}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <textarea
                  id="worker-notif-content"
                  ref={textareaRef}
                  aria-label="Nội dung"
                  rows={5}
                  maxLength={10000}
                  value={content}
                  onChange={(event) => setContent(event.target.value)}
                  placeholder="Nhập nội dung thông báo..."
                  className="min-h-[120px] w-full resize-y rounded-lg border border-slate-200 bg-white p-3 text-sm font-normal text-slate-700 outline-none transition-colors focus:border-cyan-500 focus:ring-2 focus:ring-cyan-100"
                />

                {/* Insertable Variables */}
                <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3">
                  <p className="mb-2 text-xs font-medium text-slate-600">Biến dùng được (Nhấp để chèn)</p>
                  <div className="flex flex-wrap gap-1.5">
                    {WORKER_VARIABLES.map((variable) => (
                      <button
                        key={variable.name}
                        type="button"
                        onClick={() => insertVariable(variable.name)}
                        title="Nhấp để chèn biến này vào nội dung"
                        className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 transition-colors hover:border-cyan-200 hover:bg-cyan-50/40"
                      >
                        <span className="text-[11px] font-medium leading-none text-cyan-600">
                          {`{${variable.name}}`}
                        </span>
                        <span className="text-[11px] font-normal text-slate-600">- {variable.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Channels */}
              <div className="space-y-2.5">
                <label className="block text-xs font-medium text-slate-600">Kênh gửi</label>
                <div className="flex flex-wrap items-center gap-4">
                  <button
                    type="button"
                    onClick={() => toggleChannel("in-app")}
                    className="group flex cursor-pointer items-center gap-2"
                  >
                    <div
                      className={cn(
                        "flex h-5 w-5 items-center justify-center rounded-md border transition-all",
                        channels.includes("in-app")
                          ? "border-cyan-600 bg-cyan-600"
                          : "border-slate-300 group-hover:border-slate-400",
                      )}
                    >
                      {channels.includes("in-app") && <Check className="h-3.5 w-3.5 text-white" />}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Bell className="h-4 w-4 text-cyan-600" aria-hidden="true" />
                      <span className="text-sm font-medium text-slate-700">Hệ thống</span>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => toggleChannel("email")}
                    className="group flex cursor-pointer items-center gap-2"
                  >
                    <div
                      className={cn(
                        "flex h-5 w-5 items-center justify-center rounded-md border transition-all",
                        channels.includes("email")
                          ? "border-cyan-600 bg-cyan-600"
                          : "border-slate-300 group-hover:border-slate-400",
                      )}
                    >
                      {channels.includes("email") && <Check className="h-3.5 w-3.5 text-white" />}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Mail className="h-4 w-4 text-rose-500" aria-hidden="true" />
                      <span className="text-sm font-medium text-slate-700">Email</span>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => toast.info("Kênh Zalo OA đang được phát triển và sẽ sớm ra mắt.")}
                    className="flex cursor-pointer items-center gap-2 opacity-60 transition-opacity hover:opacity-80"
                    title="Tính năng đang phát triển"
                  >
                    <div className="flex h-5 w-5 items-center justify-center rounded-md border border-slate-300 bg-slate-50">
                      <Lock className="h-2.5 w-2.5 text-slate-400" aria-hidden="true" />
                    </div>
                    <div className="flex items-center gap-1.5">
                      <MessageCircle className="h-4 w-4 text-blue-400" aria-hidden="true" />
                      <span className="text-sm font-medium text-slate-500">Zalo OA</span>
                      <span className="rounded-md border border-amber-100 bg-amber-50 px-1.5 py-0.5 text-[10px] font-normal text-amber-700">
                        Sắp có
                      </span>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => toast.info("Kênh SMS đang được phát triển và sẽ sớm ra mắt.")}
                    className="flex cursor-pointer items-center gap-2 opacity-60 transition-opacity hover:opacity-80"
                    title="Tính năng đang phát triển"
                  >
                    <div className="flex h-5 w-5 items-center justify-center rounded-md border border-slate-300 bg-slate-50">
                      <Lock className="h-2.5 w-2.5 text-slate-400" aria-hidden="true" />
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Smartphone className="h-4 w-4 text-slate-400" aria-hidden="true" />
                      <span className="text-sm font-medium text-slate-500">SMS</span>
                      <span className="rounded-md border border-amber-100 bg-amber-50 px-1.5 py-0.5 text-[10px] font-normal text-amber-700">
                        Sắp có
                      </span>
                    </div>
                  </button>
                </div>
              </div>

              {/* Footer Summary & Submit */}
              <div className="mt-auto flex flex-col items-center justify-between gap-2 border-t border-slate-100 pt-3 sm:flex-row">
                {estimatedRecipientCount !== null ? (
                  <p className="rounded-lg bg-cyan-50 px-3 py-2 text-xs font-normal text-cyan-700">
                    Sẽ gửi đến: <span className="font-medium">{estimatedRecipientCount} lao động</span>
                  </p>
                ) : (
                  <span className="text-xs text-slate-500">Đối tượng: {recipientFilter}</span>
                )}
                <button
                  type="submit"
                  disabled={sending}
                  className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-primary px-4 text-sm font-medium text-on-primary transition-colors hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {sending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Send className="h-4 w-4" aria-hidden="true" />}
                  {sending ? "Đang gửi..." : "Gửi thông báo"}
                </button>
              </div>
            </form>
          </section>
        )}

        {/* History Card */}
        <section className="flex min-h-[420px] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
            <div className="flex items-center gap-2">
              <div className="rounded-lg bg-orange-50 p-1.5 text-orange-600">
                <History className="h-4 w-4" aria-hidden="true" />
              </div>
              <h2 className="text-sm font-medium text-slate-800">Lịch sử thông báo</h2>
              {items.length > 0 && (
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                  {items.length}
                </span>
              )}
            </div>

            {items.length > 0 && (
              <div className="relative w-full sm:w-52">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                <input
                  type="text"
                  aria-label="Tìm trong lịch sử thông báo"
                  value={historySearch}
                  onChange={(event) => setHistorySearch(event.target.value)}
                  placeholder="Tìm thông báo..."
                  className="h-8 w-full rounded-lg border border-slate-200 bg-slate-50/70 pl-8 pr-2.5 text-xs text-slate-700 outline-none focus:border-cyan-500 focus:bg-white"
                />
              </div>
            )}
          </div>

          <div className="flex flex-1 flex-col overflow-y-auto p-4">
            {loading ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-2 py-12 text-slate-400">
                <Loader2 className="h-6 w-6 animate-spin" aria-hidden="true" />
                <p className="text-xs font-medium">Đang tải lịch sử...</p>
              </div>
            ) : items.length === 0 ? (
              <div className="flex min-h-40 flex-1 flex-col items-center justify-center py-8 text-center">
                <HrEmptyIllustration kind="notification" />
                <p className="mt-1 text-pretty text-sm text-on-surface-variant">Chưa có thông báo.</p>
              </div>
            ) : filteredHistory.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center py-8 text-center">
                <p className="text-sm text-slate-500">Không tìm thấy thông báo phù hợp.</p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {filteredHistory.map((item, index) => {
                  const status = item.status || "sent";
                  const timeText = formatNotificationTime(item.createdAt);
                  const itemChannels = item.channels?.length ? item.channels : ["in-app"];
                  return (
                    <article
                      key={item._id || item.id || `${item.title}-${index}`}
                      className="rounded-lg border border-slate-200/80 bg-slate-50/40 p-3.5 transition-colors hover:border-cyan-200 hover:bg-white"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="text-balance text-sm font-semibold text-slate-800">
                          {item.title || item.subject || "Thông báo"}
                        </h3>
                        <span
                          className={cn(
                            "inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium",
                            status === "failed"
                              ? "bg-rose-50 text-rose-600"
                              : status === "sending"
                              ? "bg-amber-50 text-amber-700"
                              : "bg-emerald-50 text-emerald-700",
                          )}
                        >
                          {status === "failed" ? (
                            <XCircle className="h-3 w-3" aria-hidden="true" />
                          ) : status === "sending" ? (
                            <Clock className="h-3 w-3" aria-hidden="true" />
                          ) : (
                            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                          )}
                          {status === "failed" ? "Thất bại" : status === "sending" ? "Đang gửi" : "Đã gửi"}
                        </span>
                      </div>

                      <p className="mt-1.5 whitespace-pre-wrap text-pretty text-sm text-slate-600">
                        {item.content || item.message}
                      </p>

                      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2 text-[11px] text-slate-500">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-0.5 border border-slate-200/80">
                            <Users className="h-3 w-3 text-slate-400" aria-hidden="true" />
                            {formatRecipientLabel(item.recipients)}
                            {typeof item.recipientCount === "number" && ` (${item.recipientCount})`}
                          </span>
                          {itemChannels.map((ch) => (
                            <span
                              key={ch}
                              className="rounded-md bg-cyan-50 px-2 py-0.5 font-medium text-cyan-700"
                            >
                              {formatChannelLabel(ch)}
                            </span>
                          ))}
                        </div>
                        {timeText && (
                          <time dateTime={item.createdAt} className="tabular-nums text-slate-400">
                            {timeText}
                          </time>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
