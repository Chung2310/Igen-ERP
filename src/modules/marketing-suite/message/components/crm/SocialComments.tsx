import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { MessageCircle, ExternalLink } from "lucide-react";
import { StyledSelect } from "../../../../../components/common/StyledSelect";
import { primaryCreateButtonClass } from "../../../../../components/common/primaryCreateButton";
import { ErpRefreshButton } from "../../../../../components/common/ErpRefreshButton";
import { getAccessToken } from "../../../shared/services/authService";
import { AccountComments as TikTokComments, secondary } from "./TikTokComments";

type Account = { username: string; displayName: string };
type Page = Account & { canManage: boolean };
type Entry = {
  id: string; text: string; time: string; image?: string; url?: string; count?: number;
  own?: boolean; author?: string; proof?: string; canReply?: boolean;
};
type Batch = { rows: Entry[]; next?: string };
const date = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" });
const link = "inline-flex min-h-9 items-center gap-1 rounded-md font-medium text-on-surface-variant hover:underline focus-visible:outline-2 focus-visible:outline-primary";
const api = "/api/v1/facebook/comments";

export function SocialComments({ facebook, tiktok, canManage }: {
  facebook: Account[]; tiktok: Account[]; canManage: boolean;
}) {
  const [picked, setPicked] = useState("");
  const options = [
    ...facebook.map(a => ({ ...a, platform: "Facebook" })),
    ...tiktok.map(a => ({ ...a, platform: "TikTok" })),
  ].map(a => ({ ...a, value: a.platform + ":" + a.username, label: a.platform + " · " + a.displayName }));
  const account = options.find(a => a.value === picked) || options[0];
  if (!account) return <p className="text-pretty p-5 text-sm text-on-surface">Vào Tích hợp Marketing để kết nối Trang Facebook hoặc tài khoản TikTok doanh nghiệp.</p>;
  const page = { ...account, canManage };
  return <section aria-label="Bình luận" className="h-full overflow-y-auto bg-surface text-sm text-on-surface">
    <div className="mx-auto max-w-3xl space-y-4 p-3 sm:p-5" key={account.value}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-balance text-lg font-semibold">Bình luận</h2>
        <StyledSelect ariaLabel="Kênh và tài khoản" className="max-w-full" value={account.value} options={options} onChange={setPicked} />
      </div>
      {account.platform === "TikTok" ? <TikTokComments username={account.username} canManage={canManage} /> :
        <Feed query={new URLSearchParams({ pageId: account.username }).toString()} label="bài viết"
          empty="Chưa có bài viết. Hãy đăng bài trên Trang rồi cập nhật danh sách.">
          {post => <Post page={page} post={post} />}
        </Feed>}
    </div>
  </section>;
}

function Feed({ query, label, empty, children, sent = [] }: {
  query: string; label: string; empty: string; children(row: Entry): ReactNode; sent?: Entry[];
}) {
  const [data, setData] = useState<Batch>({ rows: [] });
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const pending = useRef<AbortController | null>(null);
  const load = useCallback(async (after?: string) => {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(api + "?" + query + (after ? "&after=" + encodeURIComponent(after) : ""), {
        headers: { Authorization: "Bearer " + getAccessToken() }, signal: controller.signal,
      });
      const result = await res.json();
      if (controller.signal.aborted) return;
      if (!res.ok) return setError(result.message || "Không thể tải " + label + ".");
      setData(old => ({ rows: after ? [...old.rows, ...result.rows] : result.rows, next: result.next }));
    } catch {
      if (!controller.signal.aborted) setError("Mất kết nối khi tải " + label + ".");
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }, [query, label]);
  useEffect(() => {
    void load();
    return () => pending.current?.abort();
  }, [load]);
  const rows = Array.from(new Map([...sent, ...data.rows].map(row => [row.id, row])).values());
  return <div className="space-y-3">
    {label === "bài viết" && <ErpRefreshButton loading={busy} onClick={() => void load()}>Cập nhật bài viết</ErpRefreshButton>}
    <ul className="space-y-3">{rows.map(row => <li key={row.id}>{children(row)}</li>)}</ul>
    {busy && <p role="status">Đang tải {label}…</p>}
    {error && <p role="alert" className="text-pretty">{error}</p>}
    {!busy && !error && !rows.length && empty && <p role="status" className="text-pretty text-on-surface-variant">{empty}</p>}
    {!busy && (error || data.next) && <button type="button" className={secondary} onClick={() => void load(data.next)}>
      {error ? "Thử lại" : "Xem thêm " + label}
    </button>}
  </div>;
}

function Stamp({ row }: { row: Entry }) {
  return <time dateTime={row.time} className="text-xs tabular-nums text-on-surface-variant">{date.format(new Date(row.time))}</time>;
}

function Content({ row }: { row: Entry }) {
  return <>
    {row.text && <p className="text-pretty whitespace-pre-wrap break-words">{row.text}</p>}
    {row.image?.startsWith("https://") && <img loading="lazy" className="mx-auto mt-2 max-h-96 max-w-full rounded-lg object-contain" src={row.image} alt="Ảnh đính kèm" />}
    {!row.text && !row.image && <p className="text-pretty text-on-surface-variant">Xem nội dung đính kèm trên Facebook.</p>}
  </>;
}

function Post({ page, post }: { page: Page; post: Entry }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const query = new URLSearchParams({ pageId: page.username, postId: post.id }).toString();
  return <article className="space-y-3 rounded-xl border border-outline-variant bg-surface-container-lowest p-3 sm:p-4">
    <header className="flex flex-wrap items-center justify-between gap-2">
      <div className="min-w-0">
        <h3 className="text-balance break-words font-semibold">{page.displayName}</h3>
        <Stamp row={post} />
      </div>
      {post.url?.startsWith("https://") && <a className={link} href={post.url} target="_blank" rel="noopener noreferrer">
        Mở trên Facebook <ExternalLink aria-hidden="true" className="size-4" />
      </a>}
    </header>
    <Content row={post} />
    <div className="border-t border-outline-variant pt-1">
      <button type="button" className={link} aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        <MessageCircle aria-hidden="true" className="size-4" />
        {open ? "Ẩn" : "Xem"} {post.count} bình luận
      </button>
      <div id={id}>{open && <Feed query={query} label="bình luận" empty="Chưa có bình luận. Mở bài viết trên Facebook để bình luận.">
        {row => <Thread page={page} row={row} query={query} />}
      </Feed>}</div>
    </div>
  </article>;
}

function Bubble({ row, page }: { row: Entry; page: Page }) {
  const name = row.own ? page.displayName : row.author || "Người dùng Facebook";
  return <div className="flex items-start gap-2">
    <span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center rounded-full bg-surface-container font-semibold">{Array.from(name)[0]}</span>
    <div className="min-w-0 space-y-1 rounded-2xl bg-surface-container-low px-3 py-2">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <strong className="break-words font-semibold">{name}</strong><Stamp row={row} />
      </div>
      <Content row={row} />
    </div>
  </div>;
}

function Thread({ page, row, query }: { page: Page; row: Entry; query: string }) {
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [sent, setSent] = useState<Entry[]>([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const target = query + "&" + new URLSearchParams({ commentId: row.id, proof: row.proof || "" });
  async function send() {
    if (sending || !draft.trim()) return;
    setSending(true);
    setError("");
    try {
      const res = await fetch(api + "/reply?" + target, {
        method: "POST", headers: { Authorization: "Bearer " + getAccessToken(), "Content-Type": "application/json" },
        body: JSON.stringify({ text: draft.trim() }),
      });
      const result = await res.json();
      if (!res.ok || !result.id) throw new Error();
      setSent(old => [result, ...old]);
      setExpanded(true);
      setEditing(false);
      setDraft("");
    } catch {
      setError("Chưa xác nhận gửi thành công. Kiểm tra phản hồi trên Facebook trước khi gửi lại.");
    } finally { setSending(false); }
  }
  return <>
    <Bubble page={page} row={row} />
    <div className="ml-5 border-l border-outline-variant pl-3 sm:ml-10">
      <div className="flex flex-wrap gap-x-4">
        {(!!row.count || !!sent.length) && <button className={link} type="button" aria-expanded={expanded}
          aria-controls={id} onClick={() => setExpanded(!expanded)}>{expanded ? "Ẩn" : "Xem"} phản hồi</button>}
        {page.canManage && row.canReply !== false && <button type="button" className={link} disabled={sending}
          aria-expanded={editing} aria-controls={id + "-form"} onClick={() => setEditing(!editing)}>
          {editing ? "Hủy" : "Trả lời"}
        </button>}
      </div>
      <div id={id}>{expanded && <Feed query={target} label="phản hồi" empty="Chưa có phản hồi." sent={sent}>
        {reply => <Bubble row={reply} page={page} />}
      </Feed>}</div>
      <div id={id + "-form"}>{editing && <form className="space-y-2 py-2" onSubmit={event => { event.preventDefault(); void send(); }}>
        <label className="block">Trả lời công khai với tư cách {page.displayName}
          <textarea autoFocus required rows={2} maxLength={8000} value={draft} disabled={sending}
            onChange={e => setDraft(e.target.value)} placeholder="Nhập phản hồi…"
            className="mt-1 w-full rounded-lg border border-outline-variant bg-surface-container-lowest p-2 focus-visible:outline-2 focus-visible:outline-primary" />
        </label>
        <button className={primaryCreateButtonClass} disabled={sending || !draft.trim()}>{sending ? "Đang gửi…" : "Gửi công khai"}</button>
        {error && <p role="alert" className="text-pretty">{error}</p>}
      </form>}</div>
      {sent.length > 0 && <p role="status" className="text-xs text-on-surface-variant">Đã trả lời công khai</p>}
    </div>
  </>;
}
