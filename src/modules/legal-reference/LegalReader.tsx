import { useEffect, useState } from "react";
import { legalReferenceService as api, type Reading, type Saved } from "./legalReferenceService";
import { cn } from "../student-management/lib/utils";
import { StyledSelect } from "../../components/common/StyledSelect";
import { primaryCreateButtonClass } from "../../components/common/primaryCreateButton";
import { inputClass, panelClass, secondaryButtonClass as button, dateLabel } from "./legalStyles";

export function SavedLibrary({ open }: { open: (id: string) => void }) {
  const [list, setList] = useState<Saved[]>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const c = new AbortController();
    api
      .saved(c.signal)
      .then(setList)
      .catch(() => {
        if (!c.signal.aborted) setFailed(true);
      });
    return () => c.abort();
  }, []);
  return (
    <section className={cn(panelClass, "space-y-3")}>
      <h2 className="text-balance font-semibold">Văn bản và ghi chú của tôi</h2>
      {failed ? (
        <p role="alert">Không thể tải danh sách. Hãy mở lại mục Đã lưu.</p>
      ) : !list ? (
        <p role="status">Đang tải…</p>
      ) : !list.length ? (
        <p>Chọn Đọc trong danh mục văn bản, sau đó bấm Lưu vào thư viện.</p>
      ) : (
        list.map((item) => (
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
                  ? "Thông tin văn bản đã thay đổi. Hãy đối chiếu lại nguồn."
                  : "Đang theo dõi thông tin danh mục"}
              </p>
            )}
            <p className="whitespace-pre-wrap break-words text-pretty">{item.note}</p>
          </article>
        ))
      )}
    </section>
  );
}

function articleText(data: Reading, article: string) {
  return data.parts
    .filter((p) => (p.article || "Nội dung") === article)
    .map((p) => [p.point ? p.point + ")" : p.clause ? p.clause + "." : "", p.text].filter(Boolean).join(" "))
    .join("\n\n");
}
export function Reader({
  id,
  open,
  ask,
  close,
}: {
  id: string;
  open: (id: string) => void;
  ask: (q: string) => void;
  close: () => void;
}) {
  const [data, setData] = useState<Reading>();
  const [prior, setPrior] = useState<Reading>();
  const [article, select] = useState("");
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
        setData(value);
        const item = list.find((s) => s.documentId === id);
        edit(item?.note || "");
        follow(!!item?.following);
      })
      .catch(() => {
        if (!c.signal.aborted) setError("Không thể mở văn bản và ghi chú. Hãy quay lại danh mục và thử lại.");
      });
    return () => c.abort();
  }, [id]);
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
        if (!c.signal.aborted) setError("Không thể tải phiên bản đã chọn.");
      });
    return () => c.abort();
  }, [compare, id]);
  async function save() {
    setSaving(true);
    setError("");
    setMessage("");
    try {
      await api.save(id, note, following);
      setMessage("Đã lưu văn bản và ghi chú riêng.");
    } catch {
      setError("Không thể lưu ghi chú. Vui lòng thử lại.");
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
  const doc = data?.document;
  return (
    <section className={cn(panelClass, "space-y-4")}>
      <button className={button} onClick={close}>
        Về danh mục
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
                onChange={setCompare}
                options={[
                  { value: "", label: "Chọn bản đối chiếu" },
                  ...data.versions
                    .filter((v) => !v.current)
                    .map((v) => ({ value: String(v.number), label: "Bản " + v.number + " · " + dateLabel(v.from) })),
                ]}
              />
            )}
          </div>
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
                {prior && (
                  <p role="status">
                    {old === current ? "Hai bản giống nhau ở mục này." : "Nội dung mục này khác nhau giữa hai bản."}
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
            Theo dõi thay đổi tên, trạng thái, ngày hiệu lực và nguồn trong mục Đã lưu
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
