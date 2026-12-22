import { useMemo, useState } from "react";
import { Pencil, Plus, RotateCcw, X } from "lucide-react";
import { useAuth } from "../../../context/AuthContext";
import { ConfirmDialog } from "../../../components/common/ConfirmDialog";
import { canManageCustomFields } from "./permissions";
import { CustomFieldEditorModal } from "./CustomFieldEditorModal";
import { CustomFieldRenderer } from "./CustomFieldRenderer";
import { FieldActionButtons } from "./FieldActionButtons";
import type { CreateFieldInput, CustomFieldValues, FieldDefinition, ModuleKey } from "./types";
import { useCustomFieldAccess } from "./plan";
import { useCustomFields } from "./useCustomFields";

export type CustomFieldsSectionProps = {
  moduleKey: ModuleKey;
  values: CustomFieldValues;
  onChange(values: CustomFieldValues): void;
  errors?: Record<string, string | undefined>;
  mode: "create" | "edit";
  disabled?: boolean;
  tenantId?: string;
  isEditingFields?: boolean;
  onToggleEditingFields?(val: boolean): void;
  compact?: boolean;
  iconActions?: boolean;
  className?: string;
};

export function CustomFieldsSection({
  moduleKey,
  values,
  onChange,
  errors = {},
  mode,
  disabled = false,
  tenantId,
  isEditingFields,
  onToggleEditingFields,
  compact = false,
  iconActions = false,
  className = "",
}: CustomFieldsSectionProps) {
  const { userProfile } = useAuth();
  // Với tài khoản doanh nghiệp, tenant luôn phải lấy từ access token. Chỉ
  // superadmin mới được gửi tenantId để cấu hình cho doanh nghiệp đã chọn.
  // Điều này tránh việc một mã trung tâm cũ/khác định dạng bị hiểu nhầm là
  // truy cập sang doanh nghiệp khác.
  const requestedTenantId = userProfile?.role === "superadmin" ? tenantId : undefined;
  const { fields, archivedFields, loading, error, refresh, createField, updateField, archiveField, restoreField, deleteField } = useCustomFields(moduleKey, requestedTenantId);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<FieldDefinition | null>(null);
  const [pendingAction, setPendingAction] = useState<{ action: "archive" | "delete"; field: FieldDefinition } | null>(null);
  const [confirming, setConfirming] = useState(false);
  const manageable = canManageCustomFields(userProfile?.permissions);
  const activeFields = useMemo(() => [...fields].filter((field) => !field.isArchived && field.isVisible).sort((left, right) => left.order - right.order), [fields]);

  const [localIsEditingFields, setLocalIsEditingFields] = useState(false);
  const isEditing = isEditingFields !== undefined ? isEditingFields : localIsEditingFields;

  const toggleEditing = () => {
    if (onToggleEditingFields) {
      onToggleEditingFields(!isEditing);
    } else {
      setLocalIsEditingFields(!isEditing);
    }
  };

  const openCreate = () => { setEditing(null); setEditorOpen(true); };
  const openEdit = (field: FieldDefinition) => { setEditing(field); setEditorOpen(true); };
  const submit = async (input: CreateFieldInput) => {
    if (editing) await updateField(editing.id, input);
    else await createField(input);
  };
  const confirmFieldAction = async () => {
    if (!pendingAction) return;
    setConfirming(true);
    try {
      if (pendingAction.action === "archive") await archiveField(pendingAction.field.id);
      else await deleteField(pendingAction.field.id);
      setPendingAction(null);
    } catch {
      // The hook displays the mutation error in this section.
      setPendingAction(null);
    } finally {
      setConfirming(false);
    }
  };

  const enabled = useCustomFieldAccess();
  if (!enabled) return null;
  return (
    <section className={compact ? `pt-2.5 border-t border-slate-100 space-y-2.5 ${className}` : `pt-4 border-t border-slate-100 space-y-4 ${className}`} aria-label="Trường tùy chỉnh" data-mode={mode}>
      <div className="flex items-center justify-between gap-3">
        <h3 className={iconActions ? "text-sm font-normal text-slate-700 normal-case" : "text-xs font-bold text-slate-900 normal-case"}>Thông tin bổ sung</h3>
        {manageable ? (
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={disabled}
              onClick={toggleEditing}
              aria-label={iconActions ? (isEditing ? "Ẩn công cụ chỉnh sửa trường" : "Chỉnh sửa trường") : undefined}
              title={iconActions ? (isEditing ? "Ẩn công cụ chỉnh sửa trường" : "Chỉnh sửa trường") : undefined}
              className={`rounded-xl border font-medium transition-all disabled:opacity-50 normal-case ${
                iconActions ? "inline-flex h-8 w-8 items-center justify-center" : compact ? "px-2.5 py-1 text-[11px]" : "px-3 py-1.5 text-xs"
              } ${
                isEditing
                  ? "border-[#00ADFC] bg-sky-50 text-[#007EB8]"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              {iconActions ? isEditing ? <X className="h-4 w-4" aria-hidden="true" /> : <Pencil className="h-4 w-4" aria-hidden="true" /> : isEditing ? "Ẩn công cụ" : "Chỉnh sửa trường"}
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={openCreate}
              aria-label={iconActions ? "Thêm trường" : undefined}
              title={iconActions ? "Thêm trường" : undefined}
              className={`rounded-xl border border-slate-200 bg-white font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-[#00ADFC]/20 transition-all disabled:opacity-50 normal-case ${
                iconActions ? "inline-flex h-8 w-8 items-center justify-center" : compact ? "px-2.5 py-1 text-[11px]" : "px-3 py-1.5 text-xs"
              }`}
            >
              {iconActions ? <Plus className="h-4 w-4" aria-hidden="true" /> : "+ Thêm trường"}
            </button>
          </div>
        ) : null}
      </div>
      {error ? <div role="alert" className="flex items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"><span>{error}</span><button type="button" className="font-semibold underline" onClick={() => void refresh()}>Thử lại</button></div> : null}
      {loading && !fields.length ? <p aria-live="polite" className="text-sm text-slate-500">Đang tải trường tùy chỉnh…</p> : null}
      <div className={compact ? "grid grid-cols-1 sm:grid-cols-2 gap-2.5" : "space-y-4"}>
        {activeFields.map((field) => (
          <div key={field.id} className="relative space-y-1">
            <CustomFieldRenderer field={field} value={values[field.key] ?? (mode === "create" ? field.defaultValue : undefined)} onChange={(value) => onChange({ ...values, [field.key]: value })} error={errors[field.key]} disabled={disabled} actions={manageable && isEditing ? <FieldActionButtons label={field.label} disabled={disabled} onEdit={() => openEdit(field)} onArchive={() => setPendingAction({ action: "archive", field })} onDelete={() => setPendingAction({ action: "delete", field })} /> : undefined} />
          </div>
        ))}
      </div>
      {manageable && archivedFields.length ? (
        <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/50 p-3">
          <h4 className="text-xs font-semibold text-slate-900 normal-case">Trường đã lưu trữ</h4>
          <ul className="mt-2 divide-y divide-slate-100">
            {archivedFields.map((field) => (
              <li key={field.id} className="flex items-center justify-between py-2 text-xs text-slate-600">
                <span>{field.label}</span>
                <button
                  type="button"
                  disabled={disabled}
                  className={iconActions ? "inline-flex h-8 w-8 items-center justify-center rounded-lg border border-sky-100 bg-sky-50 text-brand-primary transition-colors hover:bg-sky-100 disabled:opacity-50" : "font-bold text-cyan-600 hover:text-cyan-700 disabled:opacity-50 transition-colors"}
                  aria-label={`Khôi phục ${field.label}`}
                  title={iconActions ? `Khôi phục ${field.label}` : undefined}
                  onClick={() => void restoreField(field.id)}
                >
                  {iconActions ? <RotateCcw className="h-4 w-4" aria-hidden="true" /> : "Khôi phục"}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <CustomFieldEditorModal open={editorOpen} moduleKey={moduleKey} initialField={editing} onClose={() => setEditorOpen(false)} onSubmit={submit} />
      <ConfirmDialog
        isOpen={pendingAction !== null}
        title={pendingAction?.action === "archive" ? "Lưu trữ trường?" : "Xóa trường vĩnh viễn?"}
        description={pendingAction?.action === "archive"
          ? `Lưu trữ trường “${pendingAction.field.label}”? Dữ liệu hiện có sẽ được giữ lại.`
          : `Xóa vĩnh viễn trường “${pendingAction?.field.label ?? ""}”? Dữ liệu liên quan đến trường này trên tất cả hồ sơ cũng sẽ bị mất.`}
        tone={pendingAction?.action === "archive" ? "warning" : "danger"}
        confirmLabel={pendingAction?.action === "archive" ? "Lưu trữ" : "Xóa trường"}
        cancelLabel="Hủy"
        isSubmitting={confirming}
        onClose={() => setPendingAction(null)}
        onConfirm={confirmFieldAction}
      />
    </section>
  );
}
