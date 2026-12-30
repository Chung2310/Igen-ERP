import { LegalBulk } from "./LegalBulk";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { superAdminRequest } from "../../services/superAdminRequest";
import { primaryCreateButtonClass } from "../common/primaryCreateButton";
import { StyledSelect } from "../common/StyledSelect";

const endpoint = "/api/v1/super-admin/legal-library/review";
const input =
  "min-h-10 w-full rounded-lg border border-outline-variant bg-surface-container-lowest px-3 py-2 text-sm text-on-surface placeholder:text-on-surface-variant/60 focus:border-primary focus:outline-none";
const quiet = {
  suppressSuccessToast: true,
  suppressErrorToast: true,
  cache: "no-store" as const,
};
const labels = {
  review: "Chờ rà soát",
  published: "Đã công bố",
  rejected: "Đã từ chối",
  withdrawn: "Đã thu hồi",
};
type Status = keyof typeof labels;
type Item = {
  id: string;
  partial?: boolean;
  reason?: string;
  sourceCheck?: { reason: string; at: string };
  group?: string;
  articles?: string[];
  title: string;
  symbol: string;
  issuingAuthority: string;
  issueDate: string;
  revision: number;
  status: Status;
};
type Detail = Item & {
  chunks: { text: string; article?: string; clause?: string; point?: string }[];
  note?: string;
  effectiveDate?: string;
  expiryDate?: string;
  sourceUrl?: string;
  field?: string;
  jurisdiction?: string;
};
const dateText = (s: string) => s?.split("-").reverse().join("/") || "Chưa rõ";
const filters = Object.entries(labels).map(([value, label]) => ({
  value,
  label,
}));
const levels = [
  { value: "central", label: "Trung ương" },
  { value: "ministry", label: "Bộ, ngành" },
  { value: "local", label: "Địa phương" },
];
const actions = {
  published: "Công bố vào Hỏi đáp",
  rejected: "Từ chối công bố",
  withdrawn: "Thu hồi khỏi Hỏi đáp",
  review: "Đưa về chờ rà soát",
};

function DecisionForm({
  doc,
  save,
  busy,
}: {
  doc: Detail;
  save: (body: Record<string, unknown>) => void;
  busy: boolean;
}) {
  const [action, setAction] = useState<Status>(
    doc.status === "published"
      ? "withdrawn"
      : doc.status === "review"
        ? "published"
        : "review",
  );
  const [jurisdiction, setJurisdiction] = useState(doc.jurisdiction || "");
  const [checked, setChecked] = useState(false);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !checked || (action === "published" && !jurisdiction)) return;
    const values = Object.fromEntries(new FormData(event.currentTarget));
    save({
      ...values,
      articles: new FormData(event.currentTarget).getAll("article"),
      expiryDate: values.expiryDate || null,
      jurisdiction,
      status: action,
      confirmed: checked,
      revision: doc.revision,
    });
  }
  return (
    <form onSubmit={submit} className="space-y-3">
      {doc.status === "review" && (
        <fieldset disabled={busy} className="flex flex-wrap gap-3">
          <legend className="mb-2 font-medium text-on-surface">
            Quyết định
          </legend>
          {(["published", "rejected"] as const).map((value) => (
            <label key={value} className="flex items-center gap-2">
              <input
                type="radio"
                name="decision"
                checked={action === value}
                onChange={() => {
                  setChecked(false);
                  setAction(value);
                }}
              />
              {actions[value]}
            </label>
          ))}
        </fieldset>
      )}
      {action === "published" && (
        <fieldset
          className="grid min-w-0 gap-3 sm:grid-cols-2"
          disabled={busy}
          onChange={() => setChecked(false)}
        >
          <legend className="mb-2 font-medium text-on-surface">
            Đối chiếu văn bản còn hiệu lực
          </legend>
          {doc.partial && (
            <fieldset className="sm:col-span-2">
              <legend>
                Chỉ chọn các điều đã xác minh còn hiệu lực toàn bộ
              </legend>
              <div className="grid max-h-48 grid-cols-2 gap-2 overflow-auto sm:grid-cols-3">
                {[
                  ...new Set(doc.chunks.map((c) => c.article).filter(Boolean)),
                ].map((a) => (
                  <label key={a}>
                    <input
                      type="checkbox"
                      name="article"
                      value={a}
                      defaultChecked={doc.articles?.includes(a!)}
                    />{" "}
                    {a}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <label className="sm:col-span-2">
            Liên kết văn bản chính thức (.gov.vn, vbpl.vn hoặc quochoi.vn)
            <input
              className={input}
              name="sourceUrl"
              type="url"
              required
              maxLength={1000}
              defaultValue={doc.sourceUrl}
            />
          </label>
          <label>
            Ngày có hiệu lực
            <input
              className={input}
              name="effectiveDate"
              type="date"
              required
              defaultValue={doc.effectiveDate}
            />
          </label>
          <label>
            Ngày cuối có hiệu lực (nếu có)
            <input
              className={input}
              name="expiryDate"
              type="date"
              defaultValue={doc.expiryDate || ""}
            />
          </label>
          <div>
            Phạm vi
            <StyledSelect
              ariaLabel="Phạm vi"
              options={levels}
              value={jurisdiction}
              placeholder="Chọn phạm vi"
              disabled={busy}
              required
              onChange={(value) => {
                setJurisdiction(value);
                setChecked(false);
              }}
            />
          </div>
          <label>
            Lĩnh vực
            <input
              className={input}
              name="field"
              required
              maxLength={150}
              defaultValue={doc.field}
            />
          </label>
        </fieldset>
      )}
      <label className="block">
        Căn cứ hoặc lý do quyết định
        <textarea
          name="note"
          className={input}
          required
          maxLength={1000}
          disabled={busy}
        />
      </label>
      <label className="flex items-start gap-2">
        <input
          className="mt-1"
          type="checkbox"
          required
          checked={checked}
          disabled={busy}
          onChange={(e) => setChecked(e.target.checked)}
        />
        {action === "published"
          ? "Tôi đã đối chiếu nội dung, cơ quan ban hành, sửa đổi và hiệu lực với nguồn chính thức. Tôi xác nhận công bố vào kho dùng chung."
          : "Tôi xác nhận quyết định đối với văn bản này."}
      </label>
      <button
        className={primaryCreateButtonClass}
        disabled={busy || !checked || (action === "published" && !jurisdiction)}
      >
        {actions[action]}
      </button>
    </form>
  );
}

export function LegalReview() {
  const [group, setGroup] = useState("");
  const [symbol, setSymbol] = useState("");
  const [status, setStatus] = useState<Status>("review");
  const [items, setItems] = useState<Item[]>();
  const [next, setNext] = useState("");
  const [doc, setDoc] = useState<Detail>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const search = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (doc) heading.current?.focus();
  }, [doc]);
  function clear() {
    setDoc(undefined);
    setItems(undefined);
    setNext("");
    setError("");
    setMessage("");
  }
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await fn();
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Không đọc được danh sách. Hãy thử lại.",
      );
    } finally {
      setBusy(false);
    }
  }
  function load(after = "") {
    void run(async () => {
      const params = new URLSearchParams({
        symbol: symbol.trim(),
        group,
        status,
        after,
      });
      const data = await superAdminRequest(endpoint + "?" + params, quiet);
      setItems(data.items);
      setNext(data.next);
      setDoc(undefined);
    });
  }
  function save(body: Record<string, unknown>) {
    if (!doc) return;
    void run(async () => {
      const result: Item = await superAdminRequest(
        endpoint + "/" + encodeURIComponent(doc.id),
        { ...quiet, method: "POST", body: JSON.stringify(body) },
      );
      setItems((old) => old?.filter((item) => item.id !== doc.id));
      setDoc(undefined);
      setMessage(result.symbol + " · " + labels[result.status]);
      requestAnimationFrame(() => search.current?.focus());
    });
  }
  return (
    <div className="min-w-0 space-y-3 text-pretty">
      <LegalBulk input={input} onChange={clear} />
      <form
        className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-4"
        onSubmit={(e) => {
          e.preventDefault();
          load();
        }}
      >
        <div>
          Trạng thái
          <StyledSelect
            ariaLabel="Trạng thái rà soát"
            options={filters}
            value={status}
            disabled={busy}
            onChange={(value) => {
              setStatus(value as Status);
              clear();
            }}
          />
        </div>
        <div>
          Nhóm rà soát
          <StyledSelect
            ariaLabel="Nhóm rà soát"
            options={[
              { value: "", label: "Tất cả nhóm" },
              { value: "partial", label: "Hiệu lực một phần" },
              { value: "ready", label: "Đủ điều kiện" },
              { value: "check", label: "Cần xác minh" },
              { value: "blocked", label: "Cách ly" },
              { value: "source", label: "Khớp nguồn, cần kiểm tra" },
              { value: "unmatched", label: "Chưa khớp nguồn" },
              { value: "inactive", label: "Ngoài thời gian hiệu lực" },
              { value: "verified", label: "Đã đối chiếu tự động" },
            ]}
            value={group}
            disabled={busy}
            onChange={(value) => {
              setGroup(value);
              clear();
            }}
          />
        </div>
        <label>
          Số hiệu đầy đủ (nếu có)
          <input
            className={input}
            type="search"
            disabled={busy}
            maxLength={200}
            value={symbol}
            onChange={(e) => {
              setSymbol(e.target.value);
              clear();
            }}
          />
        </label>
        <button
          ref={search}
          className={primaryCreateButtonClass}
          disabled={busy}
        >
          Xem danh sách
        </button>
      </form>
      <p role="status" className="tabular-nums">
        {busy ? "Đang xử lý…" : message}
      </p>
      {error && (
        <p role="alert" className="text-error">
          {error}
        </p>
      )}
      {items && !doc && (
        <>
          {!items.length && (
            <p>
              Không còn văn bản trên trang này. Hãy xem trang tiếp hoặc tìm lại.
            </p>
          )}
          <ul className="divide-y divide-outline-variant">
            {items.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  disabled={busy}
                  className="w-full break-words py-3 text-left text-on-surface hover:text-primary focus-visible:outline-primary"
                  onClick={() =>
                    void run(async () =>
                      setDoc(
                        await superAdminRequest(
                          endpoint + "/" + encodeURIComponent(item.id),
                          quiet,
                        ),
                      ),
                    )
                  }
                >
                  <strong>{item.symbol}</strong> · {item.title}
                  <span className="block text-on-surface-variant">
                    {item.issuingAuthority} · {dateText(item.issueDate)}{" "}
                    {item.reason && " · " + item.reason}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {next && (
            <button
              type="button"
              disabled={busy}
              className={primaryCreateButtonClass}
              onClick={() => load(next)}
            >
              Trang tiếp
            </button>
          )}
        </>
      )}
      {doc && (
        <article className="min-w-0 space-y-3 break-words">
          <button
            type="button"
            className="text-primary underline"
            disabled={busy}
            onClick={() => {
              setDoc(undefined);
              search.current?.focus();
            }}
          >
            Quay lại danh sách
          </button>
          <h4
            ref={heading}
            tabIndex={-1}
            className="text-balance font-semibold text-on-surface"
          >
            {doc.symbol} · {doc.title}
          </h4>
          <p>
            {doc.issuingAuthority} · {dateText(doc.issueDate)} ·{" "}
            {labels[doc.status]}
          </p>
          {doc.sourceCheck && (
            <p>
              Đối chiếu ngày{" "}
              {new Date(doc.sourceCheck.at).toLocaleString("vi-VN", {
                timeZone: "Asia/Ho_Chi_Minh",
              })}{" "}
              · {doc.sourceCheck.reason}
            </p>
          )}
          {doc.sourceUrl && (
            <a
              className="text-primary underline"
              href={doc.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              Mở nguồn đã đối chiếu
            </a>
          )}
          {doc.effectiveDate && (
            <p>
              Hiệu lực từ {dateText(doc.effectiveDate)}
              {doc.expiryDate && " đến " + dateText(doc.expiryDate)}
            </p>
          )}
          {doc.note && <p>Ghi chú trước đó · {doc.note}</p>}
          <div
            role="region"
            tabIndex={0}
            aria-label="Nội dung bản trích"
            className="max-h-96 space-y-3 overflow-auto rounded-lg border border-outline-variant p-3"
          >
            {doc.chunks.map((c, i) => (
              <p key={i} className="whitespace-pre-wrap">
                <strong>
                  {[
                    c.article,
                    c.clause && "khoản " + c.clause,
                    c.point && "điểm " + c.point,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </strong>{" "}
                {c.text}
              </p>
            ))}
          </div>
          <DecisionForm doc={doc} busy={busy} save={save} />
        </article>
      )}
    </div>
  );
}
