import React from "react";
import { ChevronLeft, ChevronRight, RefreshCw, SlidersHorizontal } from "lucide-react";
import { ErpModal } from "../../../components/common/ErpModal";
import { ErpInput, ErpPrimaryButton, ErpSelect } from "../../../modules/student-management/components/Erp/ErpUI";
import { cn } from "../../../modules/student-management/lib/utils";
import { activityMonitorService, type ActivityMonitorFilters, type MonitorAccount, type MonitorEvent, type MonitorSnapshot } from "../../../services/activityMonitorService";
import { useDebouncedValue } from "../../../hooks/useDebouncedValue";

type Company = { code: string; name: string };
type Props = { company: Company; filters: ActivityMonitorFilters; onClose: () => void };
type CompanyFilters = Pick<ActivityMonitorFilters, "from" | "to" | "category" | "result" | "search" | "userId">;

const buttonClass = "bg-primary text-on-primary hover:bg-primary/90 active:bg-primary/90 active:scale-100 transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";
const secondaryClass = cn(buttonClass, "border border-outline-variant bg-surface-container-low text-on-surface hover:bg-surface-container-high active:bg-surface-container-high");
const fieldClass = "bg-surface-container-lowest border-outline-variant text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:ring-primary/20";
const dateLabel = (date: string) => new Date(date).toLocaleString("vi-VN");
const categories = [
  ["authentication", "Đăng nhập / Đăng xuất"], ["data", "Thay đổi dữ liệu"], ["security", "Bảo mật và quyền"],
  ["business", "Nghiệp vụ"], ["configuration", "Cấu hình"], ["view", "Xem dữ liệu qua API"],
  ["search", "Tìm kiếm"], ["communication", "Trao đổi"],
] as const;
const categoryLabels: Record<MonitorEvent["category"], string> = {
  authentication: "Đăng nhập / Đăng xuất", data: "Thay đổi dữ liệu", security: "Bảo mật và quyền",
  business: "Nghiệp vụ", configuration: "Cấu hình", view: "Xem dữ liệu qua API",
  search: "Tìm kiếm", communication: "Trao đổi",
};

function formatPayload(value: unknown, pretty = false) {
  if (value === undefined) return "Chưa được ghi nhận";
  if (typeof value === "string") return value;
  try { return JSON.stringify(value, null, pretty ? 2 : 0) ?? String(value); }
  catch { return String(value); }
}

function PayloadDetail({ label, value }: { label: string; value: unknown }) {
  return <section className="min-w-0 space-y-2">
    <h4 className="text-sm font-semibold">{label}</h4>
    {value === undefined ? <p className="rounded-lg bg-surface-container-low p-3 text-sm text-on-surface-variant">Chưa có dữ liệu được ghi nhận cho sự kiện này.</p>
      : <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-surface-container-low p-3 font-mono text-xs text-on-surface">{formatPayload(value, true)}</pre>}
  </section>;
}

function EventDetails({ event }: { event: MonitorEvent }) {
  const [open, setOpen] = React.useState(false);
  const values = [
    ["Tài khoản", event.actorEmail || event.userId], ["Mã tài khoản", event.userId], ["Vai trò", event.actorRole],
    ["Doanh nghiệp", event.companyCode], ["Chi nhánh", event.branchId], ["Thời gian", dateLabel(event.occurredAt)],
    ["Mã hành động", event.actionType], ["Đối tượng", event.entityId], ["Phương thức", event.method],
    ["Đường dẫn", event.route], ["Kết quả HTTP", event.statusCode], ["Thiết bị", event.deviceSummary],
    ["IP truy cập", event.sourceIp], ["Thời gian xử lý", event.durationMs != null ? `${event.durationMs} ms` : undefined],
    ["Mã đối soát", event.correlationId], ["Mã sự kiện", event.eventId],
  ];
  return <>
    <button type="button" aria-haspopup="dialog" aria-expanded={open} aria-label={`Xem chi tiết thao tác: ${event.description}`} onClick={() => setOpen(true)} className="mt-1 w-fit rounded py-0.5 text-xs text-primary underline focus-visible:outline-2 focus-visible:outline-primary">Xem chi tiết</button>
    {open && <ErpModal native title="Chi tiết thao tác" maxWidth="max-w-4xl" className="space-y-4" onClose={() => setOpen(false)}>
      <div>
        <p className="text-sm font-medium text-on-surface">{event.description}</p>
        <p className="mt-1 text-xs text-on-surface-variant">Popup hiển thị toàn bộ Input/Output đã lưu; trường nhạy cảm được che và dữ liệu quá lớn có thể đã được rút gọn. Sự kiện cũ có thể chưa có dữ liệu này.</p>
      </div>
      <dl className="grid gap-x-6 gap-y-3 rounded-xl border border-outline-variant bg-surface-container-low p-4 sm:grid-cols-2">
        {values.filter(([, value]) => value != null && value !== "").map(([label, value]) => <div key={label} className="min-w-0"><dt className="text-xs font-medium text-on-surface-variant">{label}</dt><dd className="mt-0.5 break-words text-sm text-on-surface">{value}</dd></div>)}
      </dl>
      <div className="grid gap-4 lg:grid-cols-2">
        <PayloadDetail label="Input (đầu vào)" value={event.input} />
        <PayloadDetail label="Output (đầu ra)" value={event.output} />
      </div>
    </ErpModal>}
  </>;
}

function CompanyActivityFiltersDialog({
  companyCode, baseFilters, filters, selectedAccount, onApply, onClose,
}: {
  companyCode: string;
  baseFilters: CompanyFilters;
  filters: CompanyFilters;
  selectedAccount: MonitorAccount | null;
  onApply: (filters: CompanyFilters, account: MonitorAccount | null) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = React.useState(filters);
  const [draftAccount, setDraftAccount] = React.useState(selectedAccount);
  const [accountSearch, setAccountSearch] = React.useState("");
  const debouncedAccountSearch = useDebouncedValue(accountSearch);
  const [accounts, setAccounts] = React.useState<MonitorAccount[]>([]);
  const [accountsLoading, setAccountsLoading] = React.useState(true);
  const [accountsError, setAccountsError] = React.useState("");
  const [accountsRevision, setAccountsRevision] = React.useState(0);

  const shownAccounts = draftAccount && !accounts.some((account) => account._id === draftAccount._id)
    ? [draftAccount, ...accounts]
    : accounts;

  React.useEffect(() => {
    const controller = new AbortController();
    setAccountsLoading(true);
    setAccountsError("");
    activityMonitorService.accounts(companyCode, debouncedAccountSearch, controller.signal)
      .then((result) => { if (!controller.signal.aborted) setAccounts(result); })
      .catch((cause) => { if (!controller.signal.aborted) setAccountsError(cause instanceof Error ? cause.message : "Không thể tải tài khoản."); })
      .finally(() => { if (!controller.signal.aborted) setAccountsLoading(false); });
    return () => controller.abort();
  }, [companyCode, debouncedAccountSearch, accountsRevision]);

  const updateDraft = (next: Partial<CompanyFilters>) => setDraft((current) => ({ ...current, ...next }));
  const resetDraft = () => {
    setDraft({ ...baseFilters, userId: "" });
    setDraftAccount(null);
    setAccountSearch("");
  };

  return <ErpModal native title="Bộ lọc hoạt động" maxWidth="max-w-3xl" className="space-y-4" onClose={onClose}>
    <p className="text-pretty text-sm text-on-surface-variant">Chọn điều kiện lọc cho hoạt động của {companyCode}. Kết quả hiện tại chỉ đổi sau khi áp dụng.</p>
    <fieldset className="rounded-xl border border-outline-variant bg-surface-container-low p-4">
      <legend className="px-1 text-sm font-semibold text-on-surface">Điều kiện lọc</legend>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <label className="space-y-1.5 text-xs font-medium">Từ ngày
          <ErpInput type="date" aria-label="Từ ngày lọc hoạt động" className={fieldClass} value={draft.from || ""} max={draft.to || undefined} onChange={(event) => updateDraft({ from: event.target.value })} />
        </label>
        <label className="space-y-1.5 text-xs font-medium">Đến ngày
          <ErpInput type="date" aria-label="Đến ngày lọc hoạt động" className={fieldClass} value={draft.to || ""} min={draft.from || undefined} onChange={(event) => updateDraft({ to: event.target.value })} />
        </label>
        <label className="space-y-1.5 text-xs font-medium">Tìm tài khoản theo tên / email
          <ErpInput aria-label="Tìm tài khoản trong doanh nghiệp" className={fieldClass} value={accountSearch} onChange={(event) => setAccountSearch(event.target.value)} placeholder="Nhập tên hoặc email" maxLength={100} />
        </label>
        <label className="space-y-1.5 text-xs font-medium">Tài khoản
          <ErpSelect aria-label="Lọc theo tài khoản" className={fieldClass} value={draft.userId || ""} disabled={accountsLoading} onChange={(event) => {
            const account = shownAccounts.find((item) => item._id === event.target.value) || null;
            setDraftAccount(account);
            updateDraft({ userId: event.target.value });
          }}>
            <option value="">{accountsLoading ? "Đang tải tài khoản…" : "Tất cả tài khoản"}</option>
            {shownAccounts.map((account) => <option key={account._id} value={account._id}>{account.displayName || account.email} · {account.email}</option>)}
          </ErpSelect>
        </label>
        <label className="space-y-1.5 text-xs font-medium">Loại hoạt động
          <ErpSelect aria-label="Lọc theo loại hoạt động" className={fieldClass} value={draft.category || ""} onChange={(event) => updateDraft({ category: event.target.value as ActivityMonitorFilters["category"] })}>
            <option value="">Tất cả loại hoạt động</option>{categories.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </ErpSelect>
        </label>
        <label className="space-y-1.5 text-xs font-medium">Kết quả
          <ErpSelect aria-label="Lọc theo kết quả" className={fieldClass} value={draft.result || ""} onChange={(event) => updateDraft({ result: event.target.value as ActivityMonitorFilters["result"] })}>
            <option value="">Tất cả kết quả</option><option value="success">Thành công</option><option value="failure">Thất bại / Bị từ chối</option>
          </ErpSelect>
        </label>
        <label className="space-y-1.5 text-xs font-medium sm:col-span-2 xl:col-span-3">Tìm nội dung hoạt động
          <ErpInput aria-label="Tìm nội dung hoạt động của doanh nghiệp" className={fieldClass} value={draft.search || ""} onChange={(event) => updateDraft({ search: event.target.value })} placeholder="Ví dụ: chi nhánh, đơn hàng…" maxLength={100} />
        </label>
      </div>
      {accountsError && <p role="alert" className="mt-3 flex flex-wrap items-center gap-2 text-xs text-error"><span>{accountsError}</span><button type="button" onClick={() => setAccountsRevision((value) => value + 1)} className="rounded underline focus-visible:outline-2 focus-visible:outline-primary">Tải lại tài khoản</button></p>}
      <p className="mt-3 text-pretty text-xs text-on-surface-variant">Tra cứu tối đa 90 ngày mỗi lần. Danh sách tài khoản giới hạn 100 kết quả; dùng ô tìm kiếm để lọc thêm.</p>
    </fieldset>
    <div className="flex flex-wrap justify-between gap-2 border-t border-outline-variant pt-3">
      <button type="button" onClick={resetDraft} className="rounded px-3 py-2 text-sm text-primary underline focus-visible:outline-2 focus-visible:outline-primary">Đặt lại</button>
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" onClick={onClose} className="rounded-lg border border-outline-variant px-4 py-2 text-sm font-medium text-on-surface hover:bg-surface-container focus-visible:outline-2 focus-visible:outline-primary">Hủy</button>
        <ErpPrimaryButton type="button" onClick={() => onApply(draft, draftAccount)} className={buttonClass}>Áp dụng bộ lọc</ErpPrimaryButton>
      </div>
    </div>
  </ErpModal>;
}

export function CompanyActivityDialog({ company, filters, onClose }: Props) {
  const [snapshot, setSnapshot] = React.useState<MonitorSnapshot | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState("");
  const [page, setPage] = React.useState(1);
  const [revision, setRevision] = React.useState(0);
  const [filtersOpen, setFiltersOpen] = React.useState(false);
  const [localFilters, setLocalFilters] = React.useState<CompanyFilters>(() => ({
    from: filters.from || "", to: filters.to || "", category: filters.category || "", result: filters.result || "",
    search: filters.search || "", userId: "",
  }));
  const debouncedSearch = useDebouncedValue(localFilters.search || "");
  const [selectedAccount, setSelectedAccount] = React.useState<MonitorAccount | null>(null);
  const pageSnapshot = snapshot?.page === page ? snapshot : null;
  const pageCount = Math.max(1, Math.ceil((snapshot?.total || 0) / 30));
  const activeFilterCount = Object.values(localFilters).filter(Boolean).length;

  React.useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    setSnapshot(null);
    activityMonitorService.list({
      companyCode: company.code,
      from: localFilters.from,
      to: localFilters.to,
      category: localFilters.category,
      result: localFilters.result,
      search: debouncedSearch,
      userId: localFilters.userId,
      page,
    }, controller.signal)
      .then((result) => { if (!controller.signal.aborted) setSnapshot(result); })
      .catch((cause) => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Không thể tải hoạt động của doanh nghiệp."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [company.code, localFilters.from, localFilters.to, localFilters.category, localFilters.result, localFilters.userId, debouncedSearch, page, revision]);

  return <>
  <ErpModal native title={`Hoạt động · ${company.name}`} titleClassName="min-w-0 truncate" maxWidth="max-w-5xl" className="space-y-4" onClose={onClose}>

    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="truncate text-xs text-on-surface-variant">Mã doanh nghiệp: {company.code}</p>
        <p role="status" aria-live="polite" className="mt-1 text-pretty text-xs text-on-surface-variant">
          {loading && !pageSnapshot ? "Đang tải hoạt động…" : loading ? "Đang cập nhật hoạt động…" : snapshot ? `${snapshot.total.toLocaleString("vi-VN")} hoạt động · Cập nhật ${dateLabel(snapshot.generatedAt)}` : "Chưa có dữ liệu hoạt động."}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <ErpPrimaryButton type="button" icon={SlidersHorizontal} aria-haspopup="dialog" aria-expanded={filtersOpen} aria-label={`Bộ lọc hoạt động, ${activeFilterCount} điều kiện đang áp dụng`} onClick={() => setFiltersOpen(true)} className={secondaryClass}>
          Bộ lọc{activeFilterCount > 0 && <span className="ml-1 rounded bg-primary-container px-1.5 py-0.5 text-xs text-on-primary-container">{activeFilterCount}</span>}
        </ErpPrimaryButton>
        <ErpPrimaryButton type="button" icon={RefreshCw} disabled={loading} onClick={() => setRevision((value) => value + 1)} className={secondaryClass}>
          {error ? "Thử tải lại" : "Tải lại"}
        </ErpPrimaryButton>
      </div>
    </div>

    {error && <p role="alert" className="text-pretty rounded-lg border border-error/40 bg-error-container px-3 py-2 text-sm text-on-error-container">{error}</p>}
    <div aria-busy={loading}>
      {loading && !pageSnapshot ? <div role="status" className="space-y-3" aria-label="Đang tải hoạt động">
        {[0, 1, 2].map((item) => <div key={item} aria-hidden="true" className="h-20 rounded-xl bg-surface-container-low" />)}
      </div> : pageSnapshot?.data.length ? <ol aria-label={`Hoạt động của ${company.name}`} className="max-h-[55dvh] divide-y divide-outline-variant overflow-y-auto rounded-xl border border-outline-variant">
        {pageSnapshot.data.map((event) => <li key={event.eventId} className="p-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <p className="break-words text-sm font-medium text-on-surface">{event.description}</p>
                <span className="rounded-full bg-surface-container px-2 py-0.5 text-xs text-on-surface-variant">{categoryLabels[event.category]}</span>
              </div>
              <p className="mt-0.5 break-words text-xs text-on-surface-variant">{event.actorName || event.actorEmail || "Tài khoản đã xóa / chưa có tên"}{event.actorName && event.actorEmail ? ` · ${event.actorEmail}` : ""}</p>
              <EventDetails event={event} />
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2 text-xs sm:flex-col sm:items-end">
              <time dateTime={event.occurredAt} className="tabular-nums text-on-surface-variant">{dateLabel(event.occurredAt)}</time>
              <span className={cn("rounded-full px-2 py-1 font-medium", event.result === "failure" ? "bg-error-container text-on-error-container" : "bg-surface-container text-on-surface")}>{event.result === "failure" ? "Thất bại / Bị từ chối" : "Thành công"}</span>
            </div>
          </div>
        </li>)}
      </ol> : !error ? <div className="rounded-xl border border-outline-variant bg-surface-container-low p-6 text-center">
        <p className="text-pretty text-sm text-on-surface-variant">Chưa có hoạt động phù hợp với bộ lọc.</p>
        <button type="button" onClick={() => setRevision((value) => value + 1)} className="mt-3 rounded text-sm text-primary underline focus-visible:outline-2 focus-visible:outline-primary">Tải lại hoạt động</button>
      </div> : null}
    </div>

    <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-outline-variant pt-3 text-xs">
      <p className="tabular-nums text-on-surface-variant">Trang {page} / {pageCount} · {(snapshot?.total || 0).toLocaleString("vi-VN")} hoạt động</p>
      <div className="flex gap-2">
        <ErpPrimaryButton type="button" icon={ChevronLeft} disabled={page === 1 || loading} onClick={() => setPage((value) => value - 1)} className={secondaryClass}>Trang trước</ErpPrimaryButton>
        <ErpPrimaryButton type="button" icon={ChevronRight} disabled={!snapshot || page >= pageCount || loading} onClick={() => setPage((value) => value + 1)} className={secondaryClass}>Trang sau</ErpPrimaryButton>
      </div>
    </footer>
  </ErpModal>
  {filtersOpen && <CompanyActivityFiltersDialog
    companyCode={company.code}
    baseFilters={{ from: filters.from || "", to: filters.to || "", category: filters.category || "", result: filters.result || "", search: filters.search || "", userId: "" }}
    filters={localFilters}
    selectedAccount={selectedAccount}
    onApply={(nextFilters, account) => {
      setLocalFilters(nextFilters);
      setSelectedAccount(account);
      setPage(1);
      setFiltersOpen(false);
    }}
    onClose={() => setFiltersOpen(false)}
  />}
  </>;
}
