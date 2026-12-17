import { useEffect, useId, useState } from "react";
import { api, formatMoney } from "./api";
import { loadCatalogProducts } from "./catalog-api";
import type { CatalogItem, Quote } from "./types";

export type ManualProduct = { item: CatalogItem; quantity: string; note: string };

export const validQuantity = (value: string) => Number(value) > 0 && Number(value) <= 1_000_000;

export function createManualEstimate(rows: ManualProduct[], details: {
  templateId: string; customerName: string; customerEmail: string; customerPhone: string; idempotencyKey: string;
}) {
  return api<{ quote: Quote }>("/api/quotes/direct", {
    method: "POST",
    body: JSON.stringify({
      ...details,
      items: rows.map(({ item, quantity, note }) => ({
        catalogItemId: item._id, unit: item.unit, quantity: Number(quantity),
        catalogUpdatedAt: item.updatedAt || item.createdAt,
        ...(note.trim() ? { note: note.trim() } : {}),
      })),
    }),
  });
}

export default function ManualEstimateProducts({ rows, onChange, disabled, exclude, currency, customerQuote = false }: {
  rows: ManualProduct[]; onChange: (rows: ManualProduct[]) => void; disabled: boolean;
  exclude?: string[]; currency?: string; customerQuote?: boolean;
}) {
  const capacity = 100 - (exclude?.length ?? 0);
  const id = useId();
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [query, setQuery] = useState("");
  const [onlySelected, setOnlySelected] = useState(false);
  const [limit, setLimit] = useState(50);
  useEffect(() => {
    if (status !== "loading") return;
    let live = true;
    loadCatalogProducts().then(({ items }) => {
      if (!live) return;
      const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Ho_Chi_Minh" });
      setCatalog(items.filter(item => item.active && (!item.effectiveFrom || item.effectiveFrom <= today) && (!item.effectiveTo || item.effectiveTo >= today)));
      setStatus("ready");
    }).catch(() => { if (live) setStatus("error"); });
    return () => { live = false; };
  }, [status]);

  const selected = new Map(rows.map(row => [row.item._id, row]));
  const search = query.trim().toLocaleLowerCase("vi");
  const matches = onlySelected ? rows.map(row => row.item) : catalog.filter(item =>
    !exclude?.includes(item._id) && (!currency || currency === item.currency) &&
    (!search || `${item.sku} ${item.name} ${item.description}`.toLocaleLowerCase("vi").includes(search)));
  const invalid = rows.filter(row => !validQuantity(row.quantity));
  return <fieldset disabled={disabled} className="col-span-full min-w-0 space-y-3">
    <legend className="text-sm font-semibold text-on-surface">{customerQuote ? "Sản phẩm báo giá" : "Sản phẩm dự toán"}</legend>
    <div className="flex flex-wrap items-end gap-2">
      <label className="min-w-0 flex-1 basis-48">Tìm sản phẩm
        <input type="search" placeholder="Nhập tên hoặc mã sản phẩm" value={query}
          onChange={event => { setQuery(event.target.value); setOnlySelected(false); setLimit(50); }} />
      </label>
      <button type="button" className="button button-soft" aria-pressed={onlySelected}
        onClick={() => { setQuery(""); setOnlySelected(!onlySelected); setLimit(100); }}>
        {onlySelected ? "Xem tất cả" : `Đã chọn (${rows.length})`}
      </button>
    </div>
    {!onlySelected && status === "loading" ? <p role="status">Đang tải bảng giá…</p>
      : !onlySelected && status === "error" ? <div role="alert">Không tải được bảng giá. <button type="button" className="text-button" onClick={() => setStatus("loading")}>Tải lại</button></div>
      : !matches.length ? <p role="status">{onlySelected ? "Chưa chọn sản phẩm." : search ? "Không tìm thấy sản phẩm phù hợp." : currency ? `Không còn sản phẩm có thể thêm với tiền tệ ${currency}.` : "Bảng giá chưa có sản phẩm còn hiệu lực."}</p>
      : <ul className="max-h-80 divide-y divide-outline-variant overflow-y-auto overscroll-contain">
        {matches.slice(0, limit).map(item => {
          const row = selected.get(item._id);
          const update = (patch: Partial<Pick<ManualProduct, "quantity" | "note">>) =>
            onChange(rows.map(current => current === row ? { ...current, ...patch } : current));
          return <li key={item._id} className="py-2">
            <label className="estimate-product-choice">
              <input type="checkbox" checked={Boolean(row)} disabled={!row && rows.length >= capacity}
                onChange={() => onChange(row ? rows.filter(current => current !== row) : [...rows, { item, quantity: "1", note: "" }])} />
              <span className="min-w-0 break-words">{item.name}
                <span className="block text-sm font-normal text-on-surface-variant">{item.sku} · {formatMoney(item.price, item.currency)} / {item.unit}</span>
              </span>
            </label>
            {row && <div className="mt-2 flex flex-wrap gap-3 pl-6">
              {!customerQuote && <label className="min-w-0 basis-32"><span>Số lượng<span className="sr-only"> {item.name} {item.sku}</span></span>
                <input type="number" required min="0" step="any" max={1000000} inputMode="decimal" className="tabular-nums"
                  aria-invalid={!validQuantity(row.quantity)} aria-describedby={!validQuantity(row.quantity) ? id : undefined}
                  value={row.quantity} onChange={event => update({ quantity: event.target.value })} />
              </label>}
              <label className="min-w-0 flex-1 basis-48"><span>Ghi chú<span className="sr-only"> {item.name} {item.sku}</span></span>
                <input maxLength={500} placeholder="Tùy chọn" value={row.note} onChange={event => update({ note: event.target.value })} />
              </label>
            </div>}
          </li>;
        })}
        {matches.length > limit && <li><button type="button" className="text-button" onClick={() => setLimit(limit + 50)}>Xem thêm sản phẩm</button></li>}
      </ul>}
    {rows.length >= capacity && <p role="status">Mỗi {customerQuote ? "báo giá" : "dự toán"} có tối đa 100 sản phẩm từ bảng giá.</p>}
    {invalid.length > 0 && <p id={id} role="alert" className="text-sm text-error">Số lượng phải lớn hơn 0 và không quá 1.000.000. Kiểm tra {invalid.map(row => row.item.sku).join(", ")}.</p>}
  </fieldset>;
}
