import { useEffect, useState } from "react";
import { legalReferenceService as api, type ArticleVersion, type Reading, type Saved } from "./legalReferenceService";
import { cn } from "../student-management/lib/utils";
import { StyledSelect } from "../../components/common/StyledSelect";
import { primaryCreateButtonClass } from "../../components/common/primaryCreateButton";
import { inputClass, panelClass, secondaryButtonClass as button, dateLabel } from "./legalStyles";

export function useSavedLibrary() {
  const [list, setList] = useState<Saved[]>();
  const [generation, bump] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const c = new AbortController();
    let busy = false;
    async function refresh() {
      if (busy || document.hidden) return;
      busy = true;
      try {
        const items = await api.saved(c.signal);
        if (!c.signal.aborted) {
          setList(items);
          setFailed(false);
        }
      } catch {
        if (!c.signal.aborted) setFailed(true);
      } finally {
        busy = false;
      }
    }
    void refresh();
    const timer = window.setInterval(refresh, 60000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      c.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [generation]);
  return { list, failed, reload: () => bump((n) => n + 1) };
}

export function SavedLibrary({ open, library }: { open: (id: string) => void; library: ReturnType<typeof useSavedLibrary> }) {
  const { list, failed } = library;
  return (
    <section className={cn(panelClass, "space-y-3")}>
      <h2 className="text-balance font-semibold">Văn bản và ghi chú của tôi</h2>
      {failed ? (
        <div role="alert" className="space-y-2">
          <p>Không thể cập nhật danh sách.</p>
          <button className={button} onClick={library.reload}>Thử lại</button>
        </div>
      ) : !list ? (
        <p role="status">Đang tải…</p>
      ) : !list.length ? (
        <p>Chọn Đọc trong danh mục văn bản, sau đó bấm Lưu vào thư viện.</p>
      ) : (
        [...list].sort((a, b) => Number(b.changed) - Number(a.changed)).map((item) => (
          <article key={item.documentId} className="space-y-2 border-t border-outline-variant pt-3">
            {item.document ? (
              <button className={cn(button, "text-left")} onClick={() => open(item.documentId)}>
                {item.document.title}
              </button>
            ) : (
              <p>Văn bản không còn trong danh mục.</p>
            )}
            {item.following && (
              <p className="text-sm text-on-surface-variant">
                {item.changed
                  ? "Văn bản có thay đổi. Hãy đối chiếu nguồn và lưu lại sau khi kiểm tra."
                  : "Đang theo dõi phiên bản và thông tin danh mục"}
              </p>
            )}
            <p className="whitespace-pre-wrap break-words text-pretty">{item.note}</p>
          </article>
        ))
      )}
    </section>
  );
}

const historyLabels = {
  present: "Có nội dung",
  missing: "Không tìm thấy trong bản này",
  same: "Giống bản liền trước",
  changed: "Khác bản liền trước",
};

function ArticleHistory({ id, article, data, compare }: {
  id: string;
  article: string;
  data: Reading;
  compare: (value: string) => void;
}) {
  const [expanded, expand] = useState(false);
  const [history, setHistory] = useState<ArticleVersion[]>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!expanded || history) return;
    const c = new AbortController();
    setFailed(false);
    api.history(id, article, c.signal).then((rows) => {
      if (c.signal.aborted) return;
      if (!rows.length || rows[rows.length - 1].number !== data.current) setFailed(true);
      else setHistory(rows);
    }).catch(() => {
      if (!c.signal.aborted) setFailed(true);
    });
    return () => c.abort();
  }, [expanded, id, article, history, data.current]);
  return (
    <details onToggle={(event) => expand(event.currentTarget.open)} className="space-y-2 text-sm">
      <summary className="cursor-pointer font-semibold focus-visible:outline-2 focus-visible:outline-primary">
        Lịch sử {article}
      </summary>
      <p className="text-pretty text-on-surface-variant">
        Các mốc dưới đây thuộc phiên bản văn bản. Chưa xác nhận hiệu lực riêng của {article}.
      </p>
      {failed ? (
        <p role="alert">Không thể tải lịch sử. Hãy mở lại văn bản để cập nhật.</p>
      ) : !history ? (
        <p role="status">Đang tải lịch sử…</p>
      ) : (
        <ol className="space-y-2 tabular-nums">
          {history.map((row) => (
            <li key={row.number} className="flex flex-wrap items-center gap-2">
              <span>Bản {row.number} · Từ {dateLabel(row.from)}{row.to && " đến " + endLabel(row.to)}</span>
              <span>{historyLabels[row.state]}</span>
              {row.number !== data.current && (
                <button className={button} onClick={() => compare(String(row.number))}>
                  Đối chiếu bản {row.number}
                </button>
              )}
            </li>
          ))}
        </ol>
      )}
    </details>
  );
}

// Review closes an earlier version one millisecond before the next UTC calendar day.
function endLabel(value: string) {
  return dateLabel(value.endsWith("T23:59:59.999Z") ? value.slice(0, 10) : value);
}

function compareArticles(data: Reading, prior: Reading) {
  function group(value: Reading) {
    const result = new Map<string, string[]>();
    for (const p of value.parts) {
      const label = p.article || "Nội dung";
      if (!result.has(label)) result.set(label, []);
      result.get(label)!.push(JSON.stringify([p.clause, p.point, p.text]));
    }
    return result;
  }
  const now = group(data);
  const before = group(prior);
  const changes = new Map<string, string>();
  for (const key of new Set([...now.keys(), ...before.keys()])) {
    if (!now.has(key)) changes.set(key, "Chỉ có ở bản cũ");
    else if (!before.has(key)) changes.set(key, "Chỉ có ở bản mới");
    else if (now.get(key)!.join("\n") !== before.get(key)!.join("\n")) changes.set(key, "Khác nội dung");
  }
  return changes;
}

function articleText(data: Reading, article: string) {
  return data.parts
    .filter((p) => (p.article || "Nội dung") === article)
    .map((p) => [p.point ? p.point + ")" : p.clause ? p.clause + "." : "", p.text].filter(Boolean).join(" "))
    .join("\n\n");
}
function ChangeLinks({ id, article, open }: {
  id: string;
  article: string;
  open: (id: string, article?: string) => void;
}) {
  const [expanded, toggle] = useState(false);
  const [rows, setRows] = useState<Awaited<ReturnType<typeof api.changes>>>();
  const [error, setError] = useState(false);
  useEffect(() => {
    if (!expanded || rows) return;
    const c = new AbortController();
    api.changes(id, article, c.signal).then(value => {
      if (!c.signal.aborted) setRows(value);
    }).catch(() => {
      if (!c.signal.aborted) setError(true);
    });
    return () => c.abort();
  }, [expanded, id, article, rows]);
  if (!/^Điều /u.test(article)) return null;
  return (
    <div className="space-y-2">
      <button type="button" className={button} aria-expanded={expanded} onClick={() => {
        setError(false);
        toggle(!expanded);
      }}>
        Tra sửa đổi của {article}
      </button>
      {expanded && (
        <div className="space-y-2 text-sm text-on-surface-variant" aria-live="polite">
          {error ? <p role="alert">Không tải được liên kết. Đóng và mở lại để thử lại.</p>
            : !rows ? <p>Đang kiểm tra văn bản liên quan…</p>
            : !rows.length ? <p>Chưa tìm thấy liên kết trong phần đã lập chỉ mục. Cần đối chiếu văn bản gốc để xác định hiệu lực.</p>
            : <>
              <p>Liên kết do hệ thống nhận diện. Cần kiểm tra nội dung và thời điểm áp dụng trong văn bản gốc.</p>
              <ul className="space-y-2">
                {rows.map((row, i) => (
                  <li key={[row.id, row.article, row.clause, row.point, i].join("-")}>
                    <button type="button" className={cn(button, "max-w-full whitespace-normal text-left")}
                      onClick={() => open(row.id, row.article)}>
                      {[row.symbol, row.article, row.clause && "khoản " + row.clause, row.point && "điểm " + row.point,
                        row.action === "repeals" ? "Bãi bỏ" : row.action === "replaces" ? "Thay thế" : "Sửa đổi, bổ sung",
                        row.effectiveDate && dateLabel(row.effectiveDate)].filter(Boolean).join(" · ")}
                    </button>
                    <p className="text-pretty">{row.title}</p>
                  </li>
                ))}
              </ul>
            </>}
        </div>
      )}
    </div>
  );
}

export function Reader({
  initial,
  id,
  open,
  ask,
  close,
  onSaved,
}: {
  onSaved: () => void;
  id: string;
  initial?: { article?: string; version?: number; snapshot?: boolean };
  open: (id: string, article?: string) => void;
  ask: (q: string) => void;
  close: () => void;
}) {
  const [data, setData] = useState<Reading>();
  const [prior, setPrior] = useState<Reading>();
  const [article, select] = useState(initial?.article ?? "");
  const [note, edit] = useState("");
  const [following, follow] = useState(false);
  const [large, enlarge] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [compare, setCompare] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    const c = new AbortController();
    Promise.all([api.read(id, c.signal), api.saved(c.signal)])
      .then(([value, list]) => {
        if (c.signal.aborted) return;
        if (initial?.snapshot !== undefined && initial.snapshot !== value.snapshot) {
          setError("Nguồn đã thay đổi. Hãy tra cứu lại để mở đúng bản trích dẫn.");
          return;
        }
        if (initial?.version && initial.version !== value.current) setCompare(String(initial.version));
        else if (initial?.article && !value.parts.some(p => p.article === initial.article)) {
          setError("Bản này không có điều được trích dẫn. Hãy tra cứu lại.");
          return;
        }
        setData(value);
        const item = list.find((s) => s.documentId === id);
        edit(item?.note || "");
        follow(!!item?.following);
      })
      .catch(() => {
        if (!c.signal.aborted) setError("Không thể mở văn bản và ghi chú. Hãy quay lại danh mục và thử lại.");
      });
    return () => c.abort();
  }, [id, initial]);
  useEffect(() => {
    setPrior(undefined);
    if (!compare) return;
    const c = new AbortController();
    api
      .read(id, c.signal, compare)
      .then((v) => {
        if (!c.signal.aborted) setPrior(v);
      })
      .catch(() => {
        if (!c.signal.aborted) {
          setCompare("");
          setError("Không thể tải phiên bản đã chọn. Hãy chọn lại để thử lần nữa.");
        }
      });
    return () => c.abort();
  }, [compare, id]);
  async function save() {
    if (!data) return;
    setSaving(true);
    setError("");
    setMessage("");
    try {
      await api.save(id, note, following, data.revision);
      onSaved();
      setMessage("Đã lưu văn bản và ghi chú riêng.");
    } catch {
      setError("Không thể lưu. Hãy sao chép ghi chú rồi mở lại văn bản để kiểm tra phiên bản mới.");
    } finally {
      setSaving(false);
    }
  }
  const labels = Array.from(
    new Set([...(data?.parts ?? []), ...(prior?.parts ?? [])].map((p) => p.article || "Nội dung")),
  );
  const active = labels.includes(article) ? article : labels[0];
  const current = data ? articleText(data, active) : "";
  const old = prior ? articleText(prior, active) : "";
  function chooseComparison(value: string) {
    if (value === compare) return;
    setError("");
    setPrior(undefined);
    setCompare(value);
  }
  const doc = data?.document;
  const changes = data && prior ? compareArticles(data, prior) : new Map<string, string>();
  return (
    <section className={cn(panelClass, "space-y-4")}>
      <button className={button} onClick={close}>
        Quay lại
      </button>
      {error && (
        <p role="alert" className="text-error">
          {error}
        </p>
      )}
      {!data && !error && <p role="status">Đang mở nội dung…</p>}
      {data && doc && (
        <>
          <h2 className="text-balance text-xl font-semibold">{doc.title}</h2>
          <p className="text-pretty text-sm tabular-nums text-on-surface-variant">
            {doc.issuingAuthority} · Ban hành {dateLabel(doc.issueDate)} · Hiệu lực theo danh mục{" "}
            {dateLabel(doc.effectiveDate)}
          </p>
          {data.snapshot && (
            <p className="text-pretty text-sm">
              Bản trích ngày 23/07/2026, Vietnamese Legal Documents của Thịnh Ngô (CC BY 4.0). Hãy đối chiếu các sửa đổi
              mới hơn.
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {/^https?:\/\//i.test(doc.sourceUrl) && (
              <a className={button} href={doc.sourceUrl} target="_blank" rel="noreferrer">
                Mở nguồn gốc
              </a>
            )}
            <button className={button} aria-pressed={large} onClick={() => enlarge(!large)}>
              Chữ lớn
            </button>
            <button className={button} onClick={() => window.print()}>
              In trang
            </button>
            {data.versions.length > 1 && (
              <StyledSelect
                appearance="erp"
                ariaLabel="So sánh phiên bản"
                value={compare}
                onChange={chooseComparison}
                options={[
                  { value: "", label: "Chọn bản đối chiếu" },
                  ...data.versions
                    .filter((v) => !v.current)
                    .map((v) => ({ value: String(v.number), label: "Bản " + v.number + " · " + dateLabel(v.from) })),
                ]}
              />
            )}
          </div>
          {compare && !prior && !error && <p role="status">Đang đối chiếu…</p>}
          {prior && (
            <div className="space-y-2 text-sm tabular-nums">
              <p className="text-pretty" role="status">
                Có {changes.size} mục khác nhau. Ngày dưới đây áp dụng cho phiên bản văn bản.
                Cần kiểm tra hiệu lực riêng của từng điều tại nguồn gốc.
              </p>
              {data.versions.filter((v) => v.current || v.number === prior.current).map((v) => (
                <p key={v.number}>Bản {v.number} · Từ {dateLabel(v.from)}{v.to && " đến " + endLabel(v.to)}</p>
              ))}
              {changes.size > 0 && (
                <StyledSelect appearance="erp" ariaLabel="Chuyển đến mục có thay đổi"
                  value={changes.has(active) ? active : ""} onChange={select}
                  options={[{ value: "", label: "Chọn mục có thay đổi" },
                    ...Array.from(changes, ([value, reason]) => ({ value, label: value + " · " + reason }))]} />
              )}
            </div>
          )}
          {active ? (
            <div className="grid gap-4 lg:grid-cols-4">
              <div className="min-w-0">
                <StyledSelect
                  appearance="erp"
                  searchable
                  searchPlaceholder="Tìm điều"
                  ariaLabel="Mục lục"
                  value={active}
                  onChange={(v) => {
                    select(v);
                    setMessage("");
                  }}
                  options={labels.map((label) => ({ label, value: label }))}
                  className="w-full"
                />
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    className={button}
                    aria-label="Điều trước"
                    disabled={labels.indexOf(active) <= 0}
                    onClick={() => select(labels[labels.indexOf(active) - 1])}
                  >
                    Trước
                  </button>
                  <button
                    className={button}
                    aria-label="Điều tiếp theo"
                    disabled={labels.indexOf(active) >= labels.length - 1}
                    onClick={() => select(labels[labels.indexOf(active) + 1])}
                  >
                    Tiếp
                  </button>
                </div>
              </div>
              <div className="min-w-0 space-y-3 lg:col-span-3">
                <h3 aria-live="polite" className="text-balance font-semibold">
                  {active}
                </h3>
                <ChangeLinks key={"changes-" + active} id={id} article={active} open={open} />
                {data.versions.length > 1 && active !== "Nội dung" && (
                  <ArticleHistory key={active} id={id} article={active} data={data} compare={chooseComparison} />
                )}
                {prior && (
                  <p role="status">
                    {changes.get(active) ?? "Hai bản giống nhau ở mục này."}
                  </p>
                )}
                <div className={cn("grid gap-4", prior && "md:grid-cols-2")}>
                  {[
                    ...(prior ? [{ label: "Bản " + prior.current, text: old }] : []),
                    { label: data.snapshot ? "Bản trích" : "Bản " + data.current, text: current },
                  ].map((part) => (
                    <article key={part.label}>
                      <h4 className="mb-2 text-balance text-sm text-on-surface-variant">{part.label}</h4>
                      <p
                        className={cn(
                          "whitespace-pre-wrap break-words text-pretty leading-loose",
                          large ? "text-xl" : "text-base",
                        )}
                      >
                        {part.text || "Không có mục này trong bản đã chọn."}
                      </p>
                    </article>
                  ))}
                </div>
                {current && (
                  <div className="flex flex-wrap gap-2">
                    <button
                      className={button}
                      onClick={() =>
                        void navigator.clipboard
                          .writeText(
                            doc.symbol +
                              " · " +
                              active +
                              "\n" +
                              current +
                              "\n" +
                              doc.sourceUrl +
                              (data.snapshot ? "\nThịnh Ngô, Vietnamese Legal Documents, CC BY 4.0, 23/07/2026" : ""),
                          )
                          .then(
                            () => setMessage("Đã sao chép trích dẫn."),
                            () => setError("Trình duyệt không cho phép sao chép."),
                          )
                      }
                    >
                      Sao chép trích dẫn
                    </button>
                    {doc.sourceUrl && (
                      <button
                        className={button}
                        onClick={() => ask(active + " của văn bản tại " + doc.sourceUrl + " quy định gì?")}
                      >
                        Hỏi về mục này
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <p>Chưa có đoạn đã duyệt. Hãy mở nguồn gốc để đọc văn bản.</p>
          )}
          {data.related.length > 0 && (
            <details>
              <summary className="cursor-pointer font-semibold">
                Văn bản liên quan trong bản trích ({data.related.length})
              </summary>
              <ul className="mt-2 space-y-2">
                {data.related.map((r, i) => (
                  <li key={i}>
                    <button className={cn(button, "text-left")} onClick={() => open(r.id)}>
                      {r.relation} · {r.title}
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          )}
          <label className="grid gap-2">
            Ghi chú riêng
            <textarea
              className={inputClass}
              rows={3}
              maxLength={5000}
              value={note}
              onChange={(e) => {
                edit(e.target.value);
                setMessage("");
              }}
            />
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={following} onChange={(e) => follow(e.target.checked)} />
            Theo dõi thay đổi phiên bản, tên, trạng thái, ngày hiệu lực và nguồn trong mục Đã lưu
          </label>
          <button className={primaryCreateButtonClass} onClick={() => void save()} disabled={saving}>
            {saving ? "Đang lưu…" : "Lưu vào thư viện"}
          </button>
          {message && <p role="status">{message}</p>}
        </>
      )}
    </section>
  );
}
