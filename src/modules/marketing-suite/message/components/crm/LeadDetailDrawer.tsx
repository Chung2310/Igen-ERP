import { useCustomFieldAccess } from "../../../../shared/custom-fields/plan";
import React, { useEffect, useId, useRef, useState } from "react";
import { ArrowRightLeft, Loader2, MessageCircle, Trash2, X } from "lucide-react";
import type { LeadCollectionStatus, LeadIntakeField } from "../../../../../../shared/marketing-suite/lead-intake";
import { getCompletedLeadModule } from "../../../../../../shared/marketing-suite/lead-customer-transfer";
import { CurrencyInput } from "../../../../../components/common/CurrencyInput";
import { StyledSelect } from "../../../../../components/common/StyledSelect";
import { DateInput24 } from "../../../../../components/common/TimeInput24";
import { primaryCreateButtonClass } from "../../../../../components/common/primaryCreateButton";
import { crmService, type ExtendedLeadCard } from "../../services/crmService";
import { LeadActionMenu, leadActionItemClass, leadDangerActionClass } from "./LeadActionMenu";
import { LeadTelecomInvoices } from "./LeadTelecomInvoices";
import { LeadContractPhotos } from "./LeadContractPhotos";
import { LeadLegalContract } from "./LeadLegalContract";
import { LeadExcelHistory } from "./LeadExcelHistory";
import { LeadChatSummaryBox } from "./LeadChatSummaryBox";
import type { LeadChatSummary } from "../../../../../../shared/marketing-suite/lead-chat-summary";
import { COLLECTION_STATUS_META, isNameField, LEAD_STATUS_META, parseMultiSelectValue, PLATFORM_LABELS, type LeadSocialPlatform } from "./leadSheetUtils";

type BuiltinSystemFieldKey = "customerName" | "phone" | "email" | "company";

function matchedBuiltinSystemKey(field: Pick<LeadIntakeField, "key" | "label" | "type">): BuiltinSystemFieldKey | null {
  const key = field.key.toLowerCase();
  const label = field.label
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase();
  if (isNameField({ key, label: field.label })) return "customerName";
  if (
    field.type === "phone" ||
    /(?:^|_)(?:phone|sdt|so_dien_thoai|dien_thoai|hotline)(?:_|$)/.test(key) ||
    /\b(?:so dien thoai|dien thoai|sdt|phone)\b/.test(label)
  ) {
    return "phone";
  }
  if (field.type === "email" || /(?:^|_)e?mail(?:_|$)/.test(key) || /\bemail\b/.test(label)) {
    return "email";
  }
  if (
    /(?:^|_)(?:company|cong_ty|doanh_nghiep)(?:_|$)/.test(key) ||
    /\b(?:cong ty|doanh nghiep|company)\b/.test(label)
  ) {
    return "company";
  }
  return null;
}

interface LeadDetailDrawerProps {
  branchId?: string;
  lead: ExtendedLeadCard | null;
  configuredFields?: LeadIntakeField[];
  sharedFields?: LeadIntakeField[];
  visibleColumnKeys?: string[];
  onClose: () => void;
  onUpdated: (updated: ExtendedLeadCard) => void;
  onSummaryUpdated?: (leadId: string, summary: LeadChatSummary) => void;
  onOpenChat: (lead: ExtendedLeadCard) => void;
  onOpenModuleSync: (lead: ExtendedLeadCard) => void;
  onRequestDelete: (lead: ExtendedLeadCard) => void;
  onSendZalo?: (lead: ExtendedLeadCard) => void;
  onZaloHistory?: (lead: ExtendedLeadCard) => void;
}

const fieldInputClass =
  "h-9 w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 text-sm text-on-surface placeholder:text-on-surface-variant/60 outline-none focus:border-primary";
const secondaryBtnClass =
  "inline-flex min-h-8 items-center gap-1.5 rounded-xl border border-outline-variant bg-surface-container-lowest px-3 text-xs font-medium text-on-surface hover:bg-surface-container-low focus-visible:outline-1 focus-visible:outline-primary";
const SHOW_RECORDED_NEEDS_IN_CRM: boolean = false;

const statusSelectOptions = Object.entries(LEAD_STATUS_META).map(([key, meta]) => ({ value: key, label: meta.label }));
const collectionSelectOptions = [
  { value: "", label: "Chưa cấu hình" },
  ...Object.entries(COLLECTION_STATUS_META).map(([key, meta]) => ({ value: key, label: meta.label })),
];
const booleanSelectOptions = [
  { value: "", label: "Chưa chọn" },
  { value: "Có", label: "Có" },
  { value: "Không", label: "Không" },
];

export const LeadDetailDrawer: React.FC<LeadDetailDrawerProps> = ({ lead, ...rest }) => {
  if (!lead) return null;
  return <LeadDetailDrawerPanel key={`${lead.id}:${String(lead.updatedAt || "")}`} lead={lead} {...rest} />;
};

function LeadDetailDrawerPanel({
  branchId,
  lead,
  configuredFields = [],
  sharedFields,
  visibleColumnKeys,
  onClose,
  onUpdated,
  onSummaryUpdated,
  onOpenChat,
  onOpenModuleSync,
  onRequestDelete,
  onSendZalo,
  onZaloHistory,
}: LeadDetailDrawerProps & { lead: ExtendedLeadCard }) {
  const syncedModule = lead.moduleSync?.targetModule ?? getCompletedLeadModule(lead.customerTransfer);
  const titleId = useId();
  const baseId = useId();
  const drawerRef = useRef<HTMLDivElement>(null);
  const customFieldsEnabled = useCustomFieldAccess();
  const [customerName, setCustomerName] = useState(lead.customerName || "");
  const [phone, setPhone] = useState(lead.phone || "");
  const [email, setEmail] = useState(lead.email || "");
  const [company, setCompany] = useState(lead.company || "");
  const [productOfChoice, setProductOfChoice] = useState(lead.productOfChoice || "");
  const [status, setStatus] = useState<ExtendedLeadCard["status"]>(lead.status || "cold");
  const [value, setValue] = useState(Number(lead.value) || 0);
  const [collectionStatus, setCollectionStatus] = useState<LeadCollectionStatus | "">(lead.collectionStatus || "");
  const [answers, setAnswers] = useState<Record<string, string>>(() => ({ ...(lead.answers || {}) }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    drawerRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !saving && !drawerRef.current?.querySelector("dialog[open]")) {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus();
    };
  }, [saving, onClose]);

  if (!lead) return null;

  const snapshotFields = lead.intakeFields || [];
  const visibleColumnKeySet = visibleColumnKeys ? new Set(visibleColumnKeys) : null;
  const hasActiveTableSchema = sharedFields !== undefined || configuredFields.length > 0;
  const baseFieldList = sharedFields !== undefined
    ? sharedFields
    : configuredFields.length > 0
      ? configuredFields
      : snapshotFields;
  const rawFieldList = !customFieldsEnabled ? [] : visibleColumnKeySet
    ? baseFieldList.filter((field) => visibleColumnKeySet.has(field.key))
    : baseFieldList;
  const linkedKeysBySystem = new Map<BuiltinSystemFieldKey, string[]>();
  const fieldList: LeadIntakeField[] = [];
  for (const field of rawFieldList) {
    const builtinKey = matchedBuiltinSystemKey(field);
    if (builtinKey) {
      const existing = linkedKeysBySystem.get(builtinKey) || [];
      existing.push(field.key);
      linkedKeysBySystem.set(builtinKey, existing);
      continue;
    }
    fieldList.push(field);
  }
  const allKnownFieldKeySet = new Set(rawFieldList.map(field => field.key));
  const extraAnswerKeys = !customFieldsEnabled || hasActiveTableSchema || visibleColumnKeySet
    ? []
    : Object.keys(answers).filter(key => !key.startsWith("__") && !allKnownFieldKeySet.has(key) && Boolean(answers[key]?.trim()));

  const showSystemCustomerName = !visibleColumnKeySet || visibleColumnKeySet.has("customerName") || linkedKeysBySystem.has("customerName");
  const showSystemPhone = !visibleColumnKeySet || visibleColumnKeySet.has("phone") || linkedKeysBySystem.has("phone");
  const showSystemEmail = !visibleColumnKeySet || visibleColumnKeySet.has("email") || linkedKeysBySystem.has("email");
  const showSystemCompany = !visibleColumnKeySet || visibleColumnKeySet.has("company") || linkedKeysBySystem.has("company");
  const showSystemStatus = !visibleColumnKeySet || visibleColumnKeySet.has("status");
  const showSystemValue = !visibleColumnKeySet || visibleColumnKeySet.has("value");
  const showSystemProduct = !visibleColumnKeySet || visibleColumnKeySet.has("productOfChoice");
  const showSystemCollectionStatus = !visibleColumnKeySet || visibleColumnKeySet.has("collectionStatus");
  const hasVisibleSystemFields =
    showSystemCustomerName ||
    showSystemPhone ||
    showSystemEmail ||
    showSystemCompany ||
    showSystemStatus ||
    showSystemValue ||
    showSystemProduct ||
    showSystemCollectionStatus;

  const excelSourceLabel = lead.excelImportSource?.trim();
  const sourceCaption = excelSourceLabel
    ? excelSourceLabel.toLowerCase() === "excel"
      ? "Excel"
      : `Excel · ${excelSourceLabel}`
    : lead.sourcePlatform
      ? PLATFORM_LABELS[lead.sourcePlatform as LeadSocialPlatform]
      : "Tạo thủ công";

  async function handleSave(event: React.FormEvent) {
    event.preventDefault();
    if (!lead) return;
    if (!customerName.trim()) {
      setError("Họ tên khách hàng không được để trống.");
      return;
    }

    const syncedAnswers = { ...answers };
    const systemValues: Record<BuiltinSystemFieldKey, string> = {
      customerName: customerName.trim(),
      phone: phone.trim(),
      email: email.trim(),
      company: company.trim(),
    };
    for (const [sysKey, linkedKeys] of linkedKeysBySystem.entries()) {
      const val = systemValues[sysKey];
      for (const answerKey of linkedKeys) {
        if (val) syncedAnswers[answerKey] = val;
        else delete syncedAnswers[answerKey];
      }
    }

    setSaving(true);
    setError("");
    try {
      const updated = await crmService.updateLead(lead.id, {
        customerName: customerName.trim(),
        phone: phone.trim(),
        email: email.trim(),
        company: company.trim(),
        productOfChoice: productOfChoice.trim(),
        status,
        value: Math.max(0, Number(value) || 0),
        ...(collectionStatus ? { collectionStatus } : {}),
        ...(customFieldsEnabled ? { answers: syncedAnswers } : {}),
      });
      onUpdated(updated);
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Không thể cập nhật Lead.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/45" role="presentation" onClick={() => { if (!saving) onClose(); }}>
      <div
        ref={drawerRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
        className="flex h-dvh w-full max-w-xl flex-col border-l border-outline-variant bg-surface-container-lowest text-left text-on-surface shadow-xl outline-none"
      >
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-outline-variant px-4 py-3.5 sm:px-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="h-5 w-1 shrink-0 rounded-full bg-primary" aria-hidden="true" />
            <div className="min-w-0">
              <h3 id={titleId} className="truncate text-base font-semibold text-on-surface text-balance">
                {lead.customerName}
              </h3>
              <p className="text-xs text-on-surface-variant">
                {sourceCaption}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label="Đóng"
            data-erp-modal-close
            className="flex size-7 shrink-0 items-center justify-center rounded-full bg-error text-on-error focus-visible:outline-1 focus-visible:outline-primary"
          >
            <X aria-hidden="true" className="size-4" />
          </button>
        </header>

        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-outline-variant bg-surface-container-low px-4 py-2.5 sm:px-5">
          <button
            type="button"
            disabled={Boolean(syncedModule)}
            onClick={() => onOpenModuleSync(lead)}
            className={`${secondaryBtnClass} disabled:cursor-not-allowed disabled:opacity-60`}
          >
            <ArrowRightLeft aria-hidden="true" className="size-3.5" />
            {syncedModule
              ? `Đã chuyển sang ${syncedModule === "students" ? "Học viên" : syncedModule === "healthcare" ? "Bệnh nhân" : "Lao động"}`
              : "Đồng bộ khách hàng"}
          </button>
          {onSendZalo && <button type="button" className={secondaryBtnClass} onClick={() => onSendZalo(lead)}>Gửi mẫu Zalo</button>}
          <LeadActionMenu label="Thêm" ariaLabel="Thao tác khác của Lead" disabled={saving}>{close => <>
          <button type="button" onClick={() => { close(); onOpenChat(lead); }} className={leadActionItemClass}>
            <MessageCircle aria-hidden="true" className="size-3.5 text-primary" />
            Mở hội thoại
          </button>
          {onZaloHistory && <button type="button" className={leadActionItemClass} onClick={() => { close(); onZaloHistory(lead); }}>Lịch sử gửi Zalo</button>}
          <button
            type="button"
            onClick={() => { close(); onRequestDelete(lead); }}
            className={leadDangerActionClass}
          >
            <Trash2 aria-hidden="true" className="size-3.5" />
            Xóa Lead
          </button>
          </>}</LeadActionMenu>
        </div>

        <LeadLegalContract key={branchId} lead={lead} branchId={branchId} inputClass={fieldInputClass} buttonClass={secondaryBtnClass} />
        <form onSubmit={(event) => void handleSave(event)} className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-5">
            {error && <p role="alert" className="rounded-xl border border-error/30 bg-error-container px-3 py-2 text-xs text-on-error-container">{error}</p>}

            <LeadChatSummaryBox
              leadId={lead.id}
              initialSummary={lead.chatSummary}
              hasConversation={Boolean(lead.sourceConversationId || lead.telecomConversationId)}
              onSummaryUpdated={(summary) => onSummaryUpdated?.(lead.id, summary)}
            />

            {lead.telecomSubscriberCode && <LeadTelecomInvoices leadId={lead.id} subscriberCode={lead.telecomSubscriberCode}
              onOpenSource={invoice => onOpenChat({ ...lead, sourceConversationId: invoice.conversationId, sourceAccountId: invoice.pageId, sourcePlatform: invoice.platform })} />}
            {lead.hasContractPhotos && <section className="space-y-2">
              <h4 className="text-balance text-sm font-semibold">Ảnh hợp đồng</h4>
              <LeadContractPhotos leadId={lead.id} onOpenSource={photo =>
                onOpenChat({ ...lead, sourceConversationId: photo.conversationId, sourceAccountId: photo.pageId, sourcePlatform: photo.platform })} />
            </section>}
            {lead.excelImportSource && <LeadExcelHistory leadId={lead.id} />}
            {SHOW_RECORDED_NEEDS_IN_CRM && Boolean(lead.needs?.length) && <section aria-label="Nhu cầu đã ghi nhận" className="space-y-2">
              <h4 className="text-sm font-semibold">Nhu cầu đã ghi nhận</h4>
              <ul className="space-y-2">{lead.needs?.map(need => <li key={need.id} className="rounded-md border border-outline-variant p-3 text-sm">
                <p className="font-medium">{need.title} · {need.groupLabel}</p>
                {customFieldsEnabled && Object.entries(need.answers || {}).map(([key, answer]) => <p key={key} className="text-on-surface-variant">{fieldList.find(field => field.key === key)?.label || key} · {answer}</p>)}
              </li>)}</ul>
            </section>}
            {customFieldsEnabled && (fieldList.length > 0 || extraAnswerKeys.length > 0 || !hasVisibleSystemFields) && (
              <section className="space-y-3">
                <h4 className="text-xs font-semibold text-on-surface-variant">Thông tin Lead theo bộ cột của bạn</h4>

                {fieldList.length === 0 && extraAnswerKeys.length === 0 ? (
                  <p className="rounded-xl border border-outline-variant bg-surface-container-low p-3 text-xs text-on-surface-variant text-pretty">
                    Chưa có cột tùy chỉnh nào cho Lead này. Bấm <strong>+ Thêm cột</strong> ngay trên bảng để tự đưa các trường bạn cần vào.
                  </p>
                ) : (
                <div className="space-y-3">
                  {fieldList.map(field => {
                    const currentVal = answers[field.key] || "";
                    const type = field.type || "text";
                    const inputId = `${baseId}-ans-${field.key}`;
                    return (
                      <div key={field.key} className="space-y-1.5">
                        <label htmlFor={inputId} className="block text-xs font-medium text-on-surface">
                          {field.label}
                          {field.required !== false && <span className="ml-1 text-error">*</span>}
                        </label>

                        {type === "long_text" ? (
                          <textarea
                            id={inputId}
                            aria-label={field.label}
                            rows={2}
                            value={currentVal}
                            onChange={(event) => setAnswers(current => ({ ...current, [field.key]: event.target.value }))}
                            className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 text-sm text-on-surface outline-none focus:border-primary"
                          />
                        ) : type === "single_select" ? (
                          <StyledSelect
                            ariaLabel={field.label}
                            value={currentVal}
                            options={[{ value: "", label: "Chưa chọn" }, ...(field.options || []).map(opt => ({ value: opt, label: opt }))]}
                            onChange={(next) => setAnswers(current => ({ ...current, [field.key]: next }))}
                            className="h-9 rounded-xl"
                          />
                        ) : type === "multi_select" ? (
                          <div className="flex flex-wrap gap-1.5" role="group" aria-label={field.label}>
                            {(field.options || []).map(opt => {
                              const activeSet = new Set(parseMultiSelectValue(currentVal));
                              const checked = activeSet.has(opt);
                              return (
                                <label
                                  key={opt}
                                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-2.5 py-1 text-xs ${
                                    checked
                                      ? "border-primary bg-primary-container text-on-primary-container"
                                      : "border-outline-variant bg-surface-container-lowest text-on-surface"
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={(event) => {
                                      const next = new Set(parseMultiSelectValue(currentVal));
                                      if (event.target.checked) next.add(opt);
                                      else next.delete(opt);
                                      setAnswers(current => ({ ...current, [field.key]: [...next].join(", ") }));
                                    }}
                                    className="size-3.5 accent-primary"
                                  />
                                  <span>{opt}</span>
                                </label>
                              );
                            })}
                          </div>
                        ) : type === "checkbox" ? (
                          <StyledSelect
                            ariaLabel={field.label}
                            value={currentVal}
                            options={booleanSelectOptions}
                            onChange={(next) => setAnswers(current => ({ ...current, [field.key]: next }))}
                            className="h-9 rounded-xl"
                          />
                        ) : type === "currency" ? (
                          <CurrencyInput
                            id={inputId}
                            aria-label={field.label}
                            allowEmpty
                            value={currentVal}
                            onChange={(nextVal) => setAnswers(current => ({ ...current, [field.key]: nextVal ? String(nextVal) : "" }))}
                            className={`${fieldInputClass} tabular-nums`}
                          />
                        ) : type === "date" ? (
                          <DateInput24
                            ariaLabel={field.label}
                            value={/^\d{4}-\d{2}-\d{2}$/.test(currentVal) ? currentVal : ""}
                            onChange={(nextVal) => setAnswers(current => ({ ...current, [field.key]: nextVal }))}
                            className="min-h-9 rounded-xl"
                          />
                        ) : (
                          <input
                            id={inputId}
                            aria-label={field.label}
                            type={type === "email" ? "email" : type === "phone" ? "tel" : "text"}
                            inputMode={type === "number" ? "decimal" : undefined}
                            value={currentVal}
                            onChange={(event) => setAnswers(current => ({ ...current, [field.key]: event.target.value }))}
                            className={fieldInputClass}
                          />
                        )}
                      </div>
                    );
                  })}

                  {extraAnswerKeys.map(key => {
                    const inputId = `${baseId}-extra-${key}`;
                    return (
                      <div key={key} className="space-y-1">
                        <label htmlFor={inputId} className="block text-xs text-on-surface-variant">{key}</label>
                        <input
                          id={inputId}
                          value={answers[key] || ""}
                          onChange={(event) => setAnswers(current => ({ ...current, [key]: event.target.value }))}
                          className={fieldInputClass}
                        />
                      </div>
                    );
                  })}
                </div>
              )}
              </section>
            )}

            {hasVisibleSystemFields && (
              <section className={`space-y-3 ${fieldList.length > 0 || extraAnswerKeys.length > 0 ? "border-t border-outline-variant pt-4" : ""}`}>
                <h4 className="text-xs font-semibold text-on-surface-variant">Thông tin CRM hệ thống</h4>
                <div className="grid gap-3 sm:grid-cols-2">
                  {showSystemCustomerName && (
                    <div className="space-y-1">
                      <label htmlFor={`${baseId}-name`} className="block text-xs text-on-surface-variant">Họ và tên *</label>
                      <input id={`${baseId}-name`} value={customerName} onChange={(event) => setCustomerName(event.target.value)} className={fieldInputClass} />
                    </div>
                  )}
                  {showSystemPhone && (
                    <div className="space-y-1">
                      <label htmlFor={`${baseId}-phone`} className="block text-xs text-on-surface-variant">Số điện thoại</label>
                      <input id={`${baseId}-phone`} type="tel" value={phone} onChange={(event) => setPhone(event.target.value)} className={fieldInputClass} />
                    </div>
                  )}
                  {showSystemEmail && (
                    <div className="space-y-1">
                      <label htmlFor={`${baseId}-email`} className="block text-xs text-on-surface-variant">Email</label>
                      <input id={`${baseId}-email`} type="email" value={email} onChange={(event) => setEmail(event.target.value)} className={fieldInputClass} />
                    </div>
                  )}
                  {showSystemCompany && (
                    <div className="space-y-1">
                      <label htmlFor={`${baseId}-company`} className="block text-xs text-on-surface-variant">Doanh nghiệp</label>
                      <input id={`${baseId}-company`} value={company} onChange={(event) => setCompany(event.target.value)} className={fieldInputClass} />
                    </div>
                  )}
                  {showSystemStatus && (
                    <div className="space-y-1">
                      <span className="block text-xs text-on-surface-variant">Trạng thái xử lý</span>
                      <StyledSelect
                        ariaLabel="Trạng thái xử lý"
                        value={status}
                        options={statusSelectOptions}
                        onChange={(next) => setStatus(next as ExtendedLeadCard["status"])}
                        className="h-9 rounded-xl"
                      />
                    </div>
                  )}
                  {showSystemValue && (
                    <div className="space-y-1">
                      <label htmlFor={`${baseId}-value`} className="block text-xs text-on-surface-variant">Giá trị dự kiến (VNĐ)</label>
                      <CurrencyInput
                        id={`${baseId}-value`}
                        value={value}
                        onChange={(nextVal) => setValue(nextVal)}
                        className={`${fieldInputClass} tabular-nums`}
                      />
                    </div>
                  )}
                  {showSystemProduct && (
                    <div className="space-y-1">
                      <label htmlFor={`${baseId}-product`} className="block text-xs text-on-surface-variant">Nhu cầu / Sản phẩm chính</label>
                      <input id={`${baseId}-product`} value={productOfChoice} onChange={(event) => setProductOfChoice(event.target.value)} className={fieldInputClass} />
                    </div>
                  )}
                  {showSystemCollectionStatus && (
                    <div className="space-y-1">
                      <span className="block text-xs text-on-surface-variant">Tình trạng thu thập</span>
                      <StyledSelect
                        ariaLabel="Tình trạng thu thập"
                        value={collectionStatus}
                        options={collectionSelectOptions}
                        onChange={(next) => setCollectionStatus(next as LeadCollectionStatus | "")}
                        className="h-9 rounded-xl"
                      />
                    </div>
                  )}
                </div>
              </section>
            )}
          </div>

          <footer className="flex shrink-0 items-center justify-end gap-2 border-t border-outline-variant bg-surface-container-lowest px-4 py-3 sm:px-5">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="min-h-9 rounded-xl border border-outline-variant px-3.5 text-xs font-medium text-on-surface hover:bg-surface-container-low focus-visible:outline-1 focus-visible:outline-primary"
            >
              Đóng
            </button>
            <button type="submit" disabled={saving} className={primaryCreateButtonClass}>
              {saving && <Loader2 aria-hidden="true" className="size-3.5 animate-spin" />}
              {saving ? "Đang lưu…" : "Lưu thay đổi"}
            </button>
          </footer>
        </form>
      </div>
    </div>
  );
};
