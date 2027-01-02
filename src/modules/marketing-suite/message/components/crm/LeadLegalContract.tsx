import React, { useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check, CircleCheck, Download, FilePenLine, FileText, History, Plus, Settings2, Trash2, Upload, X } from "lucide-react";
import { ConfirmDialog } from "../../../../../components/common/ConfirmDialog";
import { CurrencyInput } from "../../../../../components/common/CurrencyInput";
import { primaryCreateButtonClass } from "../../../../../components/common/primaryCreateButton";
import { apiFetch, apiFetchResponse } from "../../../../shared/lib/apiFetch";
import { notifyLocalLeadChange, type ExtendedLeadCard } from "../../services/crmService";
import { cn } from "../../../../student-management/lib/utils";
import { ContractPage, TemplateEditor, names, readable, requiredTags } from "./ContractTemplateTools";
import { contractFee, extraNames, feeLines, lineAmount, type FeeLine, type ContractFields, type ContractState, type FirmPolicy, type TemplateEntry, type TemplateSource } from "../../../../../../shared/marketing-suite/legal-contract";

const emptyPolicy: FirmPolicy = { template: "", fixed: 0, rate: 0, days: 0, revision: 0 };
const amount = (value: number) => value.toLocaleString("vi-VN") + " ₫";
const day = (value: string) => value.split("-").reverse().join("/");
const labels = { number: "Số hợp đồng", customer: "Khách hàng", phone: "Điện thoại", address: "Địa chỉ", service: "Nội dung dịch vụ" };

export function LeadLegalContract({ lead, branchId, inputClass: baseInput, buttonClass: baseButton, onDismiss }: {
  lead: Pick<ExtendedLeadCard, "id" | "customerName" | "phone" | "productOfChoice" | "value" | "answers">;
  branchId?: string; inputClass: string; buttonClass: string;
  onDismiss?: () => void;
}) {
  const inputClass = cn(baseInput, "mt-1 block h-12 w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 text-base! font-normal text-on-surface outline-none focus:border-primary");
  const buttonClass = cn(baseButton, "min-h-11 whitespace-normal px-4 text-base focus-visible:outline-2 focus-visible:outline-primary");
  const primary = cn(primaryCreateButtonClass, "min-h-12 gap-2 px-6 text-base");
  const quiet = cn(buttonClass, "border-transparent bg-transparent px-3 text-on-surface-variant hover:bg-surface-container");
  const accent = cn(buttonClass, "gap-2 border-transparent bg-primary-container text-on-primary-container hover:border-primary hover:bg-primary-container");
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(Boolean(onDismiss));
  const changed = useRef(false);
  useLayoutEffect(() => {
    if (!open || dialog.current?.open) return;
    dialog.current?.showModal();
    void request("load");
  }, [open]);
  const [data, setData] = useState<ContractState>();
  const [mode, setMode] = useState<"view" | "edit" | "policy">("view");
  const [policy, setPolicy] = useState(emptyPolicy);
  const [historyId, setHistoryId] = useState("");
  const [source, setSource] = useState<TemplateSource>("company");
  const [step, setStep] = useState(0);
  const [editing, setEditing] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [largePrint, setLargePrint] = useState(() => window.innerWidth < 768);
  const [extra, setExtra] = useState<Record<string, string>>({});
  const panel = useRef<HTMLDivElement>(null);
  const uploadInput = useRef<HTMLInputElement>(null);
  const steps = ["Chọn mẫu", "Thông tin", "Chi phí", "Kiểm tra và ký"];
  const current = mode === "view" ? 3 : step;
  useLayoutEffect(() => {
    if (!open || !data) return;
    panel.current?.scrollTo?.(0, 0);
    panel.current?.focus();
  }, [mode, current, open, !!data]);
  const endpoint = `/omni-inbox/leads/${encodeURIComponent(lead.id)}/legal-contract`;
  const [fields, setFields] = useState<ContractFields>({
    number: "", customer: lead.customerName || "", phone: lead.phone || "", address: lead.answers?.dia_chi || lead.answers?.address || "",
    service: lead.productOfChoice || "", basis: Number(lead.value) || 0,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState(false);
  const record = data?.contract;
  const missing = requiredTags.filter(key => !policy.template.includes("{{" + key + "}}"));
  const customNames = extraNames(policy.template);
  const lines = feeLines(policy);
  const basis = Number.isSafeInteger(fields.basis) ? fields.basis : 0;
  const total = contractFee(policy, basis);
  const editable = mode === "policy" || data?.admin || data?.policy?.flexible;
  const history = data?.history?.filter(item => mode !== "policy" || item.shared) ?? [];
  const selectedEntry = history.find(item => item.id === historyId);

  function updateLines(fees: FeeLine[]) {
    setPolicy({ ...policy, fixed: 0, rate: 0, fees });
  }
  const feeEditor = <section aria-label="Chi tiết phí" className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h4 className="text-balance text-lg font-semibold">Chi tiết phí</h4>
      {editable && <button type="button" className={accent} disabled={lines.length >= 40}
        onClick={() => updateLines([...lines, { name: "", kind: "fixed", quantity: 1, value: 0 }])}><Plus className="size-5" aria-hidden="true"/>Thêm khoản phí</button>}
    </div>
    {lines.length === 0 && <p className="text-pretty text-on-surface-variant">Chưa có khoản phí.</p>}
    {lines.map((line, i) => {
      const change = (patch: Partial<FeeLine>) => updateLines(lines.map((row, j) => i === j ? { ...row, ...patch } : row));
      const price = line.kind === "percent" ? "Tỷ lệ (%)" : line.kind === "unit" ? "Đơn giá (đồng)" : "Số tiền (đồng)";
      return editable ? <fieldset key={i} className="min-w-0 space-y-1 border-t border-outline-variant pt-4">
        <legend className="sr-only">Khoản phí {i + 1}</legend>
        <div className={cn("grid grid-cols-2 gap-3", line.kind === "unit" ? "lg:grid-cols-4" : "lg:grid-cols-3")}>
          <label className="col-span-2 lg:col-span-1">Tên khoản phí<input className={inputClass} required maxLength={100} value={line.name} onChange={e => change({ name: e.target.value })}/></label>
          <label className={cn(line.kind === "unit" && "col-span-2 lg:col-span-1")}>Cách tính<select className={inputClass} value={line.kind}
            onChange={e => change({ kind: e.target.value as FeeLine["kind"], value: 0, quantity: 1 })}>
            <option value="fixed">Cố định</option><option value="percent">Theo tỷ lệ</option><option value="unit">Theo số lượng</option>
          </select></label>
          <label className={cn(line.kind === "unit" && "col-span-2 lg:col-span-1")}>{price}{line.kind === "percent"
            ? <input className={inputClass} type="number" min="0.01" max="100" step="0.01" required value={line.value || ""} onChange={e => change({ value: Number(e.target.value) })}/>
            : <CurrencyInput className={inputClass} required value={line.value} onChange={value => change({ value })}/>}</label>
          {line.kind === "unit" && <label className="col-span-2 lg:col-span-1">Số lượng<input className={inputClass} type="number" required min="1" max="1000000"
            value={line.quantity || ""} onChange={e => change({ quantity: Number(e.target.value) })}/></label>}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-semibold tabular-nums">{mode === "policy" && line.kind === "percent" ? line.value + "%" : amount(lineAmount(line, basis))}</span>
          <button type="button" className={cn(quiet, "hover:text-error")} aria-label={"Xóa khoản phí " + (i + 1)} onClick={() => updateLines(lines.filter((_, j) => i !== j))}><Trash2 className="size-4" aria-hidden="true"/>Xóa</button>
        </div>
      </fieldset> : <p key={i} className="break-words tabular-nums">{line.name} · {amount(lineAmount(line, basis))}</p>;
    })}
  </section>;

  function chooseTemplate(origin: "company" | "draft", state = data) {
    const original = state?.policy || emptyPolicy;
    const selected = origin === "draft" ? state?.contract?.policy : original;
    setPolicy({ ...original, template: selected?.template ?? "", wordName: selected?.wordName,
      fees: selected && (state?.admin || original.flexible) ? feeLines(selected) : original.fees });
    setSource(origin);
    setEditing(false);
    setHistoryId("");
    setError("");
  }

  async function importTemplate(selected: File) {
    setError("");
    setBusy(true);
    try {
      if (selected.size > 5 * 1024 * 1024) throw new Error("Tệp vượt quá 5 MB.");
      const word = /\.docx$/i.test(selected.name);
      if (!word && !/\.txt$/i.test(selected.name)) throw new Error("Chọn tệp .docx hoặc .txt.");
      const form = new FormData();
      form.append("file", selected);
      const { template, entry } = await apiFetch<{ template: string; entry: TemplateEntry }>(endpoint + "/templates",
        { method: "POST", params: { branchId, shared: mode === "policy" }, body: form });
      setData(current => current && ({ ...current, history: [entry, ...(current.history ?? [])] }));
      setPolicy({ ...policy, template, wordName: word ? selected.name : undefined });
      setHistoryId(entry.id);
      setEditing(true);
      setSource("history");
    } catch (err) { setError(err instanceof Error ? err.message : "Không đọc được tệp."); }
    finally { setBusy(false); }
  }

  async function restoreTemplate(id: string) {
    if (!id) return chooseTemplate("company");
    setBusy(true);
    setError("");
    try {
      const previous = await apiFetch<Pick<FirmPolicy, "template" | "wordName" | "fees">>(endpoint + "/templates/" + id, { params: { branchId } });
      setPolicy({ ...policy, template: previous.template, wordName: previous.wordName,
        fees: editable && previous.fees ? previous.fees : data?.policy?.fees, fixed: data?.policy?.fixed ?? 0, rate: data?.policy?.rate ?? 0 });
      setSource("history");
      setHistoryId(id);
      setEditing(requiredTags.some(key => !previous.template.includes("{{" + key + "}}")));
    } catch (err) { setError(err instanceof Error ? err.message : "Không tải được mẫu."); }
    finally { setBusy(false); }
  }

  async function download(kind: "company" | "draft" | "filled") {
    setBusy(true);
    setError("");
    try {
      const version = kind === "company" ? data?.policy?.revision : record?.version;
      const res = selectedEntry && kind !== "filled"
        ? await apiFetchResponse(endpoint + "/templates/" + historyId, { params: { branchId, download: true } })
        : await apiFetchResponse(endpoint + "/word", { params: { branchId, source: kind, version } });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(await res.blob());
      link.download = kind === "filled" ? record!.number + ".docx" : selectedEntry?.name || policy.wordName || "mau.docx";
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    } catch (err) { setError(err instanceof Error ? err.message : "Không tải được tệp."); }
    finally { setBusy(false); }
  }


  const urlFor = (path: string) => endpoint + path + "&branchId=" + encodeURIComponent(branchId ?? "");
  const company = data?.policy;
  const gallery = [
    ...(company ? [{ id: "", name: company.wordName || "Mẫu công ty", title: "Mặc định", word: Boolean(company.wordName),
      url: company.wordName ? urlFor("/word?source=company&version=" + company.revision) : undefined, text: readable(company.template) }] : []),
    ...history.slice(0, expanded ? history.length : 3).map(item => ({
      id: item.id, name: item.name, word: /\.docx$/i.test(item.name), text: "",
      title: (item.shared ? "Công ty" : "Lead này") + " · " + new Date(item.createdAt).toLocaleString("vi-VN", {timeZone:"Asia/Ho_Chi_Minh", dateStyle:"short", timeStyle:"short"}),
      url: urlFor("/templates/" + item.id + "?download=true"),
    })),
  ];
  const picker = <div className="space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h3 data-typography="section-title" className="text-balance text-lg font-semibold">{mode === "policy" ? "Mẫu công ty" : "Mẫu hợp đồng"}</h3>
      <div className="flex flex-wrap gap-2">
        <input ref={uploadInput} hidden type="file" accept=".docx,.txt" aria-label="Chọn tệp hợp đồng" onChange={event => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void importTemplate(file);
        }}/>
        <button type="button" className={accent} onClick={() => uploadInput.current?.click()}><Upload className="size-5" aria-hidden="true"/>Tải mẫu mới</button>
        {history.length > 3 && <button type="button" className={quiet} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          <History className="size-5" aria-hidden="true"/>{expanded ? "Thu gọn" : "Lịch sử (" + history.length + ")"}
        </button>}
      </div>
    </div>
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {gallery.map((item, i) => {
        const selected = source !== "draft" && historyId === item.id;
        return <button type="button" key={item.id} aria-pressed={selected} disabled={busy}
          className={cn("relative flex min-w-0 items-center gap-3 overflow-hidden rounded-xl border border-outline-variant bg-surface-container-lowest text-left hover:border-primary focus-visible:outline-2 focus-visible:outline-primary sm:flex-col sm:items-stretch sm:gap-0",
            selected && "border-primary ring-1 ring-primary")}
          onClick={() => { if (!selected) void restoreTemplate(item.id); }}>
          <div className={cn("flex w-20 shrink-0 self-stretch items-center justify-center overflow-hidden py-2 sm:h-48 sm:w-full sm:py-4",
            selected ? "bg-primary-container text-on-primary-container" : item.word ? "bg-secondary-container text-on-secondary-container" : "bg-tertiary-container text-on-tertiary-container")} aria-hidden="true" inert>
            <FileText className={cn("size-9", i < 4 && "sm:hidden")} aria-hidden="true"/>
            {i < 4 && <div className="hidden text-on-surface sm:block"><ContractPage key={item.url} url={item.url} text={item.text} thumbnail word={item.word}/></div>}
          </div>
          <span className="flex min-w-0 flex-1 flex-col gap-1 py-3 pr-10 sm:p-4">
            <span className="break-words font-semibold">{item.name}</span>
            <span className="text-sm tabular-nums text-on-surface-variant">{item.title}</span>
          </span>
          {selected && <span className="absolute right-2 top-2 inline-flex size-7 items-center justify-center rounded-full bg-on-primary-container text-primary-container">
            <Check aria-hidden="true" className="size-5"/><span className="sr-only">Đã chọn</span>
          </span>}
        </button>;
      })}
    </div>
    {source === "draft" && <p role="status">Mẫu bản nháp</p>}
    <div className="flex flex-wrap items-center gap-2">
      {mode === "edit" && <button type="button" className={quiet} aria-expanded={editing}
        onClick={() => setEditing(!editing)}><FilePenLine className="size-5" aria-hidden="true"/>{editing ? "Đóng chỉnh sửa" : "Chỉnh mẫu"}</button>}
      {(policy.wordName || selectedEntry) && <button className={quiet} type="button" onClick={() => void download(source === "draft" ? "draft" : "company")}><Download className="size-5" aria-hidden="true"/>Tải mẫu</button>}
    </div>
    {(mode === "policy" || editing) && <TemplateEditor template={policy.template} word={!!policy.wordName} feeCount={lines.length}
      inputClass={inputClass} buttonClass={buttonClass} onChange={template => { setPolicy({ ...policy, template }); setError(""); }}/>}
  </div>;

  function checkTemplate() {
    if (!missing.length) return true;
    setEditing(true);
    setError("Hãy chèn các thông tin còn thiếu vào mẫu gồm " + missing.map(key => names[key]).join(", ") + ".");
    return false;
  }
  async function request(action: "load" | "policy" | "edit" | "sign") {
    if ((action === "policy" || action === "edit") && !checkTemplate()) return;
    setBusy(true);
    setError("");
    try {
      const version = record?.version ?? 0;
      const { template, days, revision, flexible } = policy;
      if ((action === "edit" || action === "policy") && (!lines.length || lines.some(line => !line.name.trim() || line.value <= 0)))
        throw new Error("Thêm ít nhất một khoản phí và nhập tên, giá trị lớn hơn 0 cho từng khoản.");
      const settings = { template, revision, source, historyId: historyId || undefined, fees: editable ? lines : undefined };
      const body = action === "policy" ? { ...settings, fixed: 0, rate: 0, days, flexible: Boolean(flexible) } : action === "sign" ? { version } :
        action === "edit" ? { ...fields, extra: customNames.map(label => ({ label, value: extra[label] || "" })), version, ...settings } : undefined;
      const payload = JSON.stringify(body, (key, value) => key !== "template" && typeof value === "string" ? value.trim() : value);
      const suffix = action === "policy" || action === "sign" ? "/" + action : "";
      const result = await apiFetch<{ data: ContractState }>(endpoint + suffix, {
        params: { branchId }, method: !body ? "GET" : action === "sign" ? "POST" : "PUT",
        body: payload,
      });
      const next = result.data;
      if (action === "edit" || action === "sign") changed.current = true;
      setData(next);
      chooseTemplate("company", next);
      if (next.contract) {
        const { number, customer, phone, address, service, basis } = next.contract;
        setFields({ number, customer, phone, address, service, basis });
      }
      setStep(0);
      setExpanded(false);
      setExtra(Object.fromEntries(next.contract?.extra?.map(item => [item.label, item.value]) ?? []));
      setMode(next.contract || !next.canEdit || (!next.policy && !next.admin) ? "view" : "edit");
      setConfirm(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể xử lý hợp đồng.");
    } finally { setBusy(false); }
  }

  return <>
    {!onDismiss && <div className="px-4 pt-3 text-sm sm:px-5"><button type="button" className={buttonClass} aria-haspopup="dialog" onClick={() => {
      setOpen(true);
      setData(undefined);
      setMode("view");
      setStep(0);
    }}>Hợp đồng dịch vụ pháp lý</button></div>}
    {open && <dialog ref={dialog} aria-label="Hợp đồng dịch vụ pháp lý" onClose={() => {
      setOpen(false);
      onDismiss?.();
      if (changed.current) notifyLocalLeadChange();
      changed.current = false;
    }}
      onCancel={event => { if (busy) event.preventDefault(); }}
      className="m-0 h-dvh max-h-dvh w-screen max-w-full bg-surface p-0 text-base text-on-surface backdrop:bg-surface [&_label]:text-base! [&_h3]:text-lg! [&_h4]:text-lg!">
      <div className="flex h-full min-h-0 flex-col">
        <header className="border-b border-outline-variant bg-surface-container-lowest px-4 py-3 sm:px-8">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-2">
            <h2 data-typography="page-title" className="flex items-center gap-3 text-balance text-lg! font-semibold">
              <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary-container text-on-primary-container"><FilePenLine aria-hidden="true" className="size-6"/></span>
              {mode === "policy" ? "Mẫu và biểu phí" : "Hợp đồng"}
            </h2>
            <div className="flex shrink-0 gap-1">
              {data?.admin && mode !== "policy" && (mode === "view" || step === 0) &&
                <button type="button" className={quiet} aria-label="Quản lý mẫu và phí" title="Quản lý mẫu và phí" disabled={busy} onClick={() => { chooseTemplate("company"); setMode("policy"); }}><Settings2 aria-hidden="true" className="size-5"/><span className="hidden sm:inline">Quản lý mẫu và phí</span></button>}
              <button type="button" className={quiet} disabled={busy} onClick={() => dialog.current?.close()}><X aria-hidden="true" className="size-5"/>Đóng</button>
            </div>
          </div>
          {mode !== "policy" && data && !record?.signedOn && (mode !== "view" || record) && <ol aria-label="Các bước tạo hợp đồng" className="mx-auto mt-3 flex max-w-4xl items-center gap-2">
            {steps.map((title, i) => <li key={title} aria-current={current === i ? "step" : undefined}
              className={cn("flex items-center gap-2 font-medium", i < steps.length - 1 && "grow", current !== i && "text-on-surface-variant")}>
              <span className={cn("inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-surface-container tabular-nums",
                current === i && "bg-on-primary-container font-semibold text-primary-container",
                i < current && "bg-primary-container text-on-primary-container")}>{i < current ? <Check aria-hidden="true" className="size-5"/> : i + 1}</span>
              <span className={cn("whitespace-nowrap", current === i ? "font-semibold" : "sr-only sm:not-sr-only")}>{title}</span>
              {i < steps.length - 1 && <span aria-hidden="true" className={cn("h-0.5 flex-1 rounded-full bg-outline-variant", i < current && "bg-primary")}/>}
            </li>)}
          </ol>}
        </header>
        <div ref={panel} tabIndex={-1} aria-label={mode === "policy" ? "Thiết lập mẫu" : steps[current]}
          className="min-h-0 flex-1 overflow-y-auto px-4 py-5 outline-none sm:px-8 sm:py-8">
          {busy && <p role="status" className="mx-auto mb-3 max-w-5xl">Đang xử lý…</p>}
          <fieldset disabled={busy} className="mx-auto min-w-0 max-w-6xl space-y-5">
            {mode === "view" && data && !record && <p className="text-pretty">{company ? "Lead chưa có hợp đồng." : data.admin ? "Chưa có mẫu hợp đồng." : "Chưa có mẫu và biểu phí công ty."}</p>}
            {mode === "view" && record && <div className="space-y-4">
              <div className="mx-auto max-w-4xl space-y-2">
                <h3 data-typography="section-title" className="break-words text-lg font-semibold">{record.number} · {record.customer}</h3>
                <p className={cn("inline-flex items-center gap-2 rounded-xl px-3 py-2 text-pretty tabular-nums", record.signedOn ? "bg-primary-container text-on-primary-container" : "bg-tertiary-container text-on-tertiary-container")} role="status">{record.signedOn && <CircleCheck className="size-5 shrink-0" aria-hidden="true"/>}{record.signedOn
                  ? "Đã ký ngày " + day(record.signedOn) + " · Đã tạo khoản phải thu " + amount(record.total) + " · Hạn thu " + day(record.dueOn!)
                  : "Bản nháp · " + amount(record.total)}</p>
                {!record.signedOn && !data?.canSign && <p>Cần quyền quản lý Lead và tài chính để xác nhận ký.</p>}
              </div>
              {record.policy.wordName && <div className="mx-auto flex max-w-4xl flex-wrap gap-2" role="group" aria-label="Chế độ đọc">
                <button type="button" aria-pressed={largePrint} className={cn(buttonClass,largePrint && "border-primary bg-primary-container text-on-primary-container")} onClick={() => setLargePrint(true)}>Đọc chữ lớn</button>
                <button type="button" aria-pressed={!largePrint} className={cn(buttonClass,!largePrint && "border-primary bg-primary-container text-on-primary-container")} onClick={() => setLargePrint(false)}>Bố cục Word</button>
              </div>}
              {record.policy.wordName && !largePrint
                ? <ContractPage key={record.version} text={record.document} word url={urlFor("/word?source=filled&version=" + record.version)}/>
                : <ContractPage key="large" text={record.document}/>}
            </div>}
            {mode === "edit" && <form id="lead-contract-steps" className="space-y-5"
              onSubmit={e => {
                e.preventDefault();
                if (step === 0 && !checkTemplate()) return;
                setError("");
                if (step < 2) setStep(step + 1);
                else void request("edit");
              }}>
              {step === 0 && picker}
              {step === 1 && <div className="mx-auto max-w-4xl space-y-4 rounded-xl border border-outline-variant bg-surface-container-lowest p-4 sm:p-6">
                <h3 data-typography="section-title" className="text-balance text-lg font-semibold">Thông tin hợp đồng</h3>
                <div className="grid gap-4 sm:grid-cols-2">
                  {Object.entries(labels).map(([key, label]) => {
                    const required = ["number","customer","service"].includes(key) || policy.template.includes(key === "phone" ? "{{dien_thoai}}" : "{{dia_chi}}");
                    return <label className={cn("font-medium", key === "service" && "sm:col-span-2")} key={key}>{label}{required && " *"}
                      <input className={inputClass} value={fields[key as keyof typeof labels]} required={required}
                        maxLength={({number:80,customer:200,phone:40,address:500,service:4000})[key]}
                        onChange={e => setFields({ ...fields, [key]: e.target.value })} />
                    </label>;
                  })}
                  {customNames.map(label => <label key={label} className="font-medium">{label} *
                    <input className={inputClass} required maxLength={500} value={extra[label] ?? ""}
                      onChange={event => setExtra({ ...extra, [label]: event.target.value })}/>
                  </label>)}
                </div>
              </div>}
              {step === 2 && <div className="mx-auto max-w-5xl space-y-4 rounded-xl border border-outline-variant bg-surface-container-lowest p-4 sm:p-6">
                {(lines.some(line => line.kind === "percent") || policy.template.includes("{{gia_tri}}")) &&
                  <label className="block max-w-md">Giá trị tính phí (đồng)
                    <CurrencyInput className={inputClass} required value={fields.basis} onChange={basis => setFields({ ...fields, basis })} />
                  </label>}
                {feeEditor}
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-primary-container p-4 text-on-primary-container tabular-nums" aria-live="polite">
                  <p>Tổng phí · {policy.days ? "Hạn thu sau ký " + policy.days + " ngày" : "Thu khi ký"}</p>
                  <strong className="text-xl font-semibold">{amount(total)}</strong>
                </div>
              </div>}
            </form>}
            {mode === "policy" && <form id="lead-contract-policy" className="space-y-5" onSubmit={e => { e.preventDefault(); void request("policy"); }}>
              {picker}
              <div className="space-y-4 rounded-xl border border-outline-variant bg-surface-container-lowest p-4 sm:p-6">
                {feeEditor}
                <label className="flex items-center gap-2">
                  <input type="checkbox" className="size-5 shrink-0 accent-primary" checked={Boolean(policy.flexible)} onChange={e => setPolicy({ ...policy, flexible: e.target.checked })}/>
                  Cho phép người quản lý Lead điều chỉnh phí trên từng hợp đồng
                </label>
                <label className="block max-w-md">Số ngày đến hạn thu kể từ khi xác nhận ký
                  <input className={inputClass} required type="number" min="0" max="3650" value={policy.days} onChange={e => setPolicy({ ...policy, days: Number(e.target.value) })}/>
                </label>
              </div>
            </form>}
          </fieldset>
        </div>
        <footer className="border-t border-outline-variant bg-surface-container-lowest px-4 py-3 sm:px-8" style={{ paddingBottom: "max(.75rem, env(safe-area-inset-bottom))" }}>
          {error && !confirm && <p role="alert" className="mx-auto mb-2 max-w-6xl text-pretty text-error">{error}</p>}
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-end gap-2">
            {!data && error && <button type="button" className={buttonClass} disabled={busy} onClick={() => void request("load")}>Thử lại</button>}
            {mode === "policy" && <>
              <button type="button" className={cn(buttonClass,"mr-auto")} disabled={busy} onClick={() => { chooseTemplate("company"); setMode(!record ? "edit" : "view"); }}>Hủy</button>
              <button form="lead-contract-policy" type="submit" className={primary} disabled={busy}>Lưu mẫu và biểu phí</button>
            </>}
            {mode === "edit" && <>
              {step > 0 && <button type="button" className={cn(buttonClass,"mr-auto")} disabled={busy} onClick={() => { setError(""); setStep(step - 1); }}><ArrowLeft aria-hidden="true" className="size-5"/>Quay lại</button>}
              <button form="lead-contract-steps" type="submit" className={primary} disabled={busy}>
                {step === 2 ? "Lưu nháp" : "Tiếp tục"} <ArrowRight aria-hidden="true" className="size-5"/>
              </button>
            </>}
            {mode === "view" && record && <>
              {!record.signedOn && data?.canEdit && <button type="button" className={cn(buttonClass,"mr-auto")} disabled={busy}
                onClick={() => { chooseTemplate("draft"); setStep(2); setMode("edit"); }}><FilePenLine aria-hidden="true" className="size-5"/>Chỉnh sửa</button>}
              {record.policy.wordName && <button className={quiet} type="button" disabled={busy} onClick={() => void download("filled")}><Download aria-hidden="true" className="size-5"/>Word</button>}
              <a download={record.number + ".txt"} className={quiet} href={"data:text/plain;charset=utf-8," + encodeURIComponent(record.document)}><Download aria-hidden="true" className="size-5"/>TXT</a>
              {!record.signedOn && data?.canSign && <button type="button" className={primary} disabled={busy} onClick={() => setConfirm(true)}>Xác nhận đã ký</button>}
            </>}
          </div>
        </footer>
      </div>
      {record && <ConfirmDialog native appearance="erp" isOpen={confirm} isSubmitting={busy} error={error}
        title="Xác nhận hợp đồng đã ký?" confirmLabel="Xác nhận đã ký" tone="warning"
        description={`Hợp đồng ${record.number} của ${record.customer} sẽ bị khóa. Tài chính sẽ ghi nhận khoản phải thu ${amount(record.total)}.`}
        onClose={() => { setConfirm(false); setError(""); }} onConfirm={() => request("sign")} />}
    </dialog>}
  </>;
}
