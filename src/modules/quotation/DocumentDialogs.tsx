import { documentInfoGroups, type DocumentInfo } from "../../shared/quotation-document-info";
import { userMessage } from "./user-message";
import { useEffect, useId, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from "react";
import { api, createGeneratedExport, formatMoney, hasQuotationCapability } from "./api";
import { formatVndInputValue, parseVndInputValue, updateVndInput } from "./money-input";
import type { AcceptanceRecord, Contract, Quote } from "./types";
import { TaskProgress } from "./Feedback";
import VietnameseDatePicker from "./VietnameseDatePicker";
import ThemedSelect from "./ThemedSelect";
import { TimeInput24 } from "../../components/common/TimeInput24";
import "./document-dialogs.css";

type CompanyPrefill = { name: string; address: string; taxId: string; representativeName: string; phone: string; email: string };
type Notify = (message: string, kind?: "success" | "error") => void;
type ContractTemplateOption = { id: string; name: string; originalFilename: string; extension: string };

function templateFormat(extension: string) {
  return extension === "docx" ? "Word" : extension === "xlsx" ? "Excel" : "PDF";
}

function FieldWithHelp({ label, help, children }: { label: string; help: string; children: (id: string) => ReactNode }) {
  const fieldId = useId();
  const tooltipId = useId();
  return (
    <div className="document-dialog-field">
      <div className="document-dialog-field-head">
        <label htmlFor={fieldId}>{label}</label>
        <span className="document-field-help">
          <button
            type="button"
            className="document-field-help-btn"
            aria-label={`Hướng dẫn ${label.replace(/\s*\*$/, "")}`}
            aria-describedby={tooltipId}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="10" />
              <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
              <line x1="12" y1="17" x2="12.01" y2="17" />
            </svg>
          </button>
          <span id={tooltipId} role="tooltip" className="document-field-help-tooltip">
            {help}
          </span>
        </span>
      </div>
      {children(fieldId)}
    </div>
  );
}

function DocumentDialog({ className = "document-dialog", labelledBy, busy, onClose, children }: {
  className?: string; labelledBy: string; busy: boolean; onClose: () => void; children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (!element || element.open) return;
    element.showModal();
    return () => { if (element.open) element.close(); };
  }, []);
  return <dialog ref={dialog} className={className} aria-labelledby={labelledBy}
    onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}
    onClick={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
    {children}
  </dialog>;
}

async function loadContractTemplates() {
  if (!hasQuotationCapability("quotation-template:read")) return [];
  return (await api<{ templates: ContractTemplateOption[] }>("/api/contract-templates")).templates;
}

async function generateSavedCommercialFile(url: string): Promise<string | undefined> {
  if (!hasQuotationCapability("quotation-ai:manage")) return "Bạn chưa có quyền AI; chứng từ đã được lưu để tạo file sau.";
  try { await createGeneratedExport(url); }
  catch (error) { if (error instanceof Error && error.name === "AbortError") throw error; return error instanceof Error ? error.message : "Chưa tạo được file. Chứng từ đã được giữ lại."; }
}

export function todayLocal() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

export function ApprovedEstimatePickerDialog({ contracts, onClose, onSelect, notify }: {
  contracts: Contract[]; onClose: () => void; onSelect: (quote: Quote) => void; notify: Notify;
}) {
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    api<{ quotes: Quote[] }>("/api/quotes?status=approved")
      .then(({ quotes: items }) => {
        if (live) setQuotes(items.filter((quote) => !contracts.some((contract) => contract.quoteId === quote._id)));
      })
      .catch((error) => { if (live) notify(userMessage(error, "Không tải được dự toán đã duyệt."), "error"); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [contracts, notify]);
  const selectId = useId();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const quote = quotes.find((item) => item._id === selectedId);
    if (!quote) return;
    setBusy(true);
    onSelect(quote);
  };
  return <DocumentDialog className="document-dialog document-dialog-picker" labelledBy="estimate-picker-title" busy={busy} onClose={onClose}>
      <div className="document-dialog-head"><div><h2 id="estimate-picker-title">Tạo hợp đồng từ dự toán</h2><p>Chọn một dự toán đã duyệt để bắt đầu.</p></div><div className="document-dialog-head-actions"><button type="button" aria-label="Đóng" onClick={onClose}>×</button></div></div>
      <form onSubmit={submit}>
        <div className="document-dialog-body">
          {loading ? <p className="document-dialog-note">Đang tải dự toán…</p> : quotes.length ? <div className="document-dialog-field">
            <label htmlFor={selectId}>Dự toán đã duyệt</label>
            <ThemedSelect
              id={selectId}
              label="Dự toán đã duyệt"
              value={selectedId}
              onChange={setSelectedId}
              options={[
                { value: "", label: "Chọn dự toán" },
                ...quotes.map((quote) => ({
                  value: quote._id,
                  label: `${quote.quoteNumber} · ${quote.customerName} · ${formatMoney(quote.total, quote.currency)}`,
                })),
              ]}
            />
          </div> : <p className="document-dialog-note">Không còn dự toán đã duyệt nào chưa tạo hợp đồng.</p>}
        </div>
        <div className="document-dialog-actions"><button type="button" className="button button-soft" onClick={onClose}>Đóng</button><button type="submit" className="button button-primary" disabled={loading || !quotes.length || !selectedId}>Tiếp tục</button></div>
      </form>
  </DocumentDialog>;
}

export function ContractCreationDialog({ quote, onClose, onCreated, notify }: {
  quote: Quote; onClose: () => void; onCreated: (id: string, fileError?: string) => void; notify: Notify;
}) {
  const contractTemplateSelectId = useId();
  const [company, setCompany] = useState<CompanyPrefill>({ name: "", address: "", taxId: "", representativeName: "", phone: "", email: "" });
  const [templates, setTemplates] = useState<ContractTemplateOption[]>([]);
  const [templateId, setTemplateId] = useState("");
  const [templatesLoading, setTemplatesLoading] = useState(true);
  const [templateError, setTemplateError] = useState("");
  const [customerName, setCustomerName] = useState(quote.customerName);
  const [customerEmail, setCustomerEmail] = useState(quote.customerEmail);
  const [customerPhone, setCustomerPhone] = useState(quote.customerPhone ?? "");
  const [customerAddress, setCustomerAddress] = useState("");
  const [customerTaxId, setCustomerTaxId] = useState("");
  const [customerRepresentative, setCustomerRepresentative] = useState("");
  const [scope, setScope] = useState("");
  const [projectName, setProjectName] = useState("");
  const [projectAddress, setProjectAddress] = useState("");
  const [deliverables, setDeliverables] = useState("");
  const isVnd = quote.currency.toUpperCase() === "VND";
  const [depositAmountText, setDepositAmountText] = useState("");
  const [otherCurrencyDeposit, setOtherCurrencyDeposit] = useState(0);
  const depositInputRef = useRef<HTMLInputElement>(null);
  const depositAmount = isVnd ? Number(depositAmountText.replace(/\D/g, "")) || 0 : otherCurrencyDeposit;
  const changeDepositAmount = (event: ChangeEvent<HTMLInputElement>) => {
    const raw = event.currentTarget.value;
    const digitsBeforeCursor = raw.slice(0, event.currentTarget.selectionStart ?? raw.length).replace(/\D/g, "").length;
    const digits = raw.replace(/\D/g, "").replace(/^0+(?=\d)/, "");
    if (digits.length > 15) return;
    const formatted = digits ? new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 }).format(Number(digits)) : "";
    setDepositAmountText(formatted);
    requestAnimationFrame(() => {
      const input = depositInputRef.current;
      if (!input || document.activeElement !== input) return;
      let cursor = 0;
      let count = 0;
      while (cursor < formatted.length && count < digitsBeforeCursor) {
        if (/\d/.test(formatted[cursor])) count += 1;
        cursor += 1;
      }
      input.setSelectionRange(cursor, cursor);
    });
  };
  const [bankDetails, setBankDetails] = useState("");
  const [otherTerms, setOtherTerms] = useState("");
  const [paymentTerms, setPaymentTerms] = useState("");
  const [deliveryTerms, setDeliveryTerms] = useState("");
  const [signingPlace, setSigningPlace] = useState("");
  const [signedDate, setSignedDate] = useState(todayLocal());
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [generatingFile, setGeneratingFile] = useState(false);
  const [fileGenerationStartedAt, setFileGenerationStartedAt] = useState<number | null>(null);
  const [createdContractId, setCreatedContractId] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    api<{ company: CompanyPrefill }>("/api/contracts/prefill")
      .then(({ company: value }) => { if (live) setCompany(value); })
      .catch((error) => { if (live) notify(userMessage(error, "Không tải được hồ sơ doanh nghiệp."), "error"); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [notify]);
  useEffect(() => {
    let live = true;
    loadContractTemplates().then((items) => {
      if (!live) return;
      setTemplates(items);
      setTemplateId(items[0]?.id ?? "");
    }).catch((error) => { if (live) setTemplateError(userMessage(error, "Không tải được mẫu hợp đồng.")); })
      .finally(() => { if (live) setTemplatesLoading(false); });
    return () => { live = false; };
  }, []);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || templatesLoading || templateError) return;
    if (depositAmount > quote.total) {
      notify(`Tiền đặt cọc không được vượt quá ${formatMoney(quote.total, quote.currency)}.`, "error");
      depositInputRef.current?.focus();
      return;
    }
    setBusy(true);
    try {
      const { contract } = createdContractId ? { contract: { _id: createdContractId } as Contract } : await api<{ contract: Contract }>("/api/contracts", {
        method: "POST",
        body: JSON.stringify({
          quoteId: quote._id, templateId: templateId || undefined, customerName, customerEmail, customerPhone, customerAddress, customerTaxId,
          customerRepresentative, companyName: company.name, companyAddress: company.address,
          companyTaxId: company.taxId, companyRepresentative: company.representativeName,
          companyPhone: company.phone, companyEmail: company.email,
          scope, projectName, projectAddress, deliverables, depositAmount, bankDetails, otherTerms,
          paymentTerms, deliveryTerms, signingPlace, signedDate,
        }),
      });
      setCreatedContractId(contract._id);
      setFileGenerationStartedAt(Date.now());
      setGeneratingFile(true);
      const fileError = await generateSavedCommercialFile(`/api/contracts/${contract._id}/file?background=1`);
      onCreated(contract._id, fileError);
    } catch (error) { notify(error instanceof Error ? error.message : "Không tạo được hợp đồng.", "error"); }
    finally { setBusy(false); setGeneratingFile(false); setFileGenerationStartedAt(null); }
  };
  return <DocumentDialog labelledBy="contract-create-title" busy={busy} onClose={onClose}>
      <div className="document-dialog-head"><div><h2 id="contract-create-title">Tạo hợp đồng từ dự toán</h2><p>{quote.quoteNumber} · {formatMoney(quote.total, quote.currency)} · {quote.lines.length} hạng mục</p></div><div className="document-dialog-head-actions"><button type="button" aria-label="Đóng" onClick={onClose} disabled={busy}>×</button></div></div>
      {generatingFile && <TaskProgress label="Đang tạo file hợp đồng" estimated status="running" startedAt={fileGenerationStartedAt ?? undefined} />}
      <form onSubmit={(event) => void submit(event)}>
        <div className="document-dialog-body">
          <h3>Mẫu hợp đồng</h3>
          {templatesLoading ? <p className="document-dialog-note">Đang tải mẫu hợp đồng…</p> : templateError ? <p className="document-dialog-note" role="alert">{templateError}</p> : <div className="document-dialog-field">
            <label htmlFor={contractTemplateSelectId}>Chọn mẫu hợp đồng</label>
            <ThemedSelect
              id={contractTemplateSelectId}
              label="Chọn mẫu hợp đồng"
              value={templateId}
              onChange={setTemplateId}
              disabled={busy || templates.length === 0}
              options={
                templates.length
                  ? templates.map((item) => ({ value: item.id, label: `${item.name} (${templateFormat(item.extension)})` }))
                  : [{ value: "", label: "Mẫu Word mặc định" }]
              }
            />
          </div>}
          {!!templates.length && <p className="document-dialog-note">Sau khi tạo, AI sẽ điền thông tin và hạng mục dự toán vào mẫu, rồi lưu file hợp đồng để tải lại trong hồ sơ.</p>}
          <h3>Bên A · Khách hàng</h3>
          <div className="document-dialog-grid"><label>Tên khách hàng *<input required maxLength={250} value={customerName} onChange={(event) => setCustomerName(event.target.value)} /></label><label>Người đại diện *<input required maxLength={250} value={customerRepresentative} onChange={(event) => setCustomerRepresentative(event.target.value)} /></label><label>Địa chỉ *<input required maxLength={250} value={customerAddress} onChange={(event) => setCustomerAddress(event.target.value)} /></label><label>Mã số thuế<input maxLength={250} value={customerTaxId} onChange={(event) => setCustomerTaxId(event.target.value)} /></label><label>Điện thoại<input maxLength={250} value={customerPhone} onChange={(event) => setCustomerPhone(event.target.value)} /></label><label>Email<input type="email" maxLength={250} value={customerEmail} onChange={(event) => setCustomerEmail(event.target.value)} /></label></div>
          <h3>Bên B · Đơn vị thực hiện</h3>
          {loading ? <p>Đang tải hồ sơ doanh nghiệp…</p> : <div className="document-dialog-grid"><label>Tên doanh nghiệp (không bắt buộc)<input maxLength={250} value={company.name} onChange={(event) => setCompany({ ...company, name: event.target.value })} /></label><label>Người đại diện (không bắt buộc)<input maxLength={250} value={company.representativeName} onChange={(event) => setCompany({ ...company, representativeName: event.target.value })} /></label><label>Địa chỉ (không bắt buộc)<input maxLength={250} value={company.address} onChange={(event) => setCompany({ ...company, address: event.target.value })} /></label><label>Mã số thuế<input maxLength={250} value={company.taxId} onChange={(event) => setCompany({ ...company, taxId: event.target.value })} /></label><label>Điện thoại<input maxLength={250} value={company.phone} onChange={(event) => setCompany({ ...company, phone: event.target.value })} /></label><label>Email<input type="email" maxLength={250} value={company.email} onChange={(event) => setCompany({ ...company, email: event.target.value })} /></label></div>}
          <h3>Điều khoản và thời gian</h3>
          <div className="document-dialog-grid"><label>Tên công trình / dự án *<input required maxLength={250} value={projectName} onChange={(event) => setProjectName(event.target.value)} /></label><label>Địa điểm thực hiện *<input required maxLength={250} value={projectAddress} onChange={(event) => setProjectAddress(event.target.value)} /></label></div>
          <div className="document-dialog-grid"><div className="document-dialog-date-field"><span>Ngày ký dự kiến *</span><VietnameseDatePicker label="Ngày ký dự kiến" value={signedDate} onChange={setSignedDate} required clearable={false} /></div><label>Địa điểm ký *<input required maxLength={250} value={signingPlace} onChange={(event) => setSigningPlace(event.target.value)} /></label></div>
          <FieldWithHelp
            label="Phạm vi công việc *"
            help="Mô tả các hạng mục, công việc cần thực hiện và giới hạn trách nhiệm giữa hai bên."
          >
            {(id) => <textarea id={id} required maxLength={4000} rows={3} value={scope} onChange={(event) => setScope(event.target.value)} />}
          </FieldWithHelp>
          <FieldWithHelp
            label="Hồ sơ / sản phẩm bàn giao *"
            help="Liệt kê tài liệu, bản vẽ, thiết bị hoặc sản phẩm cần giao kèm số lượng và định dạng."
          >
            {(id) => <textarea id={id} required maxLength={4000} rows={3} value={deliverables} onChange={(event) => setDeliverables(event.target.value)} placeholder="Ví dụ: danh mục bản vẽ, định dạng, số bộ bàn giao" />}
          </FieldWithHelp>
          <div className="document-dialog-grid"><label>Tiền đặt cọc / tạm ứng (không bắt buộc, {quote.currency}){isVnd ? <span className="document-dialog-money-field"><input ref={depositInputRef} type="text" inputMode="numeric" autoComplete="off" maxLength={22} value={depositAmountText} onChange={changeDepositAmount} placeholder="0" /><span aria-hidden="true">₫</span></span> : <input ref={depositInputRef} type="number" min="0" max={quote.total} step="any" value={otherCurrencyDeposit} onChange={(event) => setOtherCurrencyDeposit(Number(event.target.value))} />}</label><label>Thông tin tài khoản nhận thanh toán<input maxLength={1000} value={bankDetails} onChange={(event) => setBankDetails(event.target.value)} /></label></div>
          <FieldWithHelp
            label="Điều khoản thanh toán *"
            help="Nêu rõ các đợt thanh toán, tỷ lệ %, thời hạn và hình thức chuyển khoản hoặc tiền mặt."
          >
            {(id) => <textarea id={id} required maxLength={4000} rows={3} value={paymentTerms} onChange={(event) => setPaymentTerms(event.target.value)} />}
          </FieldWithHelp>
          <FieldWithHelp
            label="Tiến độ và bàn giao *"
            help="Ghi rõ mốc thời gian bắt đầu, hoàn thành, lịch giao hàng và điều kiện nghiệm thu."
          >
            {(id) => <textarea id={id} required maxLength={4000} rows={3} value={deliveryTerms} onChange={(event) => setDeliveryTerms(event.target.value)} />}
          </FieldWithHelp>
          <label>Điều khoản bổ sung<textarea maxLength={10000} rows={4} value={otherTerms} onChange={(event) => setOtherTerms(event.target.value)} placeholder="Quyền và nghĩa vụ, bất khả kháng, giải quyết tranh chấp…" /></label>
        </div>
        <div className="document-dialog-actions"><button type="button" className="button button-soft" onClick={onClose} disabled={busy}>Hủy</button><button type="submit" className="button button-primary" disabled={busy || loading || templatesLoading || Boolean(templateError)}>{generatingFile ? "AI đang điền và lưu mẫu…" : busy ? "Đang tạo hợp đồng…" : "Tạo hợp đồng"}</button></div>
      </form>
  </DocumentDialog>;
}

export function AcceptanceCreationDialog({ contract, onClose, onCreated, notify }: {
  contract: Contract; onClose: () => void; onCreated: (id: string, fileError?: string) => void; notify: Notify;
}) {
  const acceptanceTemplateSelectId = useId();
  const [templates, setTemplates] = useState<ContractTemplateOption[]>([]);
  const [templateId, setTemplateId] = useState("");
  const [templatesLoading, setTemplatesLoading] = useState(true);
  const [templateError, setTemplateError] = useState("");
  const [acceptedDate, setAcceptedDate] = useState(() => contract.signedDate && contract.signedDate > todayLocal() ? contract.signedDate : todayLocal());
  const [location, setLocation] = useState(contract.signingPlace ?? "");
  const [result, setResult] = useState("");
  const [startTime, setStartTime] = useState("");
  const [endTime, setEndTime] = useState("");
  const [handoverDetails, setHandoverDetails] = useState("");
  const [qualityAssessment, setQualityAssessment] = useState("");
  const isVnd = contract.currency.toUpperCase() === "VND";
  const [settlementAmountText, setSettlementAmountText] = useState(() => isVnd ? formatVndInputValue(contract.total) : String(contract.total));
  const [amountPaidText, setAmountPaidText] = useState(() => isVnd ? formatVndInputValue(contract.depositAmount) : String(contract.depositAmount));
  const settlementAmount = isVnd ? parseVndInputValue(settlementAmountText) : Number(settlementAmountText) || 0;
  const amountPaid = isVnd ? parseVndInputValue(amountPaidText) : Number(amountPaidText) || 0;
  const [paymentDueDays, setPaymentDueDays] = useState("");
  const [notes, setNotes] = useState("");
  const [contractLines, setContractLines] = useState<Contract["lines"]>(() => Array.isArray(contract.lines) ? contract.lines : []);
  const [contractLinesLoading, setContractLinesLoading] = useState(() => !Array.isArray(contract.lines) || contract.lines.length === 0);
  const [contractLinesError, setContractLinesError] = useState("");
  const [quantities, setQuantities] = useState<number[]>(() => (Array.isArray(contract.lines) ? contract.lines : []).map(() => 0));
  const [acceptedDetails, setAcceptedDetails] = useState<string[]>(() => (Array.isArray(contract.lines) ? contract.lines : []).map(() => ""));
  const [busy, setBusy] = useState(false);
  const [generatingFile, setGeneratingFile] = useState(false);
  const [fileGenerationStartedAt, setFileGenerationStartedAt] = useState<number | null>(null);
  const [createdRecordId, setCreatedRecordId] = useState<string | null>(null);
  useEffect(() => {
    if (contractLines.length > 0) {
      setContractLinesLoading(false);
      return;
    }
    let live = true;
    setContractLinesLoading(true);
    setContractLinesError("");
    api<{ quote: Quote }>(`/api/quotes/${contract.quoteId}`)
      .then(({ quote }) => {
        if (!live) return;
        if (!Array.isArray(quote.lines) || quote.lines.length === 0) {
          setContractLinesError("Không tìm thấy sản phẩm trong hợp đồng hoặc dự toán gốc.");
          return;
        }
        setContractLines(quote.lines);
        setQuantities(quote.lines.map(() => 0));
        setAcceptedDetails(quote.lines.map(() => ""));
      })
      .catch((error) => { if (live) setContractLinesError(userMessage(error, "Không tải được sản phẩm từ dự toán gốc.")); })
      .finally(() => { if (live) setContractLinesLoading(false); });
    return () => { live = false; };
  }, [contract._id, contract.quoteId, contractLines.length]);
  useEffect(() => {
    let live = true;
    (hasQuotationCapability("quotation-template:read") ? api<{ templates: ContractTemplateOption[] }>("/api/acceptance-templates") : Promise.resolve({ templates: [] as ContractTemplateOption[] }))
      .then(({ templates: items }) => {
        if (!live) return;
        setTemplates(items);
        setTemplateId(items[0]?.id ?? "");
      })
      .catch((error) => { if (live) setTemplateError(userMessage(error, "Không tải được mẫu nghiệm thu.")); })
      .finally(() => { if (live) setTemplatesLoading(false); });
    return () => { live = false; };
  }, []);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || templatesLoading || templateError || contractLinesLoading || contractLinesError || !contractLines.length || !quantities.some((quantity) => quantity > 0)) return;
    if (!startTime || !endTime) {
      notify("Vui lòng chọn giờ bắt đầu và giờ kết thúc.", "error");
      return;
    }
    if (endTime < startTime) {
      notify("Giờ kết thúc phải sau hoặc bằng giờ bắt đầu.", "error");
      return;
    }
    setBusy(true);
    try {
      const { record } = createdRecordId ? { record: { _id: createdRecordId } as AcceptanceRecord } : await api<{ record: AcceptanceRecord }>("/api/acceptance-records", {
        method: "POST", body: JSON.stringify({ contractId: contract._id, templateId: templateId || undefined, acceptedDate, location, result, notes,
          startTime, endTime, handoverDetails, qualityAssessment,
          settlementAmount, amountPaid,
          paymentDueDays: paymentDueDays === "" ? null : Number(paymentDueDays),
          lines: quantities.map((acceptedQuantity, lineIndex) => ({ lineIndex, acceptedQuantity, acceptedDetails: acceptedQuantity > 0 ? acceptedDetails[lineIndex] ?? "" : "" })),
        }),
      });
      setCreatedRecordId(record._id);
      setFileGenerationStartedAt(Date.now());
      setGeneratingFile(true);
      const fileError = await generateSavedCommercialFile(`/api/acceptance-records/${record._id}/file?background=1`);
      onCreated(record._id, fileError);
    } catch (error) { notify(error instanceof Error ? error.message : "Không tạo được nghiệm thu.", "error"); }
    finally { setBusy(false); setGeneratingFile(false); setFileGenerationStartedAt(null); }
  };
  return <DocumentDialog labelledBy="acceptance-create-title" busy={busy} onClose={onClose}>
      <div className="document-dialog-head"><div><h2 id="acceptance-create-title">Tạo biên bản nghiệm thu</h2><p>Từ hợp đồng {contract.contractNumber}</p></div><div className="document-dialog-head-actions"><button type="button" aria-label="Đóng" onClick={onClose} disabled={busy}>×</button></div></div>
      {generatingFile && <TaskProgress label="Đang tạo file nghiệm thu" estimated status="running" startedAt={fileGenerationStartedAt ?? undefined} />}
      <form onSubmit={(event) => void submit(event)}><div className="document-dialog-body">
        <h3>Mẫu nghiệm thu</h3>
        {templatesLoading ? <p className="document-dialog-note">Đang tải mẫu nghiệm thu và quyết toán…</p> : templateError ? <p className="document-dialog-note" role="alert">{templateError}</p> : <div className="document-dialog-field">
          <label htmlFor={acceptanceTemplateSelectId}>Chọn mẫu nghiệm thu / quyết toán</label>
          <ThemedSelect
            id={acceptanceTemplateSelectId}
            label="Chọn mẫu nghiệm thu / quyết toán"
            value={templateId}
            onChange={setTemplateId}
            disabled={busy || templates.length === 0}
            options={
              templates.length
                ? templates.map((item) => ({ value: item.id, label: `${item.name} (${templateFormat(item.extension)})` }))
                : [{ value: "", label: "Mẫu Word mặc định" }]
            }
          />
        </div>}
        {!!templates.length && <p className="document-dialog-note">Thông tin ngày nghiệm thu, kết quả, khối lượng và quyết toán được điền vào đúng mẫu đã chọn, giữ định dạng file ban đầu.</p>}
        <h3>Sản phẩm / hạng mục trong hợp đồng {!contractLinesLoading && `(${contractLines.length})`}</h3>
        <p className="document-dialog-note">Chọn từng sản phẩm đã nghiệm thu, nhập khối lượng thực tế và ghi nhận tình trạng sản phẩm.</p>
        {contractLinesLoading ? <p className="document-dialog-note" role="status">Đang tải sản phẩm và số lượng từ hợp đồng…</p> : contractLinesError ? <p className="document-dialog-note" role="alert">{contractLinesError}</p> : contractLines.length ? <div className="document-dialog-acceptance-lines" role="region" aria-label="Sản phẩm và thông tin nghiệm thu">
          {contractLines.map((line, index) => {
            const selectionId = `acceptance-line-selected-${index}`;
            const quantityId = `acceptance-line-quantity-${index}`;
            const detailsId = `acceptance-line-details-${index}`;
            return <fieldset className="document-dialog-acceptance-line" key={`${line.catalogItemId}-${index}`}>
              <legend>{line.name}</legend>
              {line.description && <p className="document-dialog-acceptance-line-description">{line.description}</p>}
              {line.sku && <p className="document-dialog-acceptance-line-sku">Mã: {line.sku}</p>}
              <div className="document-dialog-acceptance-line-meta">
                <label className="document-dialog-acceptance-line-choice" htmlFor={selectionId}>
                  <input id={selectionId} type="checkbox" checked={quantities[index] > 0} disabled={busy} onChange={(event) => { const checked = event.currentTarget.checked; setQuantities((current) => current.map((value, i) => i === index ? checked ? line.quantity : 0 : value)); }} />
                  <span>Đưa vào nghiệm thu</span>
                </label>
                <p><span>Số lượng theo hợp đồng</span><strong>{line.quantity} {line.unit}</strong></p>
              </div>
              <div className="document-dialog-acceptance-line-fields">
                <label htmlFor={quantityId}>Số lượng nghiệm thu thực tế
                  <input id={quantityId} type="number" min="0" max={line.quantity} step="any" disabled={busy || quantities[index] <= 0} value={quantities[index]} onChange={(event) => setQuantities((current) => current.map((value, i) => i === index ? Number(event.target.value) : value))} />
                </label>
                <label htmlFor={detailsId}>Thông tin nghiệm thu sản phẩm
                  <input id={detailsId} type="text" maxLength={1000} disabled={busy} value={acceptedDetails[index] ?? ""} onChange={(event) => setAcceptedDetails((current) => current.map((value, i) => i === index ? event.target.value : value))} placeholder="Tình trạng, quy cách, ghi nhận thực tế" />
                </label>
              </div>
            </fieldset>;
          })}
        </div>: <p className="document-dialog-note">Hợp đồng chưa có sản phẩm hoặc hạng mục để nghiệm thu.</p>}
        <div className="document-dialog-grid"><div className="document-dialog-date-field"><span>Ngày nghiệm thu *</span><VietnameseDatePicker label="Ngày nghiệm thu" value={acceptedDate} onChange={setAcceptedDate} min={contract.signedDate ?? undefined} required clearable={false} /></div><label>Địa điểm nghiệm thu *<input required maxLength={250} value={location} onChange={(event) => setLocation(event.target.value)} /></label></div>
        <div className="document-dialog-grid"><div className="document-dialog-date-field"><span>Giờ bắt đầu *</span><TimeInput24 ariaLabel="Giờ bắt đầu" required value={startTime} onChange={setStartTime} className="w-full" /></div><div className="document-dialog-date-field"><span>Giờ kết thúc *</span><TimeInput24 ariaLabel="Giờ kết thúc" required value={endTime} onChange={setEndTime} className="w-full" /></div></div>
        <label>Hồ sơ / sản phẩm đã bàn giao *<textarea required maxLength={4000} rows={3} value={handoverDetails} onChange={(event) => setHandoverDetails(event.target.value)} placeholder={contract.deliverables || "Danh mục hồ sơ, định dạng và số lượng"} /></label>
        <label>Đánh giá chất lượng *<textarea required maxLength={2000} rows={3} value={qualityAssessment} onChange={(event) => setQualityAssessment(event.target.value)} /></label>
        <label>Kết quả nghiệm thu *<textarea required maxLength={2000} rows={3} value={result} onChange={(event) => setResult(event.target.value)} placeholder="Đạt yêu cầu, cần bổ sung, hoặc kết luận khác" /></label>
        <h3>Giá trị quyết toán</h3>
        <div className="document-dialog-grid"><label>Giá trị quyết toán *{isVnd ? <span className="document-dialog-money-field"><input type="text" required inputMode="numeric" autoComplete="off" maxLength={22} value={settlementAmountText} onChange={(event) => updateVndInput(event, setSettlementAmountText)} placeholder={`Tối đa ${formatMoney(contract.total, contract.currency)}`} /><span aria-hidden="true">₫</span></span> : <input type="number" required min="0" max={contract.total} step="any" value={settlementAmountText} onChange={(event) => setSettlementAmountText(event.target.value)} placeholder={`Tối đa ${formatMoney(contract.total, contract.currency)}`} />}</label><label>Đã thực nhận / đặt cọc *{isVnd ? <span className="document-dialog-money-field"><input type="text" required inputMode="numeric" autoComplete="off" maxLength={22} value={amountPaidText} onChange={(event) => updateVndInput(event, setAmountPaidText)} placeholder="Nhập số tiền đã nhận thực tế" /><span aria-hidden="true">₫</span></span> : <input type="number" required min="0" max={settlementAmount || undefined} step="any" value={amountPaidText} onChange={(event) => setAmountPaidText(event.target.value)} placeholder="Nhập số tiền đã nhận thực tế" />}</label><label>Thời hạn thanh toán còn lại (ngày)<input type="number" min="0" max="3650" step="1" value={paymentDueDays} onChange={(event) => setPaymentDueDays(event.target.value)} /></label><div className="document-dialog-balance">Còn phải thanh toán <strong>{settlementAmountText !== "" && amountPaidText !== "" ? formatMoney(Math.max(0, settlementAmount - amountPaid), contract.currency) : "—"}</strong></div></div>
        <label>Ghi chú / tồn tại<textarea maxLength={4000} rows={3} value={notes} onChange={(event) => setNotes(event.target.value)} /></label>
        {!quantities.some((quantity) => quantity > 0) && <p className="document-dialog-note">Cần nghiệm thu ít nhất một hạng mục có khối lượng lớn hơn 0.</p>}
      </div><div className="document-dialog-actions"><button type="button" className="button button-soft" disabled={busy} onClick={onClose}>Hủy</button><button type="submit" className="button button-primary" disabled={busy || templatesLoading || Boolean(templateError) || contractLinesLoading || Boolean(contractLinesError) || !contractLines.length || !quantities.some((quantity) => quantity > 0)}>{busy ? "Đang tạo…" : "Tạo biên bản"}</button></div></form>
  </DocumentDialog>;
}

export function DocumentInfoDialog({ info, acceptance, onSave, onClose }: {
  info: Partial<DocumentInfo>;
  acceptance: boolean;
  onSave: (info: DocumentInfo) => Promise<void>;
  onClose: () => void;
}) {
  const title = useId();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const data = new FormData(event.currentTarget);
    const values = {} as DocumentInfo;
    for (const { fields } of documentInfoGroups) {
      for (const [key, label, required] of fields) {
        values[key] = String(data.get(key) ?? "").trim();
        if (required && !values[key]) {
          setError("Vui lòng nhập " + label.toLowerCase() + ".");
          event.currentTarget.querySelector<HTMLInputElement>('input[name="' + key + '"]')?.focus();
          return;
        }
      }
    }
    setSaving(true);
    setError("");
    try {
      await onSave(values);
      onClose();
    } catch (reason) {
      setError(userMessage(reason, "Không lưu được thông tin. Vui lòng thử lại."));
      setSaving(false);
    }
  }

  return <DocumentDialog labelledBy={title} busy={saving} onClose={onClose}>
    <div className="document-dialog-head">
      <div>
        <h2 id={title}>{acceptance ? "Sửa thông tin nghiệm thu" : "Sửa thông tin hợp đồng"}</h2>
        {acceptance && <p>Thay đổi chỉ áp dụng cho biên bản này và hồ sơ quyết toán. Hợp đồng đã ký được giữ nguyên.</p>}
      </div>
      <div className="document-dialog-head-actions"><button type="button" aria-label="Đóng" disabled={saving} onClick={onClose}>×</button></div>
    </div>
    <form onSubmit={submit}>
      <div className="document-dialog-body">
        {documentInfoGroups.map(({ title, fields }) => <section key={title}>
          <h3>{title}</h3>
          <div className="document-dialog-grid">
            {fields.map(([key, label, required]) => <label key={key}>{label}{required && " *"}
              <input name={key} type={key.endsWith("Email") ? "email" : key.endsWith("Phone") ? "tel" : "text"}
                defaultValue={info[key] ?? ""} required={required} maxLength={250} disabled={saving} />
            </label>)}
          </div>
        </section>)}
      </div>
      {error && <p role="alert" className="shrink-0 px-4 text-sm text-error">{error}</p>}
      <div className="document-dialog-actions">
        <button type="button" className="button button-soft" onClick={onClose} disabled={saving}>Hủy</button>
        <button type="submit" className="button button-primary" disabled={saving}>{saving ? "Đang lưu…" : "Lưu thay đổi"}</button>
      </div>
    </form>
  </DocumentDialog>;
}
