import { useEffect, useId, useState } from "react";
import { api, canUseErpCustomers } from "./api";
import ThemedSelect from "./ThemedSelect";

type Customer = { _id: string; customerCode: string; name: string; phone: string; email?: string };

export default function ErpCustomerPicker({ disabled, onSelect }: { disabled?: boolean; onSelect: (customer: Customer) => void }) {
  const id = useId();
  const [query, setQuery] = useState("");
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const allowed = canUseErpCustomers();

  useEffect(() => {
    if (!open || !allowed) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void api<{ customers: Customer[] }>(`/api/erp/customers?q=${encodeURIComponent(query)}`, { signal: controller.signal })
        .then((data) => {
          setCustomers(data.customers);
          setError("");
        })
        .catch((cause) => {
          if (!controller.signal.aborted) setError(cause.message);
        });
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [open, allowed, query]);

  if (!allowed) return null;

  return (
    <div className="erp-source-picker">
      <button
        type="button"
        className="text-button erp-source-picker-trigger"
        disabled={disabled}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        Chọn khách hàng từ ERP
      </button>
      {open && (
        <div className="erp-source-picker-panel">
          <div className="erp-source-picker-grid">
            <div className="erp-source-picker-field">
              <label htmlFor={id}>Tìm tên, mã hoặc số điện thoại</label>
              <input
                id={id}
                type="text"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                disabled={disabled}
                maxLength={100}
                placeholder="Nhập tên, mã hoặc số điện thoại..."
              />
            </div>
            <div className="erp-source-picker-field">
              <span className="erp-source-picker-select-label">Danh sách khách hàng</span>
              <ThemedSelect
                label="Khách hàng ERP"
                value=""
                disabled={disabled || !customers.length}
                options={[
                  { value: "", label: "Chọn khách hàng" },
                  ...customers.map((customer) => ({
                    value: customer._id,
                    label: `${customer.customerCode} · ${customer.name} · ${customer.phone}`,
                  })),
                ]}
                onChange={(value) => {
                  const selected = customers.find((customer) => customer._id === value);
                  if (selected) {
                    onSelect(selected);
                    setOpen(false);
                  }
                }}
              />
            </div>
          </div>
          {error ? (
            <p className="erp-source-picker-error text-pretty" role="alert">
              {error}
            </p>
          ) : (
            <p className="erp-source-picker-hint text-pretty">
              Thông tin khách hàng được sao chép vào chứng từ. Bạn có thể điều chỉnh trước khi lưu.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
