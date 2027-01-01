import { useCallback, useEffect, useRef, useState } from "react";
import { StyledSelect } from "../../../../../components/common/StyledSelect";
import { primaryCreateButtonClass } from "../../../../../components/common/primaryCreateButton";
import { HrEmptyIllustration } from "../../../../../components/hr/HrEmptyIllustration";
import { getAccessToken } from "../../../shared/services/authService";

type Row = {
  _id: string; videoId: string; author: string; text: string; caption?: string; postedAt: string;
  status: "open" | "sending" | "unknown" | "sent"; reply?: string; source?: "human" | "ai" | "tiktok"; aiFailed?: boolean;
};
type Inbox = { enabled: boolean; startedAt?: string; rows: Row[]; hasMore: boolean };
const date = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" });
export const secondary = "min-h-9 rounded-lg border border-outline-variant bg-surface-container-lowest px-3 text-sm hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50";

export function TikTokComments({ accounts, canManage }: {
  accounts: { username: string; displayName: string }[]; canManage: boolean;
}) {
  const [picked, setPicked] = useState("");
  const current = accounts.find(a => a.username === picked) || accounts[0];
  if (!current) {
    return (
      <section aria-label="Bình luận TikTok" className="flex h-full min-h-80 items-center justify-center bg-surface p-6 text-sm text-on-surface">
        <div className="mx-auto flex max-w-md flex-col items-center gap-2 text-center">
          <HrEmptyIllustration kind="chat" />
          <h2 className="text-balance text-base font-semibold text-on-surface">Chưa kết nối tài khoản TikTok</h2>
          <p className="text-pretty text-sm text-on-surface-variant">
            Vào Tích hợp Marketing để kết nối tài khoản TikTok doanh nghiệp.
          </p>
          <a
            href="/tich-hop-marketing"
            className="mt-1 inline-flex min-h-9 items-center justify-center rounded-xl border border-primary/30 bg-primary/10 px-3.5 text-xs font-medium text-primary no-underline transition-colors hover:bg-primary hover:text-on-primary focus-visible:outline-2 focus-visible:outline-primary"
          >
            Mở Tích hợp Marketing
          </a>
        </div>
      </section>
    );
  }
  return <section aria-label="Bình luận TikTok" className="h-full overflow-y-auto bg-surface text-sm text-on-surface">
    <div className="mx-auto max-w-4xl space-y-4 p-3 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-balance text-lg font-semibold">Bình luận TikTok</h2>
        <StyledSelect ariaLabel="Tài khoản TikTok" className="max-w-full" value={current.username} onChange={setPicked}
          options={accounts.map(a => ({ value: a.username, label: a.displayName }))} />
      </div>
      <AccountComments key={current.username} username={current.username} canManage={canManage} />
    </div>
  </section>;
}

export function AccountComments({ username, canManage, from, to }: { from?: string; to?: string; username: string; canManage: boolean }) {
  const [data, setData] = useState<Inbox>();
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [editing, setEditing] = useState("");
  const [draft, setDraft] = useState("");
  const pending = useRef<AbortController | null>(null);
  const writing = useRef(false);
  const load = useCallback(async (action = "", body?: object) => {
    if (pending.current) {
      if (!action || writing.current) return;
      pending.current.abort();
    }
    const controller = new AbortController();
    pending.current = controller;
    writing.current = !!action;
    if (action) { setBusy(action); setError(""); }
    try {
      const query = new URLSearchParams({ accountId: username, page: String(page) });
      if (from) query.set("from", from);
      if (to) query.set("to", to);
      const response = await fetch("/api/v1/tiktok/messenger/comments" + (action ? "/" + action : "") + "?" + query, {
        method: action ? "POST" : "GET", signal: controller.signal,
        headers: { Authorization: "Bearer " + getAccessToken(), "Content-Type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
      });
      const result = await response.json();
      if (controller.signal.aborted) return;
      if (!response.ok) { setError(result.message || "Không tải được bình luận."); return; }
      setData(result);
      setError("");
      if (action === "reply") { setEditing(""); setDraft(""); }
    } catch {
      if (!controller.signal.aborted) setError("Mất kết nối. Kiểm tra trạng thái bình luận trước khi gửi lại.");
    } finally {
      if (pending.current === controller) { pending.current = null; writing.current = false; setBusy(""); }
    }
  }, [page, username, from, to]);
  useEffect(() => {
    void load();
    return () => { pending.current?.abort(); pending.current = null; };
  }, [load]);
  useEffect(() => {
    const timer = setInterval(() => { if (!document.hidden && !editing) void load(); }, 30000);
    return () => clearInterval(timer);
  }, [load, editing]);
  function changePage(next: number) {
    setEditing(""); setDraft(""); setPage(next); setData(undefined);
  }
  const length = Array.from(draft.trim()).length;
  const videos = new Map<string, Row[]>();
  for (const row of data?.rows || []) {
    const rows = videos.get(row.videoId) ?? [];
    rows.push(row);
    videos.set(row.videoId, rows);
  }
  return <>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <label className="flex min-h-10 items-center gap-2 font-medium">
        <input type="checkbox" className="size-4 accent-primary focus-visible:outline-2 focus-visible:outline-primary"
          aria-describedby="tt-ai-hint" checked={Boolean(data?.enabled)} disabled={!canManage || !data || !!busy}
          onChange={e => void load("settings", { enabled: e.target.checked })} />
        AI trả lời công khai
      </label>
    </div>
    <p id="tt-ai-hint" className="text-pretty text-on-surface-variant">
      AI chỉ trả lời bình luận mới sau khi bật. Bình luận cũ không được tải lại.
      {!canManage && " Bạn chỉ có quyền xem."}
    </p>
    {error && !editing && <p role="alert">{error}</p>}
    <p role="status" className="text-xs tabular-nums text-on-surface-variant">
      {!data ? !error && "Đang tải bình luận…" : data.startedAt && "Nhận bình luận từ " + date.format(new Date(data.startedAt))}
    </p>
    {data && !data.rows.length ? (
      <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-outline-variant bg-surface-container-lowest px-6 py-12 text-center">
        <HrEmptyIllustration kind="chat" />
        <p className="max-w-md text-pretty text-sm text-on-surface-variant">
          {from || to ? "Không có bình luận trong khoảng ngày này. Hãy chọn khoảng ngày khác." : "Chưa có bình luận mới. Hãy thử bình luận từ tài khoản khác trên video công khai."}
        </p>
        <button type="button" className={secondary} disabled={!!busy} onClick={() => void load()}>
          Làm mới bình luận
        </button>
      </div>
    ) : (
      Array.from(videos, ([videoId, rows]) => <article key={videoId} className="rounded-xl border border-outline-variant bg-surface-container-lowest">
      <h3 className="text-balance break-words p-4 font-semibold">
        <a href={"https://www.tiktok.com/@" + encodeURIComponent(username) + "/video/" + encodeURIComponent(videoId)}
          target="_blank" rel="noopener noreferrer" className="underline hover:text-on-surface-variant">
          {rows[0].caption || "Xem video trên TikTok"}
        </a>
      </h3>
      <ul className="divide-y divide-outline-variant border-t border-outline-variant">
      {rows.map(row => <li key={row._id} className="space-y-2 break-words p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <strong className="min-w-0">{row.author}</strong>
          <time dateTime={row.postedAt} className="text-xs tabular-nums text-on-surface-variant">{date.format(new Date(row.postedAt))}</time>
        </div>
        <p className="text-pretty whitespace-pre-wrap">{row.text}</p>
        {row.status === "sent" ? <blockquote className="border-l-2 border-primary pl-3">
          <strong>{row.source === "ai" ? "AI" : row.source === "human" ? "Nhân viên" : "Tài khoản TikTok"}</strong>
          <p>{row.reply}</p>
        </blockquote> : row.status !== "open" ? <p role="status">{row.status === "sending" ? "Đang gửi…" : "Chưa xác nhận được kết quả. Kiểm tra trên TikTok."}</p>
        : canManage && <>
          {row.aiFailed && <p>AI chưa trả lời. Nhân viên cần xem lại.</p>}
          {editing === row._id ? <form className="space-y-2" onSubmit={e => {
            e.preventDefault();
            if (length && length <= 150) void load("reply", { id: row._id, text: draft.trim() });
          }}>
            <label className="block">Trả lời công khai
              <textarea autoFocus required rows={2} value={draft} disabled={!!busy} onChange={e => setDraft(e.target.value)}
                aria-describedby="tt-length" aria-invalid={length > 150}
                className="mt-1 w-full rounded-lg border border-outline-variant bg-surface-container-lowest p-2 focus:border-primary focus:outline-none" />
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <span id="tt-length" className="mr-auto text-xs tabular-nums">{length}/150 ký tự</span>
              <button type="button" className={secondary} disabled={!!busy} onClick={() => { setEditing(""); setDraft(""); }}>Hủy</button>
              <button className={primaryCreateButtonClass} disabled={!!busy || !length || length > 150}>Gửi công khai</button>
            </div>
            {error && <p role="alert">{error}</p>}
          </form> : <button type="button" className={secondary} disabled={!!busy || !!editing}
            aria-label={"Trả lời " + row.author} onClick={() => setEditing(row._id)}>Trả lời</button>}
        </>}
      </li>)}
      </ul>
    </article>)
    )}
    {(page > 0 || data?.hasMore) && <div className="flex items-center justify-center gap-3">
      <button type="button" className={secondary} disabled={!page || !!busy || !!editing} onClick={() => changePage(page - 1)}>Trang trước</button>
      <span className="tabular-nums">{page + 1}</span>
      <button type="button" className={secondary} disabled={!data?.hasMore || !!busy || !!editing} onClick={() => changePage(page + 1)}>Trang sau</button>
    </div>}
  </>;
}
