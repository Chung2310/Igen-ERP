import { useEffect, useState } from "react";
import { useAuth } from "../../../context/AuthContext";
import { companyEmailApi, type CelebrationDelivery } from "../../../services/companyEmailService";
import { marketingApi, type MarketingDelivery } from "../api/marketing.api";

const types: Record<string, string> = {
  thank_you: "Cảm ơn", birthday: "Sinh nhật", holiday: "Lễ Tết", remarketing: "Remarketing",
};
const statuses: Record<string, string> = {
  sent: "Đã gửi", failed: "Lỗi", skipped: "Bỏ qua", sending: "Đang gửi", queued: "Chờ gửi",
};
const control = "rounded-lg border border-outline-variant bg-surface-container-lowest px-3 py-2 text-sm text-on-surface hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-primary";
const pageSize = 50;
type Entry = (MarketingDelivery | CelebrationDelivery);
type Filters = { marketing: boolean; staff: boolean; automationType: string; status: string };

export async function loadDeliveryPage(filters: Filters, previous: Entry[]) {
  const { marketing, staff, automationType, status } = filters;
  // Advance each stream only past records actually displayed, including timestamp ties.
  function cursor(employee: boolean) {
    const last = [...previous].reverse().find(row => ("recipientEmail" in row) === employee);
    return last ? last.createdAt + "|" + last._id : "";
  }
  const results = await Promise.allSettled([
    marketing ? marketingApi.listDeliveries({ automationType, status, limit: pageSize + 1, before: cursor(false) }) : [],
    staff && (!automationType || ["birthday", "holiday"].includes(automationType))
      ? companyEmailApi.history({ automationType, status: status === "queued" ? "pending" : status, limit: String(pageSize + 1), before: cursor(true) }) : [],
  ]);
  const rows: Entry[] = [];
  const errors: string[] = [];
  results.forEach((result, index) => {
    if (result.status === "fulfilled") rows.push(...result.value);
    else errors.push(index ? "Không tải được nhật ký nhân sự." : "Không tải được nhật ký khách hàng.");
  });
  rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b._id.localeCompare(a._id));
  return { rows: rows.slice(0, pageSize), more: rows.length > pageSize, error: errors.join(" ") };
}

export default function MarketingDeliveriesPage({ canManage, staffOnly = false }: { canManage: boolean; staffOnly?: boolean }) {
  const { userProfile, hasPermission } = useAuth();
  const staff = !!(userProfile?.canUseCompleteFeatures && userProfile.canUseCompanyCommunications &&
    (userProfile.role === "admin" || hasPermission("settings:manage")));
  const [automationType, setType] = useState("");
  const [status, setStatus] = useState("");
  const [source, setSource] = useState("");
  const filters = {
    automationType, status,
    marketing: !staffOnly && (!staff || source !== "staff"),
    staff: staff && (staffOnly || source !== "marketing"),
  };
  return (
    <div className="space-y-3 text-on-surface">
      <div className="flex flex-wrap items-center gap-2">
        {staff && !staffOnly && <select aria-label="Đối tượng nhận" className={control} value={source} onChange={e => setSource(e.target.value)}>
          <option value="">Tất cả đối tượng</option>
          <option value="marketing">Khách hàng</option>
          <option value="staff">Nhân sự</option>
        </select>}
        <select aria-label="Loại tin" className={control} value={automationType} onChange={e => setType(e.target.value)}>
          <option value="">Tất cả loại tin</option>
          {Object.entries(types).filter(([id]) => !staffOnly || ["birthday", "holiday"].includes(id)).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
        <select aria-label="Trạng thái" className={control} value={status} onChange={e => setStatus(e.target.value)}>
          <option value="">Tất cả trạng thái</option>
          {Object.entries(statuses).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
      </div>
      <DeliveryTable key={JSON.stringify([userProfile?.companyCode, userProfile?.uid, filters])} filters={filters} canManage={canManage} />
    </div>
  );
}

function DeliveryTable({ filters, canManage }: { filters: Filters; canManage: boolean }) {
  const [rows, setRows] = useState<Entry[]>([]);
  const [previous, setPrevious] = useState<Entry[]>([]);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [retryError, setRetryError] = useState("");
  const { marketing, staff, automationType, status } = filters;
  useEffect(() => {
    let active = true;
    setBusy(true);
    void loadDeliveryPage({ marketing, staff, automationType, status }, previous).then(page => {
      if (!active) return;
      setRows([...previous, ...page.rows]);
      setMore(page.more);
      setError(page.error);
      setBusy(false);
    });
    return () => { active = false; };
  }, [previous, marketing, staff, automationType, status]);

  async function retry(id: string) {
    setBusy(true);
    setRetryError("");
    try {
      await marketingApi.retryDelivery(id);
      setPrevious([]);
    } catch {
      setRetryError("Không gửi lại được tin. Vui lòng thử lại.");
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3" aria-busy={busy}>
      {error && <p role="alert" className="text-pretty text-sm text-error">{error}</p>}
      {retryError && <p role="alert" className="text-pretty text-sm text-error">{retryError}</p>}
      {rows.length > 0 && <div className="overflow-x-auto rounded-xl border border-outline-variant bg-surface-container-lowest">
        <table aria-label="Nhật ký gửi" className="w-full text-left text-sm">
          <thead className="bg-surface-container-low text-xs text-on-surface-variant">
            <tr>{["Thời điểm", "Loại tin", "Người nhận", "Kênh · Địa chỉ", "Trạng thái", "Thao tác"].map(label =>
              <th key={label} scope="col" className="whitespace-nowrap px-3 py-2">{label}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map(row => {
              const employee = "recipientEmail" in row;
              const kind = employee ? row.eventType : row.automationType;
              return (
                <tr key={(employee ? "staff" : "marketing") + row._id} className="border-t border-outline-variant">
                  <td className="whitespace-nowrap px-3 py-2 tabular-nums">{new Date(row.createdAt).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}</td>
                  <td className="px-3 py-2">{types[kind] || kind}
                    {employee && <div className="text-xs tabular-nums text-on-surface-variant">{row.eventDate.split("-").reverse().join("/")}</div>}
                  </td>
                  <td className="px-3 py-2">{employee ? "Nhân sự" : row.customerName || "Khách hàng"}</td>
                  <td className="px-3 py-2">{employee ? "Email · " + row.recipientEmail : row.channel + " · " + row.recipient}</td>
                  <td className="px-3 py-2">
                    {statuses[row.status === "pending" ? "queued" : row.status]}
                    {row.error && <p className="max-w-xs break-words text-pretty text-xs text-error">{row.error}</p>}
                  </td>
                  <td className="px-3 py-2">
                    {!employee && canManage && row.status === "failed" && row.attempt < row.maxAttempts &&
                      <button type="button" disabled={busy} onClick={() => void retry(row._id)} className={control}>Gửi lại</button>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>}
      {busy ? <p role="status" className="text-pretty text-sm">Đang tải…</p> :
        !error && !rows.length && <p role="status" className="text-pretty text-sm">Không có bản ghi phù hợp.</p>}
      {(error || more) && <button type="button" disabled={busy} className={control}
        onClick={() => setPrevious(error ? [...previous] : rows)}>{error ? "Thử lại" : "Tải thêm"}</button>}
    </div>
  );
}
