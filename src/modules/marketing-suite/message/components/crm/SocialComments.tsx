import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { MessageCircle, ExternalLink, Search, Send, X, Ellipsis, ChevronDown } from "lucide-react";
import { StyledSelect } from "../../../../../components/common/StyledSelect";
import { HrPageTitle } from "../../../../../components/hr/HrPageTitle";
import { cn } from "../../../../student-management/lib/utils";
import { DatePeriodFilter } from "../../../../../components/common/DatePeriodFilter";
import { emptyDatePeriodFilter, getDatePeriodRange } from "../../../../../utils/datePeriodFilter";
import { getAccessToken } from "../../../shared/services/authService";
import { AccountComments as TikTokComments, secondary } from "./TikTokComments";

type Account = { username: string; displayName: string };
type Page = Account & { canManage: boolean };
type Entry = {
  id: string; text: string; time: string; image?: string; url?: string; count?: number;
  own?: boolean; author?: string; proof?: string; canReply?: boolean;
};
type Batch = { rows: Entry[]; next?: string };
const date = new Intl.DateTimeFormat("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Ho_Chi_Minh" });
const link = "inline-flex min-h-6 items-center gap-1 rounded-md text-xs font-medium text-[var(--fb-link)] no-underline hover:opacity-80 focus-visible:outline-2 focus-visible:outline-primary";
const api = "/api/v1/facebook/comments";

export function SocialComments({ facebook, tiktok, canManage }: {
  facebook: Account[]; tiktok: Account[]; canManage: boolean;
}) {
  const [picked, setPicked] = useState("");
  const [period, setPeriod] = useState(emptyDatePeriodFilter);
  const [search, setSearch] = useState("");
  const options = [
    ...facebook.map(a => ({ ...a, platform: "Facebook" })),
    ...tiktok.map(a => ({ ...a, platform: "TikTok" })),
  ].map(a => ({ ...a, value: a.platform + ":" + a.username, label: a.platform + " · " + a.displayName }));
  const account = options.find(a => a.value === picked) || options[0];
  if (!account) return <p className="text-pretty p-4 text-sm text-on-surface">Vào Tích hợp Marketing để kết nối Trang Facebook hoặc tài khoản TikTok doanh nghiệp.</p>;
  const page = { ...account, canManage };
  const { from, to } = getDatePeriodRange(period);
  const dates = { ...(from && { from }), ...(to && { to }) };
  const isTikTok = account.platform === "TikTok";
  const feedKey = account.value + "?" + new URLSearchParams(dates);
  if (isTikTok) return <section aria-label="Bình luận" className="flex h-full min-h-0 flex-col overflow-hidden bg-surface-container-lowest text-sm text-on-surface">
    <header className="flex flex-wrap items-center justify-between gap-2 border-b border-outline-variant px-3 py-2">
      <HrPageTitle>Bình luận</HrPageTitle>
      <div className="w-full min-w-0 sm:w-64">
        <StyledSelect ariaLabel="Kênh và tài khoản" value={account.value} options={options} onChange={setPicked} />
      </div>
    </header>
    <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
      <DatePeriodFilter compact label="ngày bình luận" value={period} onChange={setPeriod} />
      <TikTokComments key={feedKey} username={account.username} canManage={canManage} from={from} to={to} />
    </div>
  </section>;

  return <section aria-label="Bình luận" className="flex h-full min-h-0 flex-col overflow-hidden bg-surface-container-lowest text-sm text-on-surface
    [--fb-link:#0075db] [--fb-muted:#475569] dark:[--fb-link:var(--color-primary)] dark:[--fb-muted:var(--color-on-surface-variant)]">
    <header className="flex flex-wrap items-center justify-between gap-2 border-b border-outline-variant px-3 py-2">
      <HrPageTitle>Bình luận</HrPageTitle>
      <div className="w-full min-w-0 sm:w-64">
        <StyledSelect ariaLabel="Kênh và tài khoản" value={account.value}
          options={options.map(option => ({ ...option, icon: option.platform === "Facebook" ? <Logo small /> : undefined }))}
          onChange={value => { setSearch(""); setPicked(value); }} />
      </div>
    </header>
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-outline-variant px-3 py-2">
        <DatePeriodFilter compact label="ngày đăng bài" value={period} onChange={setPeriod} />
        <label className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-lg border border-outline-variant bg-surface-container-lowest px-2.5 text-xs focus-within:border-primary sm:max-w-72 sm:min-w-48">
          <Search aria-hidden="true" className="size-3.5 shrink-0 text-[var(--fb-muted)]" />
          <input type="search" aria-label="Tìm kiếm bình luận" placeholder="Tìm kiếm bình luận" value={search}
            onChange={e => setSearch(e.target.value)} className="min-w-0 flex-1 bg-transparent text-xs text-on-surface outline-none" />
        </label>
      </div>
      <Posts key={feedKey} page={page} query={new URLSearchParams({ pageId: account.username, ...dates }).toString()}
        search={search.trim().toLocaleLowerCase("vi")} filtered={!!(from || to)} />
    </div>
  </section>;
}

function Logo({ small }: { small?: boolean }) {
  return <img src="/marketing-suite/facebook-logo.svg" alt="" className={cn("shrink-0 rounded-full bg-on-primary", small ? "size-4" : "size-7")} />;
}

function useFeed(query: string, label: string, paged = false) {
  const [cursors, setCursors] = useState([""]);
  const start = useRef<HTMLDivElement>(null);
  const [data, setData] = useState<Batch>({ rows: [] });
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const pending = useRef<AbortController | null>(null);
  const load = useCallback(async (after?: string, history?: string[]) => {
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
      setData(old => ({ rows: after && !history ? [...old.rows, ...result.rows] : result.rows, next: result.next }));
      if (history) {
        setCursors(history);
        start.current?.focus({ preventScroll: true });
        start.current?.scrollIntoView?.({ block: "start" });
      }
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
  const rows = data.rows;
  const showPager = paged && (cursors.length > 1 || data.next);
  const footer = <div className="px-3 text-center text-xs text-[var(--fb-muted)] [&:not(:empty)]:py-2.5">
    {busy && <p role="status" className="text-pretty">Đang tải {label}…</p>}
    {error && <p role="alert" className="text-pretty text-error">{error}</p>}
    {showPager && <nav aria-label="Phân trang bài viết" className="flex items-center justify-center gap-3">
      <button type="button" className={secondary} disabled={busy || cursors.length === 1}
        onClick={() => void load(cursors.at(-2), cursors.slice(0, -1))}>Trang trước</button>
      <span role="status" className="tabular-nums">Trang {cursors.length}</span>
      <button type="button" className={secondary} disabled={busy || !data.next}
        onClick={() => data.next && void load(data.next, [...cursors, data.next])}>Trang sau</button>
    </nav>}
    {!showPager && !busy && (error || data.next) && <button type="button" className={secondary} onClick={() => void load(data.next)}>
      {error ? "Thử lại" : "Xem thêm " + label}
    </button>}
  </div>;
  return { start, rows, footer, empty: !busy && !error && !rows.length };
}


function Posts({ page, query, filtered, search }: { page: Page; query: string; filtered: boolean; search: string }) {
  const feed = useFeed(query, "bài viết", true);
  const [selected, setSelected] = useState("");
  const [oldest, setOldest] = useState(false);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const posts = oldest ? [...feed.rows].reverse() : feed.rows;
  const current = posts.find(post => post.id === selected) || posts[0];
  return <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
    <aside className="flex min-h-0 shrink-0 flex-col border-b border-outline-variant lg:w-[30%] lg:min-w-72 lg:max-w-96 lg:border-r lg:border-b-0">
      <div className="hidden items-center justify-between gap-2 border-b border-outline-variant px-3 py-2 sm:flex">
        <h3 className="text-balance text-sm font-semibold text-on-surface">Bài viết</h3>
        <button type="button" className="inline-flex min-h-7 items-center gap-1 rounded-md px-1.5 text-xs text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface focus-visible:outline-2 focus-visible:outline-primary" onClick={() => setOldest(!oldest)}>
          {oldest ? "Cũ nhất" : "Mới nhất"}<ChevronDown aria-hidden="true" className={cn("size-3.5", oldest && "rotate-180")} />
        </button>
      </div>
      <div ref={feed.start} tabIndex={-1} className="min-h-0 flex-1 overflow-auto">
        <ul className="flex lg:block">{posts.map(post => <li key={post.id} className="w-60 shrink-0 lg:w-full">
          <button type="button" aria-pressed={post === current} onClick={() => setSelected(post.id)}
            className="relative block w-full px-3 text-left hover:bg-primary/5 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary aria-pressed:bg-primary/10 aria-pressed:before:absolute aria-pressed:before:inset-y-1 aria-pressed:before:left-0 aria-pressed:before:w-1 aria-pressed:before:rounded-full aria-pressed:before:bg-primary">
            <span className="block border-b border-outline-variant py-2.5">
              <span className="line-clamp-2 text-sm leading-snug text-on-surface wrap-anywhere">{post.text || "Bài viết có tệp đính kèm"}</span>
              <span className="mt-1 flex items-center justify-between gap-2 text-xs text-[var(--fb-muted)]">
                <Stamp row={post} /><span className="flex items-center gap-1 tabular-nums"><MessageCircle aria-label="Bình luận" className="size-3.5" />{(post.count ?? 0) + (counts[post.id] || 0)}</span>
              </span>
            </span>
          </button>
        </li>)}</ul>
        {feed.footer}
        {feed.empty && <p role="status" className="p-3 text-pretty text-xs text-[var(--fb-muted)]">{filtered ? "Không có bài viết trong khoảng ngày này. Hãy chọn khoảng ngày khác." : "Chưa có bài viết. Hãy đăng bài trên Trang."}</p>}
      </div>
    </aside>
    {current && <Post key={current.id} page={page} post={current} search={search} count={counts[current.id] || 0}
      onComment={() => setCounts(old => ({ ...old, [current.id]: (old[current.id] || 0) + 1 }))} />}
  </div>;
}

function Stamp({ row }: { row: Entry }) {
  const parts = date.formatToParts(new Date(row.time));
  const value = (type: string) => parts.find(part => part.type === type)?.value;
  return <time dateTime={row.time} className="text-xs tabular-nums text-[var(--fb-muted)]">
    {value("hour")}:{value("minute")} · {value("day")}/{value("month")}/{value("year")}
  </time>;
}

function Content({ row }: { row: Entry }) {
  return <>
    {row.text && <p className="text-pretty whitespace-pre-wrap break-words">{row.text}</p>}
    {row.image?.startsWith("https://") && <img loading="lazy" className="mx-auto mt-2 max-h-96 max-w-full rounded-lg object-contain" src={row.image} alt="Ảnh đính kèm" />}
    {!row.text && !row.image && <p className="text-pretty text-on-surface-variant">Xem nội dung đính kèm trên Facebook.</p>}
  </>;
}
function author(row: Entry, page: Page) {
  return row.own ? page.displayName : row.author || "Người dùng Facebook";
}

function threadQuery(query: string, row: Entry) {
  return query + "&" + new URLSearchParams({ commentId: row.id, proof: row.proof || "" });
}

function mergeRows(sent: Entry[], rows: Entry[]) {
  return Array.from(new Map([...sent, ...rows].map(row => [row.id, row])).values());
}

function Post({ page, post, search, count, onComment }: {
  page: Page; post: Entry; search: string; count: number; onComment(): void;
}) {
  const query = new URLSearchParams({ pageId: page.username, postId: post.id }).toString();
  const feed = useFeed(query, "bình luận");
  const [full, setFull] = useState(false);
  const [unanswered, setUnanswered] = useState(false);
  const [reply, setReply] = useState<Entry>();
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [sent, setSent] = useState<Record<string, Entry[]>>({});
  const [sending, setSending] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const rows = mergeRows(sent[post.id] || [], feed.rows);
  const visible = rows.filter(row =>
    (!unanswered || (!row.own && !row.count && !sent[row.id]?.length)) &&
    (!search || (author(row, page) + " " + row.text).toLocaleLowerCase("vi").includes(search)));
  const long = (post.text || "").length > 110 || !!post.image || post.text?.includes("\n");
  const target = reply ? "/reply?" + threadQuery(query, reply) : "?" + query + "&proof=" + encodeURIComponent(post.proof || "");
  function selectReply(row?: Entry) {
    setReply(row);
    requestAnimationFrame(() => input.current?.focus());
  }
  function add(entry: Entry) {
    const id = reply?.id || post.id;
    setSent(old => ({ ...old, [id]: [entry, ...old[id] || []] }));
    if (reply) {
      setExpanded(old => ({ ...old, [id]: true }));
      setReply(undefined);
    } else {
      onComment();
      feed.start.current?.scrollTo?.(0, 0);
    }
  }
  return <article className="flex min-h-0 min-w-0 flex-1 flex-col px-3 pb-2.5 sm:px-4">
    <div ref={feed.start} className="min-h-0 flex-1 overflow-y-auto wrap-anywhere">
      <div className="border-b border-outline-variant py-2.5">
        <header className="mb-2 flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <Logo /><div><h3 className="text-balance text-sm font-semibold text-on-surface">{page.displayName}</h3><Stamp row={post} /></div>
          </div>
          {post.url?.startsWith("https://") && <a className={link} href={post.url} target="_blank" rel="noopener noreferrer">
            <span className="max-sm:sr-only">Mở trên Facebook</span> <ExternalLink aria-hidden="true" className="size-3.5" />
          </a>}
        </header>
        <div className="text-sm leading-relaxed text-on-surface">
          {long && !full ? <span>{(post.text || "Ảnh đính kèm").replace(/\s+/g, " ").slice(0, 110)}… </span> : <Content row={post} />}
          {long && <button type="button" aria-expanded={full} className={link} onClick={() => setFull(!full)}>{full ? "Thu gọn" : "Xem thêm"}</button>}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 py-2">
        <h4 className="text-balance text-sm font-semibold tabular-nums text-on-surface">{post.count == null ? rows.length : post.count + count} bình luận</h4>
        <label className="flex min-h-8 items-center gap-1.5 text-xs text-on-surface"><input type="checkbox" className="size-3.5 accent-primary"
          checked={unanswered} onChange={e => setUnanswered(e.target.checked)} />Chưa trả lời</label>
      </div>
      <ul className="divide-y divide-outline-variant">{visible.map(row => {
        const replies = sent[row.id] || [];
        const open = !!expanded[row.id];
        return <li key={row.id} className="py-2.5 first:pt-1">
          <Bubble row={row} page={page}>
            <div className="mt-0.5 flex flex-wrap gap-x-3">
              {page.canManage && row.canReply !== false && <button className={link} disabled={sending} type="button"
                onClick={() => selectReply(row)}>Trả lời</button>}
              {(!!row.count || !!replies.length) && <button type="button" className={link} aria-expanded={open}
                onClick={() => setExpanded(old => ({ ...old, [row.id]: !open }))}>{open ? "Ẩn" : "Xem"} phản hồi</button>}
            </div>
          </Bubble>
          {open && <Replies page={page} query={threadQuery(query, row)} sent={replies} />}
        </li>;
      })}</ul>
      {feed.footer}
      {!visible.length && (feed.empty || !!rows.length) && <p role="status" className="py-3 text-pretty text-xs text-[var(--fb-muted)]">
        {rows.length ? "Không có bình luận phù hợp trong danh sách đã tải." : "Chưa có bình luận."}
      </p>}
    </div>
    {page.canManage && (post.proof || reply) && <Composer page={page} target={target} reply={reply} input={input}
      sending={sending} setSending={setSending} cancel={() => selectReply()} onSent={add} />}
  </article>;
}

function Replies({ query, page, sent }: { query: string; page: Page; sent: Entry[] }) {
  const feed = useFeed(query, "phản hồi");
  return <div className="mt-2 ml-5 space-y-2 border-l border-outline-variant pl-3 sm:ml-9">
    {mergeRows(sent, feed.rows).map(row => <Bubble key={row.id} row={row} page={page} />)}
    {feed.footer}
    {feed.empty && !sent.length && <p className="text-pretty text-xs text-[var(--fb-muted)]">Chưa có phản hồi.</p>}
  </div>;
}

function Bubble({ row, page, children }: { row: Entry; page: Page; children?: ReactNode }) {
  const name = author(row, page);
  const [copy, setCopy] = useState("");
  async function copyText() {
    try {
      await navigator.clipboard.writeText(row.text);
      setCopy("Đã sao chép");
    } catch { setCopy("Không thể sao chép"); }
  }
  return <div className="flex items-start gap-2.5">
    <span aria-hidden="true" className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-[var(--fb-link)]">
      {row.own ? <Logo /> : name.trim().split(/\s+/).slice(-2).map(word => word[0]).join("").toUpperCase()}
    </span>
    <div className="min-w-0 flex-1">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <strong className="text-sm font-semibold text-on-surface">{name}</strong><span aria-hidden="true" className="text-xs text-[var(--fb-muted)]">·</span><Stamp row={row} />
        {row.text && <button type="button" onClick={copyText} aria-label={"Sao chép bình luận của " + name}
          title="Sao chép bình luận" className="ml-auto rounded-md p-1 text-on-surface-variant hover:bg-surface-container focus-visible:outline-2 focus-visible:outline-primary"><Ellipsis aria-hidden="true" className="size-4" /></button>}
        {copy && <span role="status" className="text-xs text-[var(--fb-muted)]">{copy}</span>}
      </div>
      <div className="text-sm leading-snug text-on-surface"><Content row={row} /></div>
      {children}
    </div>
  </div>;
}

function Composer({ page, target, reply, input, sending, setSending, cancel, onSent }: {
  page: Page; target: string; reply?: Entry; input: React.RefObject<HTMLTextAreaElement | null>;
  sending: boolean; setSending(value: boolean): void; cancel(): void; onSent(entry: Entry): void;
}) {
  const id = useId();
  const action = reply ? "Trả lời" : "Bình luận";
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const draft = drafts[target] || "";
  const [success, setSuccess] = useState("");
  const [failed, setFailed] = useState("");
  async function send() {
    if (sending || !draft.trim()) return;
    setSending(true);
    setFailed("");
    setSuccess("");
    try {
      const res = await fetch(api + target, {
        method: "POST", headers: { Authorization: "Bearer " + getAccessToken(), "Content-Type": "application/json" },
        body: JSON.stringify({ text: draft.trim() }),
      });
      const result = await res.json();
      if (!res.ok || !result.id) throw new Error();
      onSent(result);
      setSuccess(reply ? "Đã trả lời công khai" : "Đã bình luận công khai");
      setDrafts(old => ({ ...old, [target]: "" }));
      requestAnimationFrame(() => input.current?.focus());
    } catch {
      setFailed(target);
    } finally { setSending(false); }
  }
  return <form className="pt-2" aria-busy={sending} onSubmit={event => { event.preventDefault(); void send(); }}>
    {reply && <div className="mb-1.5 inline-flex max-w-full items-center gap-1.5 rounded-lg bg-primary/10 px-2.5 py-1 text-xs text-on-surface">
      <span className="truncate">Đang trả lời <strong>{author(reply, page)}</strong></span>
      <button type="button" disabled={sending} aria-label="Hủy trả lời" className="rounded p-0.5 hover:bg-primary/15 focus-visible:outline-2 focus-visible:outline-primary" onClick={cancel}><X aria-hidden="true" className="size-3.5" /></button>
    </div>}
    <div className="flex items-center gap-2 rounded-lg border border-outline-variant bg-surface-container-lowest p-1.5 pl-3 focus-within:border-primary">
      <textarea ref={input} required rows={1} maxLength={8000} value={draft} disabled={sending}
        aria-label={action + " công khai với tư cách " + page.displayName} aria-describedby={failed === target ? id : undefined}
        onChange={e => { setSuccess(""); setDrafts({ ...drafts, [target]: e.target.value }); }}
        placeholder={reply ? "Nhập câu trả lời..." : "Nhập bình luận..."}
        className="max-h-28 min-w-0 flex-1 resize-none bg-transparent text-sm text-on-surface outline-none [field-sizing:content]" />
      <button type="submit" aria-label={sending ? "Đang gửi…" : "Gửi công khai"} title={draft.trim() ? "Gửi công khai" : "Nhập nội dung để gửi"}
        disabled={sending || !draft.trim()} className="flex h-8 w-10 shrink-0 items-center justify-center rounded-md bg-primary text-on-primary hover:brightness-95 focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50">
        <Send aria-hidden="true" className="size-4" />
      </button>
    </div>
    {failed === target && <p id={id} role="alert" className="mt-1 text-pretty text-xs text-error">Chưa xác nhận gửi thành công. Kiểm tra nội dung trên Facebook trước khi gửi lại.</p>}
    {success && <p role="status" className="mt-1 text-pretty text-xs text-[var(--fb-muted)]">{success}</p>}
  </form>;
}
