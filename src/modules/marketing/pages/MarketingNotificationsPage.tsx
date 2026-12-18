import { useEffect, useRef, useState } from "react";
import { useAuth } from "../../../context/AuthContext";
import { useBranchOptional } from "../../../context/BranchContext";
import { ConfirmDialog } from "../../../components/common/ConfirmDialog";
import { StyledSelect } from "../../../components/common/StyledSelect";
import { NotificationForm } from "../components/NotificationForm";
import { NotificationHistory } from "../components/NotificationHistory";
import { cn } from "../../student-management/lib/utils";
import { ApiClientError } from "../../../services/apiClientError";
import { isModuleEnabled } from "../../../config/modules";
import { broadcastApi, type Broadcast, type BroadcastSource, type BroadcastAudience } from "../api/broadcast.api";
import { broadcastScheduledAt, broadcastVietnamDay } from "../../../../shared/marketing-broadcast";
import { formatAssistantTemporalValue } from "../../../shared/assistant-date";
import { RetailInvoiceAutomation } from "../components/RetailInvoiceAutomation";

const sources: Array<{ value: BroadcastSource; label: string }> = [
  { value: "retail", label: "Khách hàng bán lẻ" }, { value: "student", label: "Học viên" }, { value: "worker", label: "Lao động" },
];
const templates: Record<BroadcastSource, Array<{ label: string; title: string; content: string }>> = {
  retail: [
    { label: "Thông báo chung", title: "Thông báo dành cho {ten}", content: "Xin chào {ten},\nChúng tôi xin gửi đến bạn thông báo sau:\n" },
    { label: "Ưu đãi", title: "Ưu đãi dành cho {ten}", content: "Xin chào {ten},\nCửa hàng xin giới thiệu chương trình ưu đãi mới:\n" },
    { label: "Cảm ơn sau hóa đơn", title: "Cảm ơn {ten} đã mua hàng", content: "Chào {ten},\nCửa hàng cảm ơn quý khách đã tin tưởng mua hàng.\nRất mong được phục vụ quý khách lần sau!" },
    { label: "Chúc mừng sinh nhật", title: "Chúc mừng sinh nhật {ten}!", content: "Chào {ten},\nCửa hàng kính chúc quý khách một ngày sinh nhật thật vui vẻ và hạnh phúc.\nCảm ơn quý khách đã đồng hành cùng chúng tôi!" },
    { label: "Lễ Tết", title: "Lời chúc dành cho {ten}", content: "Chào {ten},\nNhân dịp lễ Tết, cửa hàng kính chúc quý khách và gia đình thật nhiều sức khỏe và may mắn." },
    { label: "Nhắc khách cũ", title: "Cửa hàng nhớ {ten}!", content: "Chào {ten},\nĐã lâu quý khách chưa ghé cửa hàng. Chúng tôi rất mong được phục vụ quý khách trở lại.\nVui lòng liên hệ cửa hàng để biết thêm các chương trình ưu đãi hiện có." },
  ],
  student: [
    { label: "Nhắc phí", title: "Nhắc học phí — {ten}", content: "Xin chào {ten},\nHọc phí còn lại của bạn là {sotien}.\n{nhac_dong_phi}\nVui lòng liên hệ bộ phận học vụ nếu cần hỗ trợ." },
    { label: "Lịch thi", title: "Thông báo lịch thi — {ten}", content: "Xin chào {ten},\nTrung tâm xin thông báo lịch thi hạng {hang} vào ngày {ngaythi}.\nVui lòng chuẩn bị giấy tờ cần thiết và có mặt đúng giờ." },
    { label: "Học lại", title: "Thông báo học lại — {ten}", content: "Xin chào {ten},\nVui lòng liên hệ bộ phận học vụ để được hướng dẫn đăng ký lịch học lại và chuẩn bị cho kỳ thi tiếp theo." },
  ],
  worker: [
    { label: "Lịch ca làm", title: "Thông báo lịch làm việc — {ten}", content: "Xin chào {ten},\nBan quản lý xin thông báo lịch làm việc sắp tới.\nThời gian: \nĐịa điểm: \nVui lòng có mặt đúng giờ và chấm công đầy đủ." },
    { label: "Nhắc hợp đồng", title: "Thông báo hợp đồng — {ten}", content: "Xin chào {ten},\nVui lòng liên hệ bộ phận nhân sự để kiểm tra và hoàn tất thủ tục hợp đồng lao động." },
    { label: "Chấm công", title: "Xác nhận chấm công — {ten}", content: "Xin chào {ten},\nVui lòng kiểm tra bảng chấm công trong kỳ và phản hồi cho quản lý trực tiếp nếu có sai sót." },
    { label: "Thông báo chung", title: "Thông báo từ ban quản lý", content: "Xin chào {ten},\nBan quản lý xin gửi đến bạn thông báo sau:\n" },
  ],
};

export default function MarketingNotificationsPage({ initialSource }: { initialSource?: BroadcastSource }) {
  const { userProfile } = useAuth();
  const branch = useBranchOptional();
  const admin = ["admin", "superadmin"].includes(userProfile?.role || "");
  const permissions = userProfile?.permissions || [];
  const has = (...codes: string[]) => admin || permissions.includes("*") || codes.some(code => permissions.includes(code));
  const available = sources.filter(source => (userProfile?.role === "superadmin" || isModuleEnabled(userProfile?.enabledModules, source.value)) && (source.value === "retail" ? has("customer:read", "customer:manage", "pos:manage") : has("people:read", "people:manage")));
  const [chosen, setChosen] = useState<BroadcastSource>(() => {
    const requested = new URLSearchParams(window.location.search).get("source");
    return initialSource || sources.find(item => item.value === requested)?.value || "retail";
  });
  useEffect(() => {
    const syncSource = () => queueMicrotask(() => {
      const requested = new URLSearchParams(window.location.search).get("source");
      const match = sources.find(item => item.value === requested);
      if (match) setChosen(match.value);
    });
    window.addEventListener("popstate", syncSource);
    return () => window.removeEventListener("popstate", syncSource);
  }, []);
  const source = available.some(item => item.value === chosen) ? chosen : available[0]?.value;
  const branchId = branch?.activeBranchId || userProfile?.branchId || "";
  const canManage = source === "retail" ? has("customer:manage", "pos:manage") : has("people:manage");
  if (!source) return <p className="p-4 text-sm text-on-surface-variant">Bạn chưa có quyền truy cập nguồn người nhận thông báo.</p>;
  return <div className="space-y-4 text-on-surface">
    <h2 className="sr-only">Thông báo</h2>
    <div className="max-w-sm space-y-2"><p className="text-sm">Nguồn người nhận</p><StyledSelect ariaLabel="Nguồn người nhận" className="h-10" value={source} options={available} onChange={value => {
      setChosen(value as BroadcastSource);
      const url = new URL(window.location.href);
      url.searchParams.set("source", value);
      window.history.replaceState(null, "", url.toString());
    }} /></div>
    {!branchId ? <p role="status" className="text-pretty text-sm">Vui lòng chọn chi nhánh trên thanh đầu trang để xem và gửi thông báo.</p> : <NotificationComposer key={`${userProfile?.companyCode}:${source}:${branchId}`} source={source} branchId={branchId} canManage={canManage}
      invoiceAutomationAccess={source === "retail" && (userProfile?.role === "superadmin" || isModuleEnabled(userProfile?.enabledModules, "marketing")) && has("marketing:read", "marketing:manage") ? { canManage: has("marketing:manage") } : undefined} />}
  </div>;
}

export function NotificationComposer({ source, branchId, canManage, invoiceAutomationAccess }: { source: BroadcastSource; branchId: string; canManage: boolean; invoiceAutomationAccess?: { canManage: boolean } }) {
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [search, setSearch] = useState("");
  const [group, setGroup] = useState("all");
  const [selectedTemplate, setSelectedTemplate] = useState("");
  const [invoiceOpened, setInvoiceOpened] = useState(false);
  const [scheduled, setScheduled] = useState(false);
  const [sendDay, setSendDay] = useState(() => broadcastVietnamDay());
  const [sendTime, setSendTime] = useState("08:00");
  const [audience, setAudience] = useState<BroadcastAudience>();
  const [audienceLoading, setAudienceLoading] = useState(true);
  const [audienceError, setAudienceError] = useState("");
  const [preview, setPreview] = useState<Broadcast>();
  const [sample, setSample] = useState(0);
  const [history, setHistory] = useState<Broadcast[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [historyError, setHistoryError] = useState("");
  const [notice, setNotice] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [revision, setRevision] = useState(0);
  const requestKey = useRef("");
  const lock = useRef(false);
  const sendAt = scheduled ? broadcastScheduledAt(sendDay, sendTime) : null;
  const input = { title, content, search, group, sendAt };
  const invalidate = () => { setPreview(undefined); setSample(0); requestKey.current = ""; setNotice(""); setError(""); };
  useEffect(() => {
    let active = true;
    setAudienceLoading(true); setAudience(undefined); setAudienceError("");
    const timer = setTimeout(() => {
      void broadcastApi.audience(source, branchId, group, search).then(data => { if (active) setAudience(data); })
        .catch(reason => { if (active) setAudienceError(reason instanceof Error ? reason.message : "Không đếm được người nhận."); })
        .finally(() => { if (active) setAudienceLoading(false); });
    }, 250);
    return () => { active = false; clearTimeout(timer); };
  }, [source, branchId, group, search, revision]);
  useEffect(() => {
    let active = true;
    let pending = false;
    const load = async () => {
      if (pending) return;
      pending = true;
      try { const data = await broadcastApi.list(source, branchId); if (active) { setHistory(data); setHistoryError(""); } }
      catch (reason) { if (active) setHistoryError(reason instanceof Error ? reason.message : "Không tải được lịch sử gửi."); }
      finally { pending = false; if (active) setLoading(false); }
    };
    void load();
    const timer = setInterval(() => { if (!document.hidden) void load(); }, 5_000);
    return () => { active = false; clearInterval(timer); };
  }, [source, branchId, revision]);
  const prepare = async () => {
    if (lock.current) return;
    if (scheduled && (!sendAt || new Date(sendAt).valueOf() <= Date.now())) { setError("Vui lòng chọn ngày và giờ gửi ở tương lai (giờ Việt Nam)."); return; }
    lock.current = true; setBusy(true); setError("");
    requestKey.current ||= crypto.randomUUID();
    try { setPreview(await broadcastApi.preview(source, branchId, { ...input, requestKey: requestKey.current })); setSample(0); setConfirm(true); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Không tạo được bản xem trước."); }
    finally { lock.current = false; setBusy(false); }
  };
  const send = async () => {
    if (!preview || lock.current) return;
    lock.current = true; setBusy(true); setError("");
    try {
      await broadcastApi.send(source, branchId, preview._id);
      setConfirm(false); setPreview(undefined); setTitle(""); setContent(""); requestKey.current = "";
      setNotice(preview.sendAt ? `Đã hẹn gửi lúc ${formatAssistantTemporalValue(preview.sendAt)} (giờ Việt Nam). Hệ thống tự gửi khi đến giờ, kể cả khi bạn đóng trang.` : "Đã tiếp nhận đợt gửi. Hệ thống tiếp tục gửi khi bạn đóng trang; xem kết quả từng người trong lịch sử.");
      setScheduled(false);
      setRevision(value => value + 1);
    } catch (reason) {
      if (reason instanceof ApiClientError && [404, 409].includes(reason.status)) { setPreview(undefined); requestKey.current = ""; setConfirm(false); }
      setError(reason instanceof Error ? reason.message : "Chưa xác nhận được đợt gửi. Thử lại cùng bản xem trước để tránh trùng.");
    }
    finally { lock.current = false; setBusy(false); }
  };
  const recipients = preview?.recipients || [];
  const sendable = recipients.filter(person => person.status === "queued").length;
  return <div className={cn("grid min-w-0 items-start gap-4", canManage && "lg:grid-cols-2")}>
    {canManage && <NotificationForm source={source} title={title} content={content} search={search} group={group} templates={templates[source]} busy={busy} error={error} notice={notice} audience={audience} audienceLoading={audienceLoading} audienceError={audienceError} preview={preview} sample={sample}
      selectedTemplate={selectedTemplate}
      invoiceAutomation={source === "retail" && invoiceOpened && invoiceAutomationAccess ? <div hidden={selectedTemplate !== "Cảm ơn sau hóa đơn"}><RetailInvoiceAutomation canManage={invoiceAutomationAccess.canManage} /></div> : undefined}
      scheduled={scheduled} sendDay={sendDay} sendTime={sendTime}
      onScheduled={value => { invalidate(); setScheduled(value); }} onSendDay={value => { invalidate(); setSendDay(value); }} onSendTime={value => { invalidate(); setSendTime(value); }}
      onTitle={value => { invalidate(); setTitle(value); }} onContent={value => { invalidate(); setContent(value); }} onSearch={value => { invalidate(); setSearch(value); }} onGroup={value => { invalidate(); setGroup(value); }}
      onTemplate={template => { invalidate(); setSelectedTemplate(template.label); if (source === "retail" && template.label === "Cảm ơn sau hóa đơn") setInvoiceOpened(true); setTitle(template.title); setContent(template.content); if (source === "student" && template.label === "Nhắc phí") setGroup("debt"); }} onSample={setSample} onPrepare={() => void prepare()} />}
    <NotificationHistory history={history} loading={loading} error={historyError} onRefresh={() => setRevision(value => value + 1)} />
    <ConfirmDialog appearance="erp" native isOpen={confirm} isSubmitting={busy} title="Xác nhận gửi thông báo" description={`${preview?.sendAt ? `Hẹn gửi lúc ${formatAssistantTemporalValue(preview.sendAt)} (giờ Việt Nam)` : "Gửi email"} đến ${sendable} địa chỉ hợp lệ trong chi nhánh đã chọn. ${recipients.length - sendable} hồ sơ sẽ được bỏ qua. Thư đã gửi không thể thu hồi.`} confirmLabel={preview?.sendAt ? "Xác nhận hẹn gửi" : "Xác nhận gửi"} icon="question" error={error} onClose={() => { if (!busy) setConfirm(false); }} onConfirm={send} />
  </div>;
}
