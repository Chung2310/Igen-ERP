import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { MessageCircle, ExternalLink, Search, Send, X, Ellipsis, ChevronDown } from "lucide-react";
import { StyledSelect } from "../../../../../components/common/StyledSelect";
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
const link = "inline-flex min-h-7 items-center gap-1.5 rounded-md font-medium text-[var(--fb-link)] hover:underline focus-visible:outline-2 focus-visible:outline-primary";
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
  if (!account) return <p className="text-pretty p-5 text-sm text-on-surface">Vào Tích hợp Marketing để kết nối Trang Facebook hoặc tài khoản TikTok doanh nghiệp.</p>;
  const page = { ...account, canManage };
  const { from, to } = getDatePeriodRange(period);
  const dates = { ...(from && { from }), ...(to && { to }) };
  const isTikTok = account.platform === "TikTok";
  const feedKey = account.value + "?" + new URLSearchParams(dates);
  if (isTikTok) return <section aria-label="Bình luận" className="h-full overflow-y-auto bg-surface text-sm text-on-surface">
    <div className="space-y-4 p-3 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-balance text-lg font-semibold">Bình luận</h2>
        <div className="ml-auto w-full min-w-0 sm:w-80">
          <StyledSelect ariaLabel="Kênh và tài khoản" value={account.value} options={options} onChange={setPicked} />
        </div>
      </div>
      <div className="mx-auto max-w-3xl space-y-3">
        <DatePeriodFilter compact label="ngày bình luận" value={period} onChange={setPeriod} />
        <TikTokComments key={feedKey} username={account.username} canManage={canManage} from={from} to={to} />
      </div>
    </div>
  </section>;

  return <section aria-label="Bình luận" className="flex h-full flex-col gap-3 overflow-y-auto bg-surface p-3 text-on-surface sm:gap-5 sm:p-5 xl:p-6
    [--fb-link:#0075db] [--fb-muted:#475569] dark:[--fb-link:var(--color-primary)] dark:[--fb-muted:var(--color-on-surface-variant)]">
    <header className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-balance text-2xl! font-bold! xl:text-3xl!">Bình luận</h2>
      <div className="w-full min-w-0 sm:w-88 xl:w-110">
        <StyledSelect ariaLabel="Kênh và tài khoản" value={account.value} className="h-11 font-medium sm:text-base xl:h-13 xl:text-lg"
          options={options.map(option => ({ ...option, icon: option.platform === "Facebook" ? <Logo small /> : undefined }))}
          onChange={value => { setSearch(""); setPicked(value); }} />
      </div>
    </header>
    <div className="flex min-h-150 flex-1 lg:min-h-120 flex-col rounded-2xl border border-outline-variant bg-surface-container-lowest text-base xl:text-lg">
      <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3 border-b border-outline-variant p-3 xl:px-6 xl:py-4">
        <DatePeriodFilter compact label="ngày đăng bài" value={period} onChange={setPeriod}
          className="sm:gap-4! sm:text-base! xl:text-lg! [&>div:first-child]:bg-transparent [&>div:first-child]:p-0
            [&>div:first-child>button]:text-on-surface [&>div:first-child>button]:aria-pressed:bg-primary/15
            [&>div:first-child>button]:aria-pressed:text-[var(--fb-link)] sm:[&>div:first-child>button]:h-10
            xl:[&>div:first-child>button]:h-11 xl:[&>div:first-child>button]:px-5
            [&>div.relative>button:first-child]:rounded-xl sm:[&>div.relative>button:first-child]:h-10 xl:[&>div.relative>button:first-child]:h-11
            xl:[&>div.relative>button:first-child]:w-52 [&_svg]:size-5" />
        <label className="flex h-10 min-w-0 flex-1 items-center gap-3 rounded-xl border border-outline-variant px-4 focus-within:border-primary sm:min-w-52 xl:h-11 xl:max-w-90">
          <Search aria-hidden="true" className="size-5 shrink-0 text-[var(--fb-muted)]" />
          <input type="search" aria-label="Tìm kiếm bình luận" placeholder="Tìm kiếm bình luận" value={search}
            onChange={e => setSearch(e.target.value)} className="min-w-0 flex-1 bg-transparent outline-none" />
        </label>
      </div>
      <Posts key={feedKey} page={page} query={new URLSearchParams({ pageId: account.username, ...dates }).toString()}
        search={search.trim().toLocaleLowerCase("vi")} filtered={!!(from || to)} />
    </div>
  </section>;
}

function Logo({ small }: { small?: boolean }) {
  return <img src="/marketing-suite/facebook-logo.svg" alt="" className={cn("shrink-0 rounded-full bg-on-primary", small ? "size-7" : "size-10")} />;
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
  const footer = <div className="px-3 text-center text-sm [&:not(:empty)]:py-3">
    {busy && <p role="status">Đang tải {label}…</p>}
    {error && <p role="alert" className="text-pretty">{error}</p>}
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
    <aside className="flex min-h-0 shrink-0 flex-col border-b border-outline-variant lg:w-[35%] lg:border-r lg:border-b-0">
      <div className="hidden items-center justify-between gap-2 px-4 py-2 sm:flex lg:py-4 xl:px-6">
        <h3 className="text-balance text-lg! font-bold! xl:text-2xl!">Bài viết</h3>
        <button type="button" className="flex min-h-9 items-center gap-2 text-base" onClick={() => setOldest(!oldest)}>
          {oldest ? "Cũ nhất" : "Mới nhất"}<ChevronDown aria-hidden="true" className={cn("size-4", oldest && "rotate-180")} />
        </button>
      </div>
      <div ref={feed.start} tabIndex={-1} className="min-h-0 overflow-auto rounded-bl-2xl">
        <ul className="flex lg:block">{posts.map(post => <li key={post.id} className="w-64 shrink-0 lg:w-full">
          <button type="button" aria-pressed={post === current} onClick={() => setSelected(post.id)}
            className="relative block w-full px-4 text-left hover:bg-primary/5 focus-visible:outline-offset-[-3px] aria-pressed:bg-primary/10 aria-pressed:before:absolute aria-pressed:before:inset-y-1 aria-pressed:before:left-0 aria-pressed:before:w-1.5 aria-pressed:before:rounded-full aria-pressed:before:bg-primary xl:pr-5 xl:pl-8">
            <span className="block border-b border-outline-variant py-2 lg:py-3.5">
              <span className="line-clamp-2 leading-snug wrap-anywhere xl:text-xl">{post.text || "Bài viết có tệp đính kèm"}</span>
              <span className="mt-1 flex items-center justify-between gap-1 text-sm text-[var(--fb-muted)] xl:text-lg">
                <Stamp row={post} /><span className="flex items-center gap-1 tabular-nums"><MessageCircle aria-label="Bình luận" className="size-5" />{(post.count ?? 0) + (counts[post.id] || 0)}</span>
              </span>
            </span>
          </button>
        </li>)}</ul>
        {feed.footer}
        {feed.empty && <p role="status" className="p-4 text-pretty">{filtered ? "Không có bài viết trong khoảng ngày này. Hãy chọn khoảng ngày khác." : "Chưa có bài viết. Hãy đăng bài trên Trang."}</p>}
      </div>
    </aside>
    {current && <Post key={current.id} page={page} post={current} search={search} count={counts[current.id] || 0}
      onComment={() => setCounts(old => ({ ...old, [current.id]: (old[current.id] || 0) + 1 }))} />}
  </div>;
}

function Stamp({ row }: { row: Entry }) {
  const parts = date.formatToParts(new Date(row.time));
  const value = (type: string) => parts.find(part => part.type === type)?.value;
  return <time dateTime={row.time} className="text-sm tabular-nums text-[var(--fb-muted)] xl:text-base">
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
  return <article className="flex min-h-0 min-w-0 flex-1 flex-col px-3 pb-3 sm:px-5 xl:px-6 xl:pb-6">
    <div ref={feed.start} className="min-h-0 flex-1 overflow-y-auto wrap-anywhere">
      <div className="border-b border-outline-variant py-3 xl:py-4">
        <header className="mb-2 flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-4">
            <Logo /><div><h3 className="text-balance text-base! font-bold! xl:text-xl!">{page.displayName}</h3><Stamp row={post} /></div>
          </div>
          {post.url?.startsWith("https://") && <a className={link} href={post.url} target="_blank" rel="noopener noreferrer">
            <span className="max-sm:sr-only">Mở trên Facebook</span> <ExternalLink aria-hidden="true" className="size-5" />
          </a>}
        </header>
        <div className="leading-snug xl:text-xl">
          {long && !full ? <span>{(post.text || "Ảnh đính kèm").replace(/\s+/g, " ").slice(0, 110)}… </span> : <Content row={post} />}
          {long && <button type="button" aria-expanded={full} className={link} onClick={() => setFull(!full)}>{full ? "Thu gọn" : "Xem thêm"}</button>}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 py-2">
        <h4 className="text-balance text-lg! font-bold! tabular-nums xl:text-2xl!">{post.count == null ? rows.length : post.count + count} bình luận</h4>
        <label className="flex min-h-9 items-center gap-2"><input type="checkbox" className="size-5 accent-primary"
          checked={unanswered} onChange={e => setUnanswered(e.target.checked)} />Chưa trả lời</label>
      </div>
      <ul className="divide-y divide-outline-variant">{visible.map(row => {
        const replies = sent[row.id] || [];
        const open = !!expanded[row.id];
        return <li key={row.id} className="py-3 first:pt-1">
          <Bubble row={row} page={page}>
            <div className="flex flex-wrap gap-x-4">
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
      {!visible.length && (feed.empty || !!rows.length) && <p role="status" className="py-4 text-pretty text-[var(--fb-muted)]">
        {rows.length ? "Không có bình luận phù hợp trong danh sách đã tải." : "Chưa có bình luận."}
      </p>}
    </div>
    {page.canManage && (post.proof || reply) && <Composer page={page} target={target} reply={reply} input={input}
      sending={sending} setSending={setSending} cancel={() => selectReply()} onSent={add} />}
  </article>;
}

function Replies({ query, page, sent }: { query: string; page: Page; sent: Entry[] }) {
  const feed = useFeed(query, "phản hồi");
  return <div className="ml-6 space-y-3 border-l border-outline-variant pl-3 sm:ml-16">
    {mergeRows(sent, feed.rows).map(row => <Bubble key={row.id} row={row} page={page} />)}
    {feed.footer}
    {feed.empty && !sent.length && <p>Chưa có phản hồi.</p>}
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
  return <div className="flex items-start gap-3 xl:gap-5">
    <span aria-hidden="true" className="flex size-11 shrink-0 items-center justify-center rounded-full bg-primary/10 text-lg font-semibold text-[var(--fb-link)] sm:size-14 xl:size-18 xl:text-2xl">
      {row.own ? <Logo /> : name.trim().split(/\s+/).slice(-2).map(word => word[0]).join("").toUpperCase()}
    </span>
    <div className="min-w-0 flex-1">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <strong className="xl:text-xl">{name}</strong><span aria-hidden="true">·</span><Stamp row={row} />
        {row.text && <button type="button" onClick={copyText} aria-label={"Sao chép bình luận của " + name}
          title="Sao chép bình luận" className="ml-auto rounded-md px-1 hover:bg-surface-container"><Ellipsis aria-hidden="true" /></button>}
        {copy && <span role="status" className="text-xs">{copy}</span>}
      </div>
      <div className="leading-snug xl:text-xl"><Content row={row} /></div>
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
    {reply && <div className="mb-1 inline-flex max-w-full items-center gap-2 rounded-xl bg-primary/10 px-3 py-1 text-sm">
      <span className="truncate">Đang trả lời <strong>{author(reply, page)}</strong></span>
      <button type="button" disabled={sending} aria-label="Hủy trả lời" onClick={cancel}><X aria-hidden="true" className="size-5" /></button>
    </div>}
    <div className="flex items-center gap-2 rounded-xl border border-outline/50 p-2 pl-4 shadow-xs focus-within:border-primary">
      <textarea ref={input} required rows={1} maxLength={8000} value={draft} disabled={sending}
        aria-label={action + " công khai với tư cách " + page.displayName} aria-describedby={failed === target ? id : undefined}
        onChange={e => { setSuccess(""); setDrafts({ ...drafts, [target]: e.target.value }); }}
        placeholder={reply ? "Nhập câu trả lời..." : "Nhập bình luận..."}
        className="max-h-32 min-w-0 flex-1 resize-none bg-transparent outline-none [field-sizing:content]" />
      <button type="submit" aria-label={sending ? "Đang gửi…" : "Gửi công khai"} title={draft.trim() ? "Gửi công khai" : "Nhập nội dung để gửi"}
        disabled={sending || !draft.trim()} className="flex h-11 w-14 items-center justify-center rounded-xl bg-primary text-on-primary hover:brightness-95 disabled:cursor-not-allowed">
        <Send aria-hidden="true" className="size-6" />
      </button>
    </div>
    {failed === target && <p id={id} role="alert" className="text-pretty text-sm text-error">Chưa xác nhận gửi thành công. Kiểm tra nội dung trên Facebook trước khi gửi lại.</p>}
    {success && <p role="status" className="text-pretty text-sm">{success}</p>}
  </form>;
}
