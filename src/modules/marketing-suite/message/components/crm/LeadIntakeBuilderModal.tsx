import React, { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Loader2, Plus, Settings2, Sparkles, Trash2 } from "lucide-react";
import { ErpModal } from "../../../../../components/common/ErpModal";
import { StyledSelect } from "../../../../../components/common/StyledSelect";
import { primaryCreateButtonClass } from "../../../../../components/common/primaryCreateButton";
import { LEAD_INTAKE_FIELD_TYPES, type LeadIntakeField, type LeadIntakeFieldType, type LeadNeedGroup } from "../../../../../../shared/marketing-suite/lead-intake";
import { crmService } from "../../services/crmService";
import { LEAD_INTAKE_TEMPLATES, missingTemplateFields } from "./leadIntakeTemplates";
import { TelecomInvoiceSettingsPanel } from "./TelecomInvoiceSettings";
import { FIELD_TYPE_META, LEGAL_CONTRACT_COLUMN_KEY, PLATFORM_LABELS, loadSheetLayout, saveSheetLayout, toIntakeFieldKey, type LeadAccountOption } from "./leadSheetUtils";

type EditableField = LeadIntakeField & {
  _localId: string;
  _new?: boolean;
  type: LeadIntakeFieldType;
  required: boolean;
  options: string[];
  _keyEdited?: boolean;
  _typeEdited?: boolean;
};

interface LeadIntakeBuilderModalProps {
  isOpen: boolean;
  accounts: LeadAccountOption[];
  initialAccountKey?: string;
  initialAddColumn?: boolean;
  focusFieldKey?: string;
  hideOcrSettings?: boolean;
  sheetScope?: string;
  onContractApplied?: (scope: string) => void;
  onClose: () => void;
  onSaved: (account: LeadAccountOption | null, applyToAllAccounts?: boolean) => void;
}

const fieldInputClass =
  "h-9 w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 text-sm text-on-surface placeholder:text-on-surface-variant/60 outline-none focus:border-primary disabled:opacity-50";
const secondaryBtnClass =
  "inline-flex min-h-9 items-center justify-center gap-1.5 rounded-xl border border-outline-variant bg-surface-container-lowest px-3 text-xs font-medium text-on-surface hover:bg-surface-container-low focus-visible:outline-1 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50";
const SHOW_NEED_GROUPS_IN_CRM: boolean = false;

function makeFieldId() {
  return `col_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function normalizeEditableFields(fields: LeadIntakeField[]): EditableField[] {
  return fields.map(field => ({
    _localId: makeFieldId(),
    key: field.key || "",
    label: field.label || "",
    question: field.question || "",
    type: field.type || "text",
    required: field.required !== false,
    options: Array.isArray(field.options) ? [...field.options] : [],
    _keyEdited: Boolean(field.key),
    _typeEdited: true,
  }));
}

function emptyField(): EditableField {
  return { _localId: makeFieldId(), _new: true, key: "", label: "", question: "", type: "text", required: true, options: [] };
}

const starterFields = LEAD_INTAKE_TEMPLATES[0].fields;

function inferFieldType(key: string): LeadIntakeFieldType {
  if (/^(?:so_dien_thoai|dien_thoai|sdt|phone)(?:_|$)/.test(key)) return "phone";
  if (/^(?:dia_chi_email|email)(?:_|$)/.test(key)) return "email";
  if (/^ngay_(?:sinh|hen|dat_lich|du_kien)(?:_|$)/.test(key)) return "date";
  if (/^(?:ngan_sach|muc_gia|hoc_phi)(?:_|$)/.test(key)) return "currency";
  return "text";
}

const fieldTypeSelectOptions = LEAD_INTAKE_FIELD_TYPES.map(type => ({
  value: type,
  label: FIELD_TYPE_META[type].shortLabel,
}));

const newColumnOptions = [{ value: LEGAL_CONTRACT_COLUMN_KEY, label: "Hợp đồng" }, ...fieldTypeSelectOptions];

export const LeadIntakeBuilderModal: React.FC<LeadIntakeBuilderModalProps> = ({
  isOpen,
  initialAccountKey,
  initialAddColumn = false,
  focusFieldKey,
  ...rest
}) => {
  if (!isOpen) return null;
  return (
    <LeadIntakeBuilderModalBody
      key={`${initialAccountKey || "company"}:${initialAddColumn ? 1 : 0}:${focusFieldKey || ""}`}
      initialAccountKey={initialAccountKey}
      initialAddColumn={initialAddColumn}
      focusFieldKey={focusFieldKey}
      {...rest}
    />
  );
};

function LeadIntakeBuilderModalBody({
  accounts,
  initialAccountKey,
  initialAddColumn = false,
  focusFieldKey,
  hideOcrSettings = false,
  sheetScope = "all",
  onContractApplied,
  onClose,
  onSaved,
}: Omit<LeadIntakeBuilderModalProps, "isOpen">) {
  const [selectedAccountKey, setSelectedAccountKey] = useState<string>(() => {
    if (initialAccountKey && initialAccountKey !== "company" && accounts.some(a => `${a.platform}:${a.accountId}` === initialAccountKey)) {
      return initialAccountKey;
    }
    return "company";
  });
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [busy, setBusy] = useState<"" | "suggest" | "draft" | "save">("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [goal, setGoal] = useState("");
  const [aiPrompt, setAiPrompt] = useState("");
  const [completionMessage, setCompletionMessage] = useState("Cảm ơn anh/chị đã cung cấp thông tin, bên em sẽ tư vấn ngay ạ.");
  const [fields, setFields] = useState<EditableField[]>([]);
  const [contractLabel, setContractLabel] = useState<string | null>(null);
  const initialFields = useRef<EditableField[]>([]);
  const contractInput = useRef<HTMLInputElement>(null);
  const hasContract = contractLabel !== null;
  useEffect(() => {
    if (hasContract) contractInput.current?.focus();
  }, [hasContract]);
  const [needGroups, setNeedGroups] = useState<LeadNeedGroup[]>([]);
  const [hasOwnProfile, setHasOwnProfile] = useState(false);
  const [hasBaseProfile, setHasBaseProfile] = useState(false);
  const [templateId, setTemplateId] = useState("");
  const selectedTemplate = LEAD_INTAKE_TEMPLATES.find(template => template.id === templateId);
  const [applyToAllAccounts, setApplyToAllAccounts] = useState(false);
  const [inheritsSharedProfile, setInheritsSharedProfile] = useState(false);
  const [sourceDocumentIds, setSourceDocumentIds] = useState<string[]>([]);
  const [showAiPanel, setShowAiPanel] = useState(false);
  const [expandedFieldId, setExpandedFieldId] = useState<string>();

  const newLabelInputRef = useRef<HTMLInputElement>(null);
  const focusedLabelInputRef = useRef<HTMLInputElement>(null);
  const expandedSettingsRef = useRef<HTMLDivElement>(null);
  const pendingFocusNewRowRef = useRef(false);
  const pendingFocusTargetRef = useRef(false);
  const pendingSharedScopeSelectionRef = useRef<boolean | null>(null);

  const selectedAccount = useMemo(
    () => (selectedAccountKey === "company" ? null : accounts.find(acc => `${acc.platform}:${acc.accountId}` === selectedAccountKey) || null),
    [accounts, selectedAccountKey],
  );

  const scopeOptions = useMemo(
    () => [
      { value: "company", label: "Bộ trường chung của doanh nghiệp" },
      { value: "company_all", label: "Dùng bộ trường này cho mọi Page/OA" },
      ...accounts.map(acc => ({
        value: `${acc.platform}:${acc.accountId}`,
        label: `${PLATFORM_LABELS[acc.platform]} · ${acc.displayName}`,
      })),
    ],
    [accounts],
  );

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(async () => {
      if (cancelled) return;
      setLoading(true);
      setLoadFailed(false);
      setError("");
      setNotice("");
      try {
        const { profiles, fallbackProfiles } = await crmService.getLeadIntakeProfilesForAccount(
          selectedAccount?.platform,
          selectedAccount?.accountId,
        );
        if (cancelled) return;
        const active = profiles.find(profile => profile.status === "active");
        const draft = profiles.find(profile => profile.status === "draft" && profile.version > (active?.version || 0));
        const fallback = selectedAccount ? fallbackProfiles.find(profile => profile.status === "active") : undefined;
        const inheritsShared = fallback?.applyToAllAccounts === true;
        const base = inheritsShared ? fallback : draft || active || fallback;

        const baseFields = normalizeEditableFields(base?.fields ?? starterFields);
        initialFields.current = [...baseFields];
        setContractLabel(null);
        if (initialAddColumn && !inheritsShared && baseFields.length < 30) {
          pendingFocusNewRowRef.current = true;
          baseFields.push(emptyField());
        } else if (focusFieldKey) {
          pendingFocusTargetRef.current = true;
        }
        setGoal(base?.goal || "");
        setAiPrompt("");
        setCompletionMessage(base?.completionMessage || "Cảm ơn anh/chị đã cung cấp thông tin, bên em sẽ tư vấn ngay ạ.");
        setSourceDocumentIds(base?.sourceDocumentIds || []);
        setFields(baseFields);
        setNeedGroups(base?.needGroups || []);
        setHasOwnProfile(Boolean(active || draft));
        setHasBaseProfile(Boolean(base));
        setTemplateId("");
        setApplyToAllAccounts(!selectedAccount && (pendingSharedScopeSelectionRef.current ?? (base?.applyToAllAccounts === true)));
        pendingSharedScopeSelectionRef.current = null;
        setInheritsSharedProfile(inheritsShared);
        setExpandedFieldId(baseFields.find(item => item._new)?._localId);
      } catch (cause) {
        if (!cancelled) {
          pendingSharedScopeSelectionRef.current = null;
          setLoadFailed(true);
          setError(cause instanceof Error ? cause.message : "Không thể tải cấu hình Lead.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    });

    return () => { cancelled = true; };
  }, [selectedAccount, initialAddColumn, focusFieldKey, loadAttempt]);

  useEffect(() => {
    if (!loading && pendingFocusNewRowRef.current) {
      pendingFocusNewRowRef.current = false;
      requestAnimationFrame(() => newLabelInputRef.current?.focus());
    } else if (!loading && pendingFocusTargetRef.current) {
      pendingFocusTargetRef.current = false;
      requestAnimationFrame(() => focusedLabelInputRef.current?.focus());
    }
  }, [loading, fields.length]);

  useEffect(() => {
    if (!expandedFieldId) return;
    const frame = requestAnimationFrame(() => expandedSettingsRef.current?.scrollIntoView?.({ block: "nearest" }));
    return () => cancelAnimationFrame(frame);
  }, [expandedFieldId]);

  function addField() {
    if (fields.length >= 30) return;
    const field = emptyField();
    pendingFocusNewRowRef.current = true;
    setFields(current => [...current, field]);
    setExpandedFieldId(field._localId);
  }

  function updateField(localId: string, patch: Partial<EditableField>) {
    setFields(current => {
      const usedKeys = new Set(current.filter(item => item._localId !== localId).map(item => item.key).filter(Boolean));
      return current.map(item => {
        if (item._localId !== localId) return item;
        const next = { ...item, ...patch };
        if ("label" in patch && !next._keyEdited) {
          next.key = next.label.trim() ? toIntakeFieldKey(next.label, usedKeys) : "";
          if (!next._typeEdited) next.type = inferFieldType(next.key);
        }
        return next;
      });
    });
  }

  function moveField(index: number, delta: -1 | 1) {
    const target = index + delta;
    if (target < 0 || target >= fields.length) return;
    setFields(current => {
      const next = [...current];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return next;
    });
  }

  async function handleSuggest() {
    const promptText = aiPrompt.trim() || goal.trim();
    if (!promptText) {
      setError("Nhập mục tiêu thu thập để AI gợi ý cột.");
      return;
    }
    setBusy("suggest");
    setError("");
    setNotice("");
    try {
      const suggested = await crmService.suggestLeadIntakeProfile({
        ...(selectedAccount ? { platform: selectedAccount.platform, accountId: selectedAccount.accountId } : {}),
        goal: promptText,
      });
      if (aiPrompt.trim()) setGoal(aiPrompt.trim());
      const existingFields = fields.filter(field => field.label.trim() || field.key.trim());
      const existingKeys = new Set(existingFields.map(field => field.key));
      const existingLabels = new Set(existingFields.map(field => field.label.trim().toLocaleLowerCase()));
      const additions = (suggested.fields || []).filter(field => {
        const label = field.label.trim().toLocaleLowerCase();
        if (existingKeys.has(field.key) || existingLabels.has(label)) return false;
        existingKeys.add(field.key);
        existingLabels.add(label);
        return true;
      }).slice(0, 30 - existingFields.length);
      if (!additions.length) {
        setNotice("Không có cột mới phù hợp.");
        return;
      }
      setFields([...existingFields, ...normalizeEditableFields(additions)]);
      setSourceDocumentIds(current => [...new Set([...current, ...(suggested.sourceDocumentIds || [])])].slice(0, 50));
      setAiPrompt("");
      setShowAiPanel(false);
      setNotice(`Đã thêm ${additions.length} cột gợi ý. Xem lại trước khi áp dụng.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Không thể đề xuất cột bằng AI.");
    } finally {
      setBusy("");
    }
  }

  const contractScope = selectedAccount ? `${selectedAccount.platform}:${selectedAccount.accountId}` : sheetScope;

  function applyContract() {
    if (contractLabel === null) return;
    const prefs = loadSheetLayout(contractScope);
    saveSheetLayout(contractScope, {
      ...prefs, contractLabel: contractLabel.trim() || "Hợp đồng",
      hiddenKeys: prefs.hiddenKeys.filter(key => key !== LEGAL_CONTRACT_COLUMN_KEY),
    });
    onContractApplied?.(contractScope);
  }

  async function handleSave(draftOnly = false) {
    if (cannotEdit) return;
    setError("");
    setNotice("");

    if (hasContract && (fields.length === 0 || (fields.length === initialFields.current.length &&
        fields.every((item, index) => item === initialFields.current[index])))) {
      applyContract();
      onSaved(selectedAccount);
      onClose();
      return;
    }
    if (fields.length === 0) {
      if (draftOnly || !hasOwnProfile || applyToAllAccounts) return;
      setBusy("save");
      try {
        await crmService.archiveLeadIntakeProfile(
          selectedAccount ? { platform: selectedAccount.platform, accountId: selectedAccount.accountId } : undefined,
        );
        onSaved(selectedAccount);
        onClose();
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Không thể gỡ bộ cột tùy chỉnh.");
      } finally {
        setBusy("");
      }
      return;
    }

    const usedKeys = new Set<string>();
    const prepared: LeadIntakeField[] = [];
    for (let i = 0; i < fields.length; i += 1) {
      const item = fields[i];
      const label = item.label.trim();
      if (!label && !item.key && !item.question.trim()) continue;
      if (!label) {
        setError(`Cột số ${i + 1} chưa có tên.`);
        return;
      }
      const key = (item.key.trim() || toIntakeFieldKey(label, usedKeys)).toLowerCase();
      if (!/^[a-z][a-z0-9_]{0,39}$/.test(key)) {
        setError(`Mã trường "${key}" của cột "${label}" không hợp lệ.`);
        return;
      }
      if (usedKeys.has(key)) {
        setError(`Cột "${label}" bị trùng mã trường.`);
        return;
      }
      usedKeys.add(key);

      const options = (item.type === "single_select" || item.type === "multi_select")
        ? item.options.map(opt => opt.trim()).filter(Boolean)
        : [];
      if ((item.type === "single_select" || item.type === "multi_select") && options.length < 2) {
        setError(`Cột "${label}" cần ít nhất 2 lựa chọn (ngăn cách bằng dấu phẩy).`);
        return;
      }
      if (new Set(options.map(opt => opt.toLocaleLowerCase())).size !== options.length) {
        setError(`Cột "${label}" có lựa chọn bị trùng lặp.`);
        return;
      }

      prepared.push({
        key,
        label: label.slice(0, 100),
        question: (item.question.trim() || label).slice(0, 300),
        type: item.type,
        required: item.required,
        options: options.slice(0, 30),
      });
    }
    if (!prepared.length) {
      setError("Thêm ít nhất một cột để áp dụng.");
      return;
    }

    if (needGroups.some(group => !group.label.trim())) {
      setError("Nhập tên cho từng nhóm nhu cầu.");
      return;
    }
    setBusy(draftOnly ? "draft" : "save");
    try {
      const target = applyToAllAccounts ? null : selectedAccount;
      const input = {
        ...(target ? { platform: target.platform, accountId: target.accountId } : {}),
        ...(applyToAllAccounts ? { applyToAllAccounts: true } : {}),
        goal: (goal.trim() || "Thu thập thông tin khách hàng tiềm năng").slice(0, 300),
        completionMessage: (completionMessage.trim() || "Cảm ơn anh/chị đã cung cấp thông tin, bên em sẽ tư vấn ngay ạ.").slice(0, 500),
        fields: prepared,
        needGroups: needGroups.map(group => ({ ...group, label: group.label.trim(), fieldKeys: group.fieldKeys.filter(key => usedKeys.has(key)) })),
        sourceDocumentIds,
      };
      if (draftOnly) {
        await crmService.saveLeadIntakeDraft(input);
        setNotice("Đã lưu bản nháp.");
        return;
      }
      await crmService.saveAndActivateLeadIntakeProfile(input);
      applyContract();
      if (applyToAllAccounts) onSaved(null, true);
      else onSaved(selectedAccount);
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Không thể lưu cấu hình cột Lead.");
    } finally {
      setBusy("");
    }
  }

  function applyTemplate(replace = false) {
    if (cannotEdit || !selectedTemplate) return;
    const replacing = replace || !hasBaseProfile;
    const additions = replacing ? selectedTemplate.fields : missingTemplateFields(fields, selectedTemplate);
    if (!replacing && fields.length + additions.length > 30) {
      setError("Bộ cột sẽ vượt quá 30 cột. Bỏ bớt cột trước khi thêm mẫu."); return;
    }
    setError("");
    if (!replacing && !additions.length) {
      setNotice("Bộ hiện tại đã có đủ các cột trong mẫu."); return;
    }
    setFields(current => replacing ? normalizeEditableFields(additions) : [...current, ...normalizeEditableFields(additions)]);
    if (replacing || !goal.trim()) setGoal(selectedTemplate.goal);
    if (replacing) { setNeedGroups([]); setSourceDocumentIds([]); }
    setExpandedFieldId(undefined);
    setNotice(`Đã đưa mẫu ${selectedTemplate.name} vào bản đang chỉnh. Xem lại rồi bấm Lưu & áp dụng.`);
  }

  const cannotEdit = Boolean(busy) || loading || loadFailed || inheritsSharedProfile;
  const columnLayout = "sm:grid-cols-[minmax(0,1fr)_5rem_4.5rem]";

  return (
    <ErpModal
      isOpen
      title="Thiết lập thu thập Lead"
      maxWidth="max-w-3xl"
      native
      closeDisabled={Boolean(busy)}
      onClose={onClose}
    >
      <form onSubmit={event => { event.preventDefault(); void handleSave(); }} className="space-y-3">
        <div className="space-y-2">
          <span className="block text-xs font-medium text-on-surface">Phạm vi áp dụng</span>
          <div className="max-w-sm">
            <StyledSelect
              ariaLabel="Phạm vi áp dụng"
              value={applyToAllAccounts ? "company_all" : selectedAccountKey}
              disabled={Boolean(busy) || loading}
              options={scopeOptions}
              onChange={next => {
                const nextAccountKey = next === "company_all" ? selectedAccountKey : next;
                const nextApplyToAllAccounts = next === "company_all";
                if (nextAccountKey === selectedAccountKey) {
                  setApplyToAllAccounts(nextApplyToAllAccounts);
                  return;
                }
                pendingSharedScopeSelectionRef.current = nextApplyToAllAccounts;
                setApplyToAllAccounts(nextApplyToAllAccounts);
                setLoading(true);
                setSelectedAccountKey(nextAccountKey);
              }}
              className="h-9 rounded-xl text-xs"
            />
          </div>
        </div>
        {!hideOcrSettings && !initialAddColumn && (selectedAccount?.platform === "zalo" || selectedAccount?.platform === "facebook") &&
          <TelecomInvoiceSettingsPanel key={`${selectedAccount.platform}:${selectedAccount.accountId}`} platform={selectedAccount.platform} accountId={selectedAccount.accountId} />}
        {!initialAddColumn && !focusFieldKey && <section aria-label="Mẫu Lead có sẵn" className="space-y-2 rounded-xl border border-outline-variant bg-surface-container-low p-3">
          <h4 className="text-balance text-sm font-medium text-on-surface">Mẫu Lead có sẵn</h4>
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-full min-w-0 sm:w-64">
              <StyledSelect ariaLabel="Chọn mẫu Lead" value={templateId} disabled={cannotEdit} placeholder="Tự tạo / chỉnh sửa"
                options={[{ value: "", label: "Tự tạo / chỉnh sửa" }, ...LEAD_INTAKE_TEMPLATES.map(template => ({ value: template.id, label: template.name }))]}
                onChange={setTemplateId} className="h-9 rounded-xl text-xs" />
            </div>
            {selectedTemplate && <button type="button" className={secondaryBtnClass} disabled={cannotEdit} onClick={() => {
              applyTemplate();
            }}>{hasBaseProfile ? "Thêm cột từ mẫu" : "Dùng mẫu"}</button>}
            {selectedTemplate && hasBaseProfile && <button type="button" className={secondaryBtnClass} disabled={cannotEdit} onClick={() => applyTemplate(true)}>Thay bộ cột bằng mẫu</button>}
          </div>
          {selectedTemplate && <div className="space-y-1 text-xs text-on-surface-variant">
            <p className="text-pretty">{selectedTemplate.description}</p>
            <p className="text-pretty">Các cột: {selectedTemplate.fields.map(field => field.label).join(", ")}.</p>
            <p className="text-pretty">{hasBaseProfile ? "Thêm cột từ mẫu giữ các cột đang có. Thay bộ cột bằng mẫu sẽ dùng đúng các cột của mẫu; dữ liệu Lead đã lưu vẫn được giữ." : "Dùng mẫu sẽ thay bộ cột đang chỉnh."} Chỉ áp dụng sau khi bấm Lưu & áp dụng.</p>
          </div>}
        </section>}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-sm font-medium text-on-surface">Thông tin cần thu thập</h4>
            <p className="text-xs text-on-surface-variant text-pretty">Cần đủ các cột bắt buộc để hoàn tất thu thập. Bot có thể hỏi cột tùy chọn khi phù hợp.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={cannotEdit}
              aria-expanded={showAiPanel}
              onClick={() => setShowAiPanel(current => !current)}
              className={secondaryBtnClass}
            >
              <Sparkles aria-hidden="true" className="size-3.5 text-primary" />
              AI gợi ý
            </button>
            <button
              type="button"
              disabled={cannotEdit || fields.length >= 30}
              onClick={addField}
              className={secondaryBtnClass}
            >
              <Plus aria-hidden="true" className="size-3.5" />
              Thêm cột
            </button>
          </div>
        </div>


        {showAiPanel && (
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <input
              aria-label="Mục tiêu thu thập của doanh nghiệp"
              value={aiPrompt}
              disabled={Boolean(busy)}
              onChange={(event) => setAiPrompt(event.target.value)}
              onKeyDown={event => {
                if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
                event.preventDefault();
                if (!cannotEdit && (aiPrompt.trim() || goal.trim())) void handleSuggest();
              }}
              placeholder="Ví dụ: Lấy nhu cầu và số liên hệ để tư vấn khóa học"
              className={fieldInputClass}
            />
            <button
              type="button"
              disabled={Boolean(busy) || !(aiPrompt.trim() || goal.trim())}
              onClick={() => void handleSuggest()}
              className="inline-flex h-9 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-primary px-3 text-xs font-medium text-on-primary hover:opacity-90 disabled:opacity-50"
            >
              {busy === "suggest" ? <Loader2 aria-hidden="true" className="size-3.5 animate-spin" /> : <Sparkles aria-hidden="true" className="size-3.5" />}
              {busy === "suggest" ? "Đang gợi ý…" : "Gợi ý cột"}
            </button>
          </div>
        )}

        {loading ? (
          <div role="status" className="flex items-center justify-center gap-2 py-8 text-sm text-on-surface-variant">
            <Loader2 aria-hidden="true" className="size-4 animate-spin text-primary" />
            Đang tải cấu hình…
          </div>
        ) : loadFailed ? (
          <button type="button" className={secondaryBtnClass} onClick={() => { setLoading(true); setLoadAttempt(count => count + 1); }}>Thử tải lại</button>
        ) : (
          <div className="overflow-hidden rounded-xl border border-outline-variant bg-surface-container-lowest">
            <div className={`hidden items-center gap-2 border-b border-outline-variant bg-surface-container-low px-3 py-2 text-xs font-medium text-on-surface-variant sm:grid ${columnLayout}`}>
              <span>Tên cột</span>
              <span className="text-center">Bắt buộc</span>
              <span className="text-right">Thao tác</span>
            </div>

            <div className="max-h-80 divide-y divide-outline-variant overflow-y-auto">
              {fields.length === 0 ? (
                <div className="p-4 text-center text-xs text-on-surface-variant text-pretty">
                  Chưa có cột tùy chỉnh.
                </div>
              ) : fields.map((field, index) => {
                const isLastRow = index === fields.length - 1;
                const isFocusedRow = Boolean(focusFieldKey && field.key === focusFieldKey);
                const needsOptions = field.type === "single_select" || field.type === "multi_select";
                return (
                  <div key={field._localId} className="space-y-2 px-3 py-2">
                    <div className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 ${columnLayout}`}>
                      <input
                        ref={isFocusedRow ? focusedLabelInputRef : isLastRow ? newLabelInputRef : undefined}
                        aria-label={`Tên cột ${index + 1}`}
                        value={field.label}
                        disabled={Boolean(busy)}
                        onChange={(event) => updateField(field._localId, { label: event.target.value })}
                        placeholder="Ví dụ: Nhu cầu"
                        className={`col-span-2 sm:col-span-1 ${fieldInputClass}`}
                      />
                      <label className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 text-xs text-on-surface sm:justify-center">
                        <input
                          type="checkbox"
                          aria-label={`Bắt buộc thu thập cột ${field.label || index + 1}`}
                          checked={field.required}
                          disabled={Boolean(busy)}
                          onChange={(event) => updateField(field._localId, { required: event.target.checked })}
                          className="size-4 accent-primary"
                        />
                        <span className="sm:sr-only">Bắt buộc</span>
                      </label>
                      <div className="flex items-center justify-end gap-1">
                        <button type="button" disabled={Boolean(busy)}
                          aria-label={`Tùy chỉnh cột ${field.label || index + 1}`}
                          title="Tùy chỉnh cột"
                          aria-expanded={expandedFieldId === field._localId}
                          onClick={() => setExpandedFieldId(current => current === field._localId ? undefined : field._localId)}
                          className="inline-flex size-8 items-center justify-center rounded-lg text-on-surface-variant hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-primary">
                          <Settings2 aria-hidden="true" className="size-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={Boolean(busy)}
                          aria-label={`Xóa cột ${field.label || index + 1}`}
                          title="Xóa cột"
                          onClick={() => setFields(current => current.filter(item => item._localId !== field._localId))}
                          className="inline-flex size-8 items-center justify-center rounded-lg text-on-surface-variant hover:bg-error-container hover:text-error focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-40"
                        >
                          <Trash2 aria-hidden="true" className="size-3.5" />
                        </button>
                      </div>
                    </div>

                    {needsOptions && (
                      <div>
                        <input
                          aria-label={`Lựa chọn cho cột ${field.label || index + 1}`}
                          value={field.options.join(",")}
                          disabled={Boolean(busy)}
                          onChange={(event) => updateField(field._localId, {
                            options: event.target.value.split(",").slice(0, 30),
                          })}
                          placeholder="Ví dụ: Gói cơ bản, Gói nâng cao"
                          className={fieldInputClass}
                        />
                      </div>
                    )}

                    {expandedFieldId === field._localId && (
                      <div ref={expandedSettingsRef} className="grid gap-2 rounded-lg bg-surface-container-low p-2 sm:grid-cols-[minmax(0,1fr)_10rem]">
                        <div className="space-y-1 text-xs text-on-surface-variant">
                          <span>Kiểu dữ liệu</span>
                          <StyledSelect
                            ariaLabel={`Kiểu dữ liệu cột ${index + 1}`}
                            value={field.type}
                            disabled={Boolean(busy)}
                            options={field._new && !hasContract ? newColumnOptions : fieldTypeSelectOptions}
                            onChange={next => {
                              if (next === LEGAL_CONTRACT_COLUMN_KEY) {
                                setContractLabel(field.label.trim().slice(0, 100) || loadSheetLayout(contractScope).contractLabel || "Hợp đồng");
                                setFields(current => current.filter(item => item !== field));
                                setExpandedFieldId(undefined);
                                return;
                              }
                              const type = next as LeadIntakeFieldType;
                              updateField(field._localId, { type, _typeEdited: true,
                                options: type === "single_select" || type === "multi_select" ? field.options : [] });
                            }}
                            className="h-9 rounded-xl text-xs"
                          />
                        </div>
                        <div className="flex items-end gap-2">
                          <button type="button" className={secondaryBtnClass} disabled={Boolean(busy) || index === 0}
                            aria-label={`Di chuyển cột ${index + 1} lên`} onClick={() => moveField(index, -1)}>
                            <ArrowUp aria-hidden="true" className="size-3.5" />
                          </button>
                          <button type="button" className={secondaryBtnClass} disabled={Boolean(busy) || index === fields.length - 1}
                            aria-label={`Di chuyển cột ${index + 1} xuống`} onClick={() => moveField(index, 1)}>
                            <ArrowDown aria-hidden="true" className="size-3.5" />
                          </button>
                        </div>
                        <label className="block space-y-1 text-xs text-on-surface-variant">
                          <span>Gợi ý nhận diện dữ liệu</span>
                          <input
                            aria-label={`Gợi ý nhận diện dữ liệu cho cột ${field.label || index + 1}`}
                            value={field.question}
                            disabled={Boolean(busy)}
                            onChange={(event) => updateField(field._localId, { question: event.target.value })}
                            placeholder="Ví dụ: Số điện thoại để tư vấn khóa học"
                            className={fieldInputClass}
                          />
                        </label>
                        <label className="block space-y-1 text-xs text-on-surface-variant">
                          <span>Mã cột</span>
                          <input value={field.key} disabled={Boolean(busy)}
                            onChange={event => updateField(field._localId, {
                              key: event.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "_").slice(0, 40),
                              _keyEdited: Boolean(event.target.value),
                            })}
                            className={fieldInputClass} placeholder="Tự tạo theo tên" />
                        </label>
                      </div>
                    )}
                  </div>
                );
              })}
              {hasContract && <div className="space-y-2 px-3 py-2">
                <div className="flex items-center gap-2">
                  <label className="flex-1 space-y-1 text-xs text-on-surface-variant">
                    Tên cột hợp đồng
                    <input ref={contractInput} value={contractLabel} disabled={Boolean(busy)} maxLength={100}
                      onChange={event => setContractLabel(event.target.value)} className={fieldInputClass} />
                  </label>
                  <button type="button" className={secondaryBtnClass} disabled={Boolean(busy)}
                    onClick={() => setContractLabel(null)}>Bỏ chọn</button>
                </div>
                <p className="text-pretty text-xs text-on-surface-variant">Khi lưu, bảng Lead trên trình duyệt này sẽ hiển thị cột Hợp đồng. Chatbot sẽ không hỏi khách về cột này.</p>
              </div>}
            </div>
          </div>
        )}

        {SHOW_NEED_GROUPS_IN_CRM && !loading && !loadFailed && <section aria-label="Nhóm nhu cầu" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-medium">Nhóm nhu cầu</h4>
            <button type="button" className={secondaryBtnClass} disabled={cannotEdit || needGroups.length >= 20}
              onClick={() => setNeedGroups(current => [...current, { key: `nhom_${crypto.randomUUID().replace(/-/g, "").slice(0, 24)}`, label: "", fieldKeys: [] }])}>Thêm nhóm</button>
          </div>
          {needGroups.map(group => <fieldset key={group.key} disabled={cannotEdit} className="space-y-2 rounded-md border border-outline-variant p-3">
            <legend className="px-1 text-xs">{group.label || "Nhóm mới"}</legend>
            <div className="flex flex-wrap items-end gap-2">
              <label className="min-w-0 grow text-xs">Tên nhóm
                <input className={fieldInputClass} value={group.label} maxLength={100} onChange={event => setNeedGroups(current => current.map(item => item.key === group.key ? { ...item, label: event.target.value } : item))} />
              </label>
              <button type="button" className={secondaryBtnClass} onClick={() => setNeedGroups(current => current.filter(item => item.key !== group.key))}>Xóa nhóm</button>
            </div>
            <div className="flex flex-wrap gap-2">
              {fields.filter(field => field.key && field.label.trim()).map(field => <label key={field._localId} className="inline-flex items-center gap-2 text-sm">
                <input type="checkbox" checked={group.fieldKeys.includes(field.key)} onChange={event => {
                  const checked = event.target.checked;
                  setNeedGroups(current => current.map(item => item.key !== group.key ? item : {
                    ...item, fieldKeys: checked ? [...item.fieldKeys, field.key] : item.fieldKeys.filter(key => key !== field.key),
                  }));
                }} />
                {field.label}
              </label>)}
            </div>
          </fieldset>)}
        </section>}

        {error && <p role="alert" className="rounded-xl border border-error/30 bg-error-container px-3 py-2 text-xs text-on-error-container">{error}</p>}
        {notice && <p role="status" className="rounded-xl border border-primary/20 bg-primary-fixed px-3 py-2 text-xs text-on-primary-fixed">{notice}</p>}

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-outline-variant pt-3">
          <button type="button" disabled={Boolean(busy)} onClick={onClose} className={secondaryBtnClass}>Hủy</button>
          {fields.length > 0 && !hasContract && <button type="button" disabled={cannotEdit} onClick={() => void handleSave(true)} className={secondaryBtnClass}>
            {busy === "draft" ? "Đang lưu…" : "Lưu nháp"}
          </button>}
          <button type="submit" disabled={cannotEdit || (!fields.length && !hasOwnProfile && !hasContract)} className={primaryCreateButtonClass}>
            {busy === "save" && <Loader2 aria-hidden="true" className="size-3.5 animate-spin" />}
            {busy === "save" ? "Đang lưu…" : !fields.length && hasOwnProfile && !hasContract ? "Gỡ bộ cột" : "Lưu & áp dụng"}
          </button>
        </div>
      </form>
    </ErpModal>
  );
};
