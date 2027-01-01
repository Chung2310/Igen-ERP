import { useCustomFieldAccess } from "../../../../shared/custom-fields/plan";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertCircle,
  AlignLeft,
  ArrowDown,
  ArrowRightLeft,
  ArrowUp,
  ArrowUpDown,
  Calendar,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Columns3,
  DollarSign,
  Download,
  Hash,
  List,
  Loader2,
  Mail,
  MessageCircle,
  PanelRightOpen,
  Pencil,
  Phone,
  Plus,
  Settings2,
  SlidersHorizontal,
  Table2,
  Trash2,
  Type,
  Upload,
  X,
} from "lucide-react";
import { toast } from "../../../../../pages/Toast";
import { useDebouncedValue } from "../../../../../hooks/useDebouncedValue";
import {
  LEAD_INTAKE_FIELD_TYPES,
  type LeadCollectionStatus,
  type LeadIntakeField,
  type LeadIntakeFieldType,
} from "../../../../../../shared/marketing-suite/lead-intake";
import { getCompletedLeadModule } from "../../../../../../shared/marketing-suite/lead-customer-transfer";
import { ConfirmDialog } from "../../../../../components/common/ConfirmDialog";
import { ErpModal } from "../../../../../components/common/ErpModal";
import { ErpRefreshButton } from "../../../../../components/common/ErpRefreshButton";
import { StyledSelect } from "../../../../../components/common/StyledSelect";
import { TableFilterToolbar } from "../../../../../components/common/TableFilterToolbar";
import { TablePagination } from "../../../../../components/common/TablePagination";
import { DateInput24 } from "../../../../../components/common/TimeInput24";
import { primaryCreateButtonClass } from "../../../../../components/common/primaryCreateButton";
import { HrEmptyIllustration } from "../../../../../components/hr/HrEmptyIllustration";
import { cn } from "../../../../student-management/lib/utils";
import {
  crmService,
  type ActiveLeadIntakeProfile,
  type ExtendedLeadCard,
  type LeadBulkAction,
  type LeadFieldFilter,
} from "../../services/crmService";
import { LeadActionMenu, leadActionItemClass, leadDangerActionClass } from "./LeadActionMenu";
import { LeadDetailDrawer } from "./LeadDetailDrawer";
import { LeadLegalContract } from "./LeadLegalContract";
import { LeadExcelImportModal } from "./LeadExcelImportModal";
import { fieldInputClass, secondaryBtnClass } from "./crmFormStyles";
import { LeadIntakeBuilderModal } from "./LeadIntakeBuilderModal";
import { LeadBulkModuleSyncModal } from "./LeadBulkModuleSyncModal";
import { LeadModuleSyncModal } from "./LeadModuleSyncModal";
import { LeadSheetCell, type CellDirection } from "./LeadSheetCell";
import { SocialPlatformIcon } from "./SocialPlatformIcon";
import {
  buildLeadFieldFilter,
  buildVisibleFilterColumns,
  buildVisibleSortOptions,
  COLLECTION_STATUS_META,
  DEFAULT_HIDDEN_SYSTEM_COLUMNS,
  defaultBotQuestion,
  downloadLeadsExcel,
  FIELD_TYPE_META,
  formatLeadCreatedAt,
  getSystemSortKey,
  isNameField,
  LEAD_STATUS_META,
  leadHasIntakeField,
  loadSheetLayout,
  PLATFORM_LABELS,
  resolveFilterValueLabel,
  saveSheetLayout,
  toIntakeFieldKey,
  ZALO_UID_COLUMN_KEY,
  LEGAL_CONTRACT_COLUMN_KEY,
  contractCellLabel,
  type LeadAccountOption,
  type LeadSheetColumn,
  type LeadSocialPlatform,
} from "./leadSheetUtils";

interface LeadTableProps {
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  onCreateLead: (columns: LeadSheetColumn[]) => void;
  deleteLead: (id: string) => Promise<void> | void;
  handleGoToChat: (customerName: string, conversationId?: string, channel?: string, accountId?: string) => void;
  activeChannel: "all" | LeadSocialPlatform;
  accountId?: string;
  companyCode: string;
  branchId: string;
  enabledModules?: string[];
  accounts?: LeadAccountOption[];
  onSelectAccountScope?: (channel: "all" | LeadSocialPlatform, accountId?: string) => void;
  refreshToken?: number;
  canManageLeads?: boolean;
  onSendZalo?: (leadIds: string[], history?: boolean, oaId?: string, leads?: ExtendedLeadCard[]) => void;
}

const DEFAULT_PAGE_SIZE = 25;
const MIN_COL_WIDTH = 128;
const MAX_COL_WIDTH = 440;


const fieldTypeSelectOptions = [{ value: LEGAL_CONTRACT_COLUMN_KEY, label: "Hợp đồng" }, ...LEAD_INTAKE_FIELD_TYPES.map(type => ({
  value: type,
  label: FIELD_TYPE_META[type].label,
}))];
const collectionRowOptions = [
  { value: "", label: "Chưa cấu hình" },
  ...Object.entries(COLLECTION_STATUS_META).map(([key, meta]) => ({ value: key, label: meta.label })),
];
const statusRowOptions = Object.entries(LEAD_STATUS_META).map(([key, meta]) => ({ value: key, label: meta.label }));
const unchangedBulkOption = { value: "", label: "Giữ nguyên" };
const bulkStatusOptions = [unchangedBulkOption, ...statusRowOptions];
const bulkCollectionOptions = [unchangedBulkOption, ...collectionRowOptions.filter(option => option.value)];
const checkboxLabelClass = "inline-flex size-9 cursor-pointer items-center justify-center align-middle";
const selectionCheckboxClass = "size-4 shrink-0 cursor-pointer accent-primary focus-visible:outline-1 focus-visible:outline-primary disabled:cursor-not-allowed";

interface FilterConditionRow {
  id: string;
  colKey: string;
  value: string;
}

const FILTER_POPOVER_ID = "lead-filter-popover";

const FieldTypeIcon: React.FC<{ type: LeadIntakeFieldType }> = ({ type }) => {
  const className = "size-3.5 shrink-0 text-on-surface-variant";
  switch (type) {
    case "phone":
      return <Phone aria-hidden="true" className={className} />;
    case "email":
      return <Mail aria-hidden="true" className={className} />;
    case "currency":
      return <DollarSign aria-hidden="true" className={className} />;
    case "number":
      return <Hash aria-hidden="true" className={className} />;
    case "date":
      return <Calendar aria-hidden="true" className={className} />;
    case "single_select":
    case "multi_select":
      return <List aria-hidden="true" className={className} />;
    case "checkbox":
      return <CheckSquare aria-hidden="true" className={className} />;
    case "long_text":
      return <AlignLeft aria-hidden="true" className={className} />;
    default:
      return <Type aria-hidden="true" className={className} />;
  }
};

function defaultWidthForType(type: LeadIntakeFieldType): number {
  if (type === "checkbox") return 136;
  if (type === "number" || type === "date" || type === "phone") return 152;
  if (type === "currency") return 160;
  if (type === "single_select") return 172;
  if (type === "long_text" || type === "multi_select") return 208;
  return 164;
}

function normalizeColumnLabel(value: string): string {
  return value.trim().toLocaleLowerCase("vi").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d");
}

function readCellValue(lead: ExtendedLeadCard, col: LeadSheetColumn, useSharedFields: boolean): string {
  if (col.kind === "intake") {
    const isCompanyOrShared = useSharedFields || !col.accountId;
    if (!isCompanyOrShared && !leadHasIntakeField(lead, col)) return "";
    const key = col.answerKey || col.key;
    const directAnswer = lead.answers?.[key];
    if (directAnswer) return directAnswer;

    if (isCompanyOrShared) {
      if (isNameField({ key, label: col.label }) && lead.customerName) return lead.customerName;
      if ((col.type === "phone" || key === "phone" || key === "so_dien_thoai") && lead.phone) return lead.phone;
      if ((col.type === "email" || key === "email") && lead.email) return lead.email;
      if ((key === "company" || key === "doanh_nghiep" || key === "cong_ty") && lead.company) return lead.company;
      if ((key === "nhu_cau" || key === "need" || key === "productOfChoice") && lead.productOfChoice) return lead.productOfChoice;

      const targetLabel = normalizeColumnLabel(col.label);
      if (targetLabel && lead.intakeFields?.length && lead.answers) {
        const matchedSnapshot = lead.intakeFields.find((snapshot) => normalizeColumnLabel(snapshot.label) === targetLabel);
        if (matchedSnapshot && lead.answers[matchedSnapshot.key]) {
          return lead.answers[matchedSnapshot.key];
        }
      }
    }
    return "";
  }
  switch (col.key) {
    case "customerName":
      return lead.customerName || "";
    case "phone":
      return lead.phone || "";
    case "email":
      return lead.email || "";
    case "company":
      return lead.company || "";
    case "productOfChoice":
      return lead.productOfChoice || "";
    case "value":
      return Number(lead.value) ? String(lead.value) : "";
    default:
      return "";
  }
}

export const LeadTable: React.FC<LeadTableProps> = ({
  searchQuery,
  setSearchQuery,
  onCreateLead,
  deleteLead,
  handleGoToChat,
  activeChannel,
  accountId,
  companyCode,
  branchId,
  enabledModules,
  accounts = [],
  onSelectAccountScope,
  refreshToken = 0,
  canManageLeads = false,
  onSendZalo,
}) => {
  const customFieldsEnabled = useCustomFieldAccess();
  const [leads, setLeads] = useState<ExtendedLeadCard[]>([]);
  const [totalItems, setTotalItems] = useState(0);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const showAll = pageSize === 0;
  const selectAllQuery = useRef("");
  const [renderLimit, setRenderLimit] = useState(100);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [sortField, setSortField] = useState<string>("updatedAt");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [profiles, setProfiles] = useState<ActiveLeadIntakeProfile[]>([]);
  const [pendingAppliedFieldKeys, setPendingAppliedFieldKeys] = useState<string[] | null>(null);
  const [columnMenuOpen, setColumnMenuOpen] = useState(false);

  const [builderState, setBuilderState] = useState<{
    open: boolean;
    addColumn: boolean;
    accountKey?: string;
    focusFieldKey?: string;
  }>({ open: false, addColumn: false });

  // Clean ErpModal for adding 1 column straight from the table header
  const [quickColModalOpen, setQuickColModalOpen] = useState(false);
  const [editingQuickCol, setEditingQuickCol] = useState<LeadSheetColumn | null>(null);
  const [quickColLabel, setQuickColLabel] = useState("");
  const [quickColType, setQuickColType] = useState<LeadIntakeFieldType | typeof LEGAL_CONTRACT_COLUMN_KEY>("text");
  const [contractLead, setContractLead] = useState<ExtendedLeadCard | null>(null);
  const [quickColOptions, setQuickColOptions] = useState("Lựa chọn 1, Lựa chọn 2");
  const [quickColRequired, setQuickColRequired] = useState(true);
  const [quickColBusy, setQuickColBusy] = useState(false);
  const [quickColError, setQuickColError] = useState("");

  const [deleteColumnTarget, setDeleteColumnTarget] = useState<LeadSheetColumn | null>(null);
  const [deletingColumn, setDeletingColumn] = useState(false);
  const [detailLead, setDetailLead] = useState<ExtendedLeadCard | null>(null);
  const closeDetailLead = useCallback(() => setDetailLead(null), []);
  const openLeadConversation = (lead: ExtendedLeadCard) => {
    if (!lead.sourceConversationId && lead.telecomConversationId) {
      handleGoToChat(lead.customerName, lead.telecomConversationId, lead.telecomPlatform ?? "facebook", lead.telecomPageId);
      return;
    }
    handleGoToChat(lead.customerName, lead.sourceConversationId, lead.sourcePlatform, lead.sourceAccountId);
  };
  const [bulkSyncLeads, setBulkSyncLeads] = useState<ExtendedLeadCard[] | null>(null);
  const [syncLead, setSyncLead] = useState<ExtendedLeadCard | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ExtendedLeadCard | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const importReturnFocus = useRef<HTMLButtonElement | null>(null);
  const [selection, setSelection] = useState<{ query: string; ids: Set<string> } | null>(null);
  const [loadedQuery, setLoadedQuery] = useState("");
  const [bulkStatus, setBulkStatus] = useState("");
  const [bulkCollectionStatus, setBulkCollectionStatus] = useState("");
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkError, setBulkError] = useState("");
  const [bulkDelete, setBulkDelete] = useState<{ query: string; ids: string[] } | null>(null);

  const columnMenuRef = useRef<HTMLDivElement>(null);
  const filterTriggerRef = useRef<HTMLButtonElement>(null);
  const filterPopoverRef = useRef<HTMLDivElement>(null);
  const filterRowSeqRef = useRef(0);
  const gridContainerRef = useRef<HTMLDivElement>(null);
  const requestSeqRef = useRef(0);
  const [scrollState, setScrollState] = useState({ canLeft: false, canRight: false });

  const [filterPopoverOpen, setFilterPopoverOpen] = useState(false);
  const [filterPopoverCoords, setFilterPopoverCoords] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight: number;
  } | null>(null);

  const [multiAccountKeys, setMultiAccountKeys] = useState<string[]>([]);
  const [pageFilterOpen, setPageFilterOpen] = useState(false);
  const pageFilterRef = useRef<HTMLDivElement>(null);

  const selectedAccountKeys = useMemo(() => {
    if (multiAccountKeys.length > 1) return multiAccountKeys;
    if (activeChannel !== "all" && accountId) return [`${activeChannel}:${accountId}`];
    return [];
  }, [multiAccountKeys, activeChannel, accountId]);

  const selectedAccountScopesJson = useMemo(() => {
    if (selectedAccountKeys.length === 0) return "";
    const resolved = selectedAccountKeys
      .map(key => accounts.find(acc => `${acc.platform}:${acc.accountId}` === key))
      .filter((acc): acc is NonNullable<typeof acc> => Boolean(acc))
      .map(acc => ({ platform: acc.platform, accountId: acc.accountId }));
    return resolved.length > 0 ? JSON.stringify(resolved) : "";
  }, [selectedAccountKeys, accounts]);

  const selectedAccountScopes = useMemo<Array<{ platform: "facebook" | "zalo" | "tiktok"; accountId: string }>>(
    () => (selectedAccountScopesJson ? JSON.parse(selectedAccountScopesJson) : []),
    [selectedAccountScopesJson],
  );

  useEffect(() => {
    if (!pageFilterOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (pageFilterRef.current && !pageFilterRef.current.contains(event.target as Node)) {
        setPageFilterOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPageFilterOpen(false);
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [pageFilterOpen]);

  const toggleAccountFilterKey = useCallback(
    (key: string) => {
      const current = selectedAccountKeys;
      const next = current.includes(key)
        ? current.filter(item => item !== key)
        : [...current, key];
      if (next.length === 0) {
        setMultiAccountKeys([]);
        onSelectAccountScope?.("all");
        return;
      }
      if (next.length === 1) {
        const onlyAcc = accounts.find(acc => `${acc.platform}:${acc.accountId}` === next[0]);
        setMultiAccountKeys([]);
        onSelectAccountScope?.(onlyAcc?.platform ?? "all", onlyAcc?.accountId);
        return;
      }
      setMultiAccountKeys(next);
      if (activeChannel !== "all" || accountId) {
        onSelectAccountScope?.("all");
      }
    },
    [selectedAccountKeys, accounts, onSelectAccountScope, activeChannel, accountId],
  );

  const effectiveScopeKey = useMemo(() => {
    if (multiAccountKeys.length > 1) return `multi:${[...multiAccountKeys].sort().join(",")}`;
    if (activeChannel !== "all" && accountId) return `${activeChannel}:${accountId}`;
    return activeChannel;
  }, [multiAccountKeys, activeChannel, accountId]);

  const [layoutPrefsByScope, setLayoutPrefsByScope] = useState<Record<string, ReturnType<typeof loadSheetLayout>>>({});
  const layoutPrefs = useMemo(
    () => layoutPrefsByScope[effectiveScopeKey] ?? loadSheetLayout(effectiveScopeKey),
    [layoutPrefsByScope, effectiveScopeKey],
  );
  const setLayoutPrefs = useCallback(
    (updater: React.SetStateAction<ReturnType<typeof loadSheetLayout>>) => {
      setLayoutPrefsByScope(current => {
        const base = current[effectiveScopeKey] ?? loadSheetLayout(effectiveScopeKey);
        const next = typeof updater === "function" ? updater(base) : updater;
        saveSheetLayout(effectiveScopeKey, next);
        return { ...current, [effectiveScopeKey]: next };
      });
    },
    [effectiveScopeKey],
  );

  const [filterState, setFilterState] = useState<{
    scopeKey: string;
    rows: FilterConditionRow[];
  }>({ scopeKey: "", rows: [] });
  const filterRows = useMemo(
    () => (filterState.scopeKey === effectiveScopeKey ? filterState.rows : []),
    [filterState, effectiveScopeKey],
  );
  const updateFilterRows = useCallback(
    (updater: React.SetStateAction<FilterConditionRow[]>) => {
      setFilterState(current => {
        const base = current.scopeKey === effectiveScopeKey ? current.rows : [];
        return {
          scopeKey: effectiveScopeKey,
          rows: typeof updater === "function" ? updater(base) : updater,
        };
      });
    },
    [effectiveScopeKey],
  );

  const [activeCellState, setActiveCellState] = useState<{
    scopeKey: string;
    cell: { row: number; col: number } | null;
  }>({ scopeKey: "", cell: null });
  const activeCell = activeCellState.scopeKey === effectiveScopeKey ? activeCellState.cell : null;
  const setActiveCell = useCallback(
    (cell: { row: number; col: number } | null) => {
      setActiveCellState({ scopeKey: effectiveScopeKey, cell });
    },
    [effectiveScopeKey],
  );

  useEffect(() => {
    if (!columnMenuOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !columnMenuRef.current?.contains(event.target)) {
        setColumnMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setColumnMenuOpen(false);
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [columnMenuOpen]);

  const computeFilterPopoverPosition = useCallback(() => {
    const rect = filterTriggerRef.current?.getBoundingClientRect();
    if (!rect) return { top: 64, left: 16, width: 480, maxHeight: 420 };
    const width = Math.min(500, Math.max(280, window.innerWidth - 24));
    const estimatedHeight = 320;
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const placeAbove = spaceBelow < 220 && spaceAbove > spaceBelow;
    const maxHeight = Math.min(460, Math.max(180, placeAbove ? spaceAbove : spaceBelow));
    const top = placeAbove
      ? Math.max(12, rect.top - Math.min(estimatedHeight, maxHeight) - 8)
      : rect.bottom + 8;
    const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12));
    return { top, left, width, maxHeight };
  }, []);

  const closeFilterPopover = useCallback(
    (restoreFocus = false) => {
      setFilterPopoverOpen(false);
      updateFilterRows(current => current.filter(row => row.value.trim() !== ""));
      if (restoreFocus) {
        requestAnimationFrame(() => filterTriggerRef.current?.focus({ preventScroll: true }));
      }
    },
    [updateFilterRows],
  );

  useEffect(() => {
    if (!filterPopoverOpen) return;
    const handleReposition = () => setFilterPopoverCoords(computeFilterPopoverPosition());
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (filterTriggerRef.current?.contains(target) || filterPopoverRef.current?.contains(target)) return;
      if (target instanceof Element && (target.closest('[role="listbox"]') || target.closest('[role="dialog"][aria-label="Lịch chọn ngày"]'))) {
        return;
      }
      closeFilterPopover(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (document.querySelector('[role="listbox"], [role="dialog"][aria-label="Lịch chọn ngày"]')) return;
      event.preventDefault();
      closeFilterPopover(true);
    };
    window.addEventListener("resize", handleReposition);
    window.addEventListener("scroll", handleReposition, true);
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("resize", handleReposition);
      window.removeEventListener("scroll", handleReposition, true);
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [filterPopoverOpen, computeFilterPopoverPosition, closeFilterPopover]);

  const loadProfiles = useCallback(async () => {
    if (!customFieldsEnabled) return;
    try {
      const activeProfiles = await crmService.getActiveLeadIntakeProfiles();
      setProfiles(activeProfiles);
      return activeProfiles;
    } catch {
      // Do not fail sheet rendering if optional profiles fail to load.
      return null;
    }
  }, [customFieldsEnabled]);

  const activeAccount = useMemo(() => {
    if (activeChannel === "all" || !accountId) return null;
    return accounts.find(acc => acc.platform === activeChannel && acc.accountId === accountId) || null;
  }, [accounts, activeChannel, accountId]);

  const companyProfile = useMemo(
    () => profiles.find(profile => !profile.platform && !profile.accountId) || null,
    [profiles],
  );
  const companyWideApplied = companyProfile?.applyToAllAccounts === true;
  const configuredImportAccounts = accounts.filter(account => profiles.some(profile =>
    profile.platform === account.platform && (profile.accountId === account.accountId || profile.accountId === "default")));
  const importScope = activeChannel !== "all" && accountId ? { platform: activeChannel, accountId }
    : !companyProfile && configuredImportAccounts.length === 1 ? configuredImportAccounts[0] : undefined;

  const scopedProfile = useMemo(() => {
    if (companyWideApplied || activeChannel === "all") return companyProfile;
    if (accountId) {
      const exact = profiles.find(profile => profile.platform === activeChannel && profile.accountId === accountId);
      if (exact) return exact;
    }
    return profiles.find(profile => profile.platform === activeChannel && profile.accountId === "default") || companyProfile;
  }, [profiles, activeChannel, accountId, companyProfile, companyWideApplied]);

  const allColumns = useMemo<LeadSheetColumn[]>(() => {
    const isScopedAccount = activeChannel !== "all" && Boolean(accountId);
    const intakeColumns: LeadSheetColumn[] = [];

    if (isScopedAccount && !companyWideApplied) {
      const profileFields = scopedProfile?.fields || [];
      if (profileFields.length > 0) {
        for (const field of profileFields) {
          intakeColumns.push({
            key: `intake:${field.key}`,
            answerKey: field.key,
            label: field.label,
            type: field.type || "text",
            required: field.required,
            question: field.question,
            options: field.options,
            kind: "intake",
            platform: activeChannel,
            accountId,
            defaultWidth: defaultWidthForType(field.type || "text"),
            editable: true,
            sortable: true,
            sortKey: `answers.${field.key}`,
          });
        }
      } else {
        const seen = new Map<string, LeadIntakeField>();
        for (const lead of leads) {
          for (const field of lead.intakeFields || []) {
            if (!seen.has(field.key)) seen.set(field.key, field);
          }
        }
        for (const field of seen.values()) {
          intakeColumns.push({
            key: `intake:${field.key}`,
            answerKey: field.key,
            label: field.label,
            type: field.type || "text",
            required: field.required,
            question: field.question,
            options: field.options,
            kind: "intake",
            platform: activeChannel,
            accountId,
            defaultWidth: defaultWidthForType(field.type || "text"),
            editable: true,
            sortable: true,
            sortKey: `answers.${field.key}`,
          });
        }
      }
    } else {
      const seenKeys = new Set<string>();
      const sortedProfiles = companyWideApplied && companyProfile
        ? [companyProfile]
        : [...profiles].sort((a, b) => Number(Boolean(a.platform)) - Number(Boolean(b.platform)));
      for (const profile of sortedProfiles) {
        if (activeChannel !== "all" && profile.platform && profile.platform !== activeChannel) continue;
        for (const field of profile.fields || []) {
          const colKey = profile.platform && profile.accountId
            ? `intake:${profile.platform}:${profile.accountId}:${field.key}`
            : `intake:${field.key}`;
          if (seenKeys.has(colKey)) continue;
          seenKeys.add(colKey);
          intakeColumns.push({
            key: colKey,
            answerKey: field.key,
            label: field.label,
            type: field.type || "text",
            required: field.required,
            question: field.question,
            options: field.options,
            kind: "intake",
            platform: profile.platform,
            accountId: profile.accountId === "default" ? undefined : profile.accountId,
            defaultWidth: defaultWidthForType(field.type || "text"),
            editable: true,
            sortable: true,
            sortKey: `answers.${field.key}`,
          });
        }
      }
      {
        const configuredKeys = new Set(intakeColumns.map(col => col.answerKey));
        const configuredLabels = new Set(intakeColumns.map(col => col.label.trim().toLocaleLowerCase("vi")));
        const hasProfileColumns = intakeColumns.length > 0;
        const seenFallback = new Map<string, LeadIntakeField>();
        for (const lead of leads) {
          for (const field of lead.intakeFields || []) {
            if (configuredKeys.has(field.key)) continue;
            if (hasProfileColumns && !(lead.excelImportSource && field.key.startsWith("excel_"))) continue;
            if (!seenFallback.has(field.key)) seenFallback.set(field.key, field);
          }
        }
        for (const field of seenFallback.values()) {
          intakeColumns.push({
            key: `intake:${field.key}`,
            answerKey: field.key,
            label: configuredLabels.has(field.label.trim().toLocaleLowerCase("vi")) ? `${field.label} (Excel)` : field.label,
            type: field.type || "text",
            required: field.required,
            question: field.question,
            options: field.options,
            kind: "intake",
            defaultWidth: defaultWidthForType(field.type || "text"),
            editable: true,
            sortable: true,
            sortKey: `answers.${field.key}`,
          });
        }
      }
    }

    if (!customFieldsEnabled) intakeColumns.length = 0;
    const hasCustomNameColumn = intakeColumns.some(col => isNameField({ key: col.answerKey || col.key, label: col.label }));
    const anchorNameCol: LeadSheetColumn[] = hasCustomNameColumn
      ? []
      : [{ key: "customerName", label: "Họ và tên", type: "text", kind: "system", defaultWidth: 180, editable: true, sortable: true, sortKey: "customerName" }];

    // CRM metadata columns can be toggled; creation time is visible by default.
    const optionalSystemColumns: LeadSheetColumn[] = [
      { key: LEGAL_CONTRACT_COLUMN_KEY, label: layoutPrefs.contractLabel || "Hợp đồng", type: "text", kind: "system", defaultWidth: 224, editable: false },
      ...(hasCustomNameColumn
        ? [{ key: "customerName", label: "Tên hệ thống", type: "text" as LeadIntakeFieldType, kind: "system" as const, defaultWidth: 172, editable: true, sortable: true, sortKey: "customerName" }]
        : []),
      { key: "phone", label: "Số điện thoại", type: "phone", kind: "system", defaultWidth: 148, editable: true, sortable: true, sortKey: "phone" },
      ...(activeChannel === "all" || activeChannel === "zalo"
        ? [{ key: ZALO_UID_COLUMN_KEY, label: "UID Zalo", type: "text" as const, kind: "system" as const, defaultWidth: 232, editable: false }]
        : []),
      ...(isScopedAccount
        ? []
        : [{ key: "sourceChannel", label: "Kênh / Tài khoản", type: "text" as LeadIntakeFieldType, kind: "system" as const, defaultWidth: 168, editable: false, sortable: true, sortKey: "sourcePlatform" }]),
      { key: "collectionStatus", label: "Tình trạng Bot", type: "single_select", kind: "system", defaultWidth: 160, editable: true, sortable: true, sortKey: "collectionStatus" },
      { key: "status", label: "Trạng thái chốt", type: "single_select", kind: "system", defaultWidth: 156, editable: true, sortable: true, sortKey: "status" },
      { key: "value", label: "Giá trị dự kiến", type: "currency", kind: "system", defaultWidth: 156, editable: true, sortable: true, sortKey: "value" },
      { key: "email", label: "Email", type: "email", kind: "system", defaultWidth: 180, editable: true, sortable: true, sortKey: "email" },
      { key: "company", label: "Doanh nghiệp", type: "text", kind: "system", defaultWidth: 164, editable: true, sortable: true, sortKey: "company" },
      { key: "createdAt", label: "Ngày tạo Lead", type: "date", kind: "system", defaultWidth: 176, editable: false, sortable: true, sortKey: "createdAt" },
      { key: "updatedAt", label: "Cập nhật", type: "date", kind: "system", defaultWidth: 136, editable: false, sortable: true, sortKey: "updatedAt" },
    ];

    const imported = leads.filter(lead => lead.excelImportSource);
    const excelContactColumns = optionalSystemColumns.filter(col => {
      const key = col.key;
      if (key !== "customerName" && key !== "phone" && key !== "email" && key !== "company") return false;
      const equivalents = intakeColumns.filter(field => key === "customerName"
        ? isNameField({ key: field.answerKey || field.key, label: field.label })
        : field.type === key || field.answerKey === key);
      return imported.some(lead => lead[key] && !equivalents.some(field =>
        leadHasIntakeField(lead, field) && lead.answers?.[field.answerKey!] === lead[key]));
    });
    return [...anchorNameCol, ...excelContactColumns.map(col => ({ ...col, visibleForExcel: true })),
      ...intakeColumns, ...optionalSystemColumns.filter(col => !excelContactColumns.includes(col))];
  }, [activeChannel, accountId, scopedProfile, profiles, leads, companyProfile, companyWideApplied, customFieldsEnabled, layoutPrefs.contractLabel]);

  useEffect(() => {
    if (!pendingAppliedFieldKeys || pendingAppliedFieldKeys.length === 0) return;
    const allSavedPresent = pendingAppliedFieldKeys.every((fieldKey) =>
      allColumns.some((col) => col.kind === "intake" && col.answerKey === fieldKey),
    );
    if (!allSavedPresent) return;

    const savedKeySet = new Set(pendingAppliedFieldKeys);
    const matchedIntakeKeys = allColumns
      .filter((col) => col.kind === "intake" && col.answerKey && savedKeySet.has(col.answerKey))
      .map((col) => col.key);
    const matchedSet = new Set(matchedIntakeKeys);
    const nextHiddenKeys = Array.from(
      new Set([
        ...DEFAULT_HIDDEN_SYSTEM_COLUMNS,
        "createdAt",
        "customerName",
        ...allColumns.filter((col) => !matchedSet.has(col.key)).map((col) => col.key),
      ]),
    ).filter((key) => key !== "showSystemName" && !matchedSet.has(key));
    const nextExcelHiddenKeys = ["customerName", "phone", "email", "company"];

    setLayoutPrefs((current) => ({
      ...current,
      hiddenKeys: nextHiddenKeys,
      excelHiddenKeys: nextExcelHiddenKeys,
    }));
    setPendingAppliedFieldKeys(null);
  }, [pendingAppliedFieldKeys, allColumns]);

  const visibleColumns = useMemo(() => {
    const hidden = new Set(layoutPrefs.hiddenKeys);
    const hasCustomNameColumn = allColumns.some(col => col.kind === "intake" && isNameField({ key: col.answerKey || col.key, label: col.label }));
    const filtered = allColumns.filter(col => {
      if (col.visibleForExcel) return !layoutPrefs.excelHiddenKeys?.includes(col.key);
      if (col.key === "customerName" && hasCustomNameColumn) {
        // Hide duplicate system customerName by default when user already added a name field
        return layoutPrefs.hiddenKeys.includes("showSystemName");
      }
      return !hidden.has(col.key);
    });
    return filtered.length > 0 ? filtered : allColumns.slice(0, 1);
  }, [allColumns, layoutPrefs.hiddenKeys, layoutPrefs.excelHiddenKeys]);

  const visibleFilterColumns = useMemo(
    () => buildVisibleFilterColumns(visibleColumns),
    [visibleColumns],
  );
  const includeZaloUid = visibleColumns.some(column => column.key === ZALO_UID_COLUMN_KEY);
  const contractVisible = visibleColumns.some(column => column.key === LEGAL_CONTRACT_COLUMN_KEY);
  const contractBranchId = contractVisible ? branchId : undefined;
  const visibleFilterColByKey = useMemo(
    () => new Map(visibleFilterColumns.map(col => [col.colKey, col])),
    [visibleFilterColumns],
  );

  const displayedFilterRows = useMemo(
    () => filterRows.filter(row => visibleFilterColByKey.has(row.colKey)),
    [filterRows, visibleFilterColByKey],
  );

  const activeFilterEntries = useMemo(() => {
    const entries: Array<{
      id: string;
      col: (typeof visibleFilterColumns)[number];
      value: string;
      valueLabel: string;
      filter: LeadFieldFilter;
    }> = [];
    for (const row of displayedFilterRows) {
      const col = visibleFilterColByKey.get(row.colKey);
      if (!col) continue;
      const filter = buildLeadFieldFilter(col, row.value);
      if (!filter) continue;
      entries.push({
        id: row.id,
        col,
        value: filter.value,
        valueLabel: resolveFilterValueLabel(
          { key: col.colKey, type: col.type, options: col.options?.map(opt => opt.value) },
          filter.value,
          col.options,
        ),
        filter,
      });
    }
    return entries;
  }, [displayedFilterRows, visibleFilterColByKey]);

  const serializedFieldFilters = useMemo(
    () => JSON.stringify(activeFilterEntries.map(entry => entry.filter)),
    [activeFilterEntries],
  );
  const effectiveFieldFilters = useMemo<LeadFieldFilter[]>(
    () => JSON.parse(serializedFieldFilters) as LeadFieldFilter[],
    [serializedFieldFilters],
  );

  const visibleSortOptions = useMemo(
    () => buildVisibleSortOptions(visibleColumns),
    [visibleColumns],
  );

  const hasVisibleSortTarget = useMemo(
    () =>
      (sortField === "updatedAt" && sortDir === "desc")
      || visibleColumns.some(col => (col.sortKey || getSystemSortKey(col.key)) === sortField),
    [visibleColumns, sortField, sortDir],
  );
  const effectiveSortParam = hasVisibleSortTarget ? `${sortField}:${sortDir}` : "updatedAt:desc";
  const activeSortSep = effectiveSortParam.lastIndexOf(":");
  const activeSortField = activeSortSep > 0 ? effectiveSortParam.slice(0, activeSortSep) : "updatedAt";
  const activeSortDir: "asc" | "desc" = activeSortSep > 0 && effectiveSortParam.slice(activeSortSep + 1) === "asc" ? "asc" : "desc";
  const sortDropdownValue = visibleSortOptions.some(opt => opt.value === effectiveSortParam)
    ? effectiveSortParam
    : "updatedAt:desc";

  const hasCustomSort = effectiveSortParam !== "updatedAt:desc";
  const hasActiveFilters = Boolean(searchQuery.trim() || effectiveFieldFilters.length > 0 || hasCustomSort);

  const trimmedSearch = searchQuery.trim();
  const queryFilters = useMemo(() => ({
    scope: effectiveScopeKey, search: trimmedSearch, fieldFilters: effectiveFieldFilters,
  }), [effectiveScopeKey, trimmedSearch, effectiveFieldFilters]);
  const delayedFilters = useDebouncedValue(queryFilters, 1_000);
  const { search, fieldFilters } = delayedFilters.scope === effectiveScopeKey ? delayedFilters : queryFilters;

  const filterSignature = useMemo(
    () => JSON.stringify([effectiveScopeKey, search, fieldFilters, effectiveSortParam]),
    [effectiveScopeKey, search, fieldFilters, effectiveSortParam],
  );
  const [pageState, setPageState] = useState<{ sig: string; value: number }>({ sig: "", value: 1 });
  const page = pageState.sig === filterSignature ? pageState.value : 1;
  const pageQuery = JSON.stringify([companyCode, filterSignature, page, pageSize]);
  const querySettled = loadedQuery === pageQuery && search === trimmedSearch && JSON.stringify(fieldFilters) === serializedFieldFilters;
  const selectedRows = querySettled && selection?.query === pageQuery
    ? leads.filter(row => selection.ids.has(row.id)) : [];
  const selectedCount = selectedRows.length;
  const visibleSelection = new Set(selectedRows.map(row => row.id));
  const allRowsSelected = selectedCount > 0 && selectedCount === leads.length;
  const canSelectRows = querySettled && !loading && !error && !bulkBusy;
  const deleteBatch = bulkDelete?.query === pageQuery && querySettled ? bulkDelete : null;
  const setPage = useCallback(
    (next: number | ((current: number) => number)) => {
      setPageState(current => {
        const base = current.sig === filterSignature ? current.value : 1;
        return { sig: filterSignature, value: typeof next === "function" ? next(base) : next };
      });
    },
    [filterSignature],
  );

  // TablePagination reserves sizes >= 1000 for “Hiển thị hết”.
  const loadLeads = useCallback(async () => {
    const seq = ++requestSeqRef.current;
    setLoading(true);
    setError("");
    try {
      const filters = {
        ...(selectedAccountScopes.length > 1
          ? { accountScopes: selectedAccountScopes }
          : { channel: activeChannel, accountId }),
        search,
        ...(fieldFilters.length > 0 ? { fieldFilters } : {}),
        ...(includeZaloUid ? { includeZaloUid: true } : {}),
        ...(contractBranchId ? { contractBranchId } : {}),
        sort: effectiveSortParam,
      };
      const result = showAll
        ? await crmService.getAllLeadRows(filters).then(data => ({ data, total: data.length }))
        : await crmService.getLeadPage({ ...filters, page, limit: pageSize });
      if (seq !== requestSeqRef.current) return;
      const lastPage = showAll ? 1 : Math.max(1, Math.ceil(result.total / pageSize));
      if (page > lastPage) {
        setPage(lastPage);
        return;
      }
      setLeads(Array.isArray(result.data) ? result.data : []);
      setTotalItems(result.total);
      setLoadedQuery(pageQuery);
      if (selectAllQuery.current === pageQuery) {
        setSelection({ query: pageQuery, ids: new Set(result.data.map(row => row.id)) });
      }
      selectAllQuery.current = "";
    } catch (cause) {
      if (seq !== requestSeqRef.current) return;
      setError(cause instanceof Error ? cause.message : "Không thể tải bảng Lead Sheet.");
    } finally {
      if (seq === requestSeqRef.current) setLoading(false);
    }
  }, [activeChannel, accountId, selectedAccountScopes, search, fieldFilters, effectiveSortParam, page, pageSize, pageQuery, setPage, includeZaloUid, contractBranchId, showAll]);

  useEffect(() => {
    setSelection(null);
    setRenderLimit(100);
    setBulkStatus("");
    setBulkCollectionStatus("");
    setBulkError("");
    setBulkDelete(null);
  }, [pageQuery, trimmedSearch, serializedFieldFilters]);

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) void loadProfiles();
    });
    return () => { cancelled = true; };
  }, [loadProfiles, refreshToken]);

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) void loadLeads();
    });
    return () => {
      cancelled = true;
      requestSeqRef.current += 1;
    };
  }, [loadLeads, refreshToken]);

  const syncGridScrollState = useCallback(() => {
    const el = gridContainerRef.current;
    if (!el) return;
    const canLeft = el.scrollLeft > 4;
    const canRight = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
    setScrollState(current =>
      current.canLeft === canLeft && current.canRight === canRight ? current : { canLeft, canRight },
    );
  }, []);

  useEffect(() => {
    const el = gridContainerRef.current;
    if (!el) return;
    const frame = requestAnimationFrame(syncGridScrollState);
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(syncGridScrollState) : null;
    observer?.observe(el);
    window.addEventListener("resize", syncGridScrollState);
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener("resize", syncGridScrollState);
    };
  }, [syncGridScrollState, visibleColumns.length, leads.length, loading, layoutPrefs.widths]);

  function scrollGridBy(deltaX: number) {
    const el = gridContainerRef.current;
    if (!el) return;
    if (typeof el.scrollBy === "function") {
      el.scrollBy({ left: deltaX, behavior: "smooth" });
    } else {
      el.scrollLeft += deltaX;
      syncGridScrollState();
    }
  }

  const totalPages = showAll ? 1 : Math.max(1, Math.ceil(totalItems / pageSize));
  const renderedLeads = showAll ? leads.slice(0, renderLimit) : leads;
  function getColumnWidth(col: LeadSheetColumn): number {
    const saved = layoutPrefs.widths[col.key];
    return typeof saved === "number" && saved >= MIN_COL_WIDTH && saved <= MAX_COL_WIDTH ? saved : col.defaultWidth;
  }

  function startResize(event: React.MouseEvent, col: LeadSheetColumn) {
    event.preventDefault();
    event.stopPropagation();
    const startX = event.clientX;
    const startWidth = getColumnWidth(col);

    const onMouseMove = (moveEvent: MouseEvent) => {
      const nextWidth = Math.max(MIN_COL_WIDTH, Math.min(MAX_COL_WIDTH, Math.round(startWidth + (moveEvent.clientX - startX))));
      setLayoutPrefs(current => ({
        ...current,
        widths: { ...current.widths, [col.key]: nextWidth },
      }));
    };

    const onMouseUp = () => {
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };

    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
  }

  function nudgeColumnWidth(col: LeadSheetColumn, delta: number) {
    const nextWidth = Math.max(MIN_COL_WIDTH, Math.min(MAX_COL_WIDTH, getColumnWidth(col) + delta));
    setLayoutPrefs(current => ({
      ...current,
      widths: { ...current.widths, [col.key]: nextWidth },
    }));
  }

  function toggleSort(col: LeadSheetColumn) {
    const key = col.sortKey || getSystemSortKey(col.key);
    if (!key) return;
    if (activeSortField === key) {
      setSortDir(activeSortDir === "asc" ? "desc" : "asc");
    } else {
      setSortField(key);
      setSortDir(key === "customerName" ? "asc" : "desc");
    }
    setPage(1);
  }

  function revealContractColumn() {
    requestAnimationFrame(() => {
      gridContainerRef.current?.querySelector<HTMLElement>("[data-contract-column]")
        ?.scrollIntoView?.({ block: "nearest", inline: "center" });
    });
  }

  function toggleColumnVisibility(colKey: string) {
    const hasCustomName = allColumns.some(
      col => col.kind === "intake" && isNameField({ key: col.answerKey || col.key, label: col.label }),
    );
    const prefKey = colKey === "customerName" && hasCustomName ? "showSystemName" : colKey;
    const targetColKey = colKey === "showSystemName" ? "customerName" : colKey;
    const isCurrentlyVisible = visibleColumns.some(col => col.key === targetColKey);
    if (!isCurrentlyVisible && colKey === LEGAL_CONTRACT_COLUMN_KEY) revealContractColumn();
    if (isCurrentlyVisible && visibleColumns.length <= 1) return;
    setLayoutPrefs(current => {
      if (allColumns.some(col => col.key === colKey && col.visibleForExcel)) {
        const hidden = new Set(current.excelHiddenKeys);
        if (isCurrentlyVisible) hidden.add(colKey); else hidden.delete(colKey);
        return { ...current, excelHiddenKeys: [...hidden] };
      }
      const exists = current.hiddenKeys.includes(prefKey);
      if (!exists && visibleColumns.length <= 1) return current;
      return {
        ...current,
        hiddenKeys: exists
          ? current.hiddenKeys.filter(k => k !== prefKey)
          : [...current.hiddenKeys, prefKey],
      };
    });
    if (isCurrentlyVisible) {
      updateFilterRows(current => current.filter(row => row.colKey !== targetColKey));
    }
  }

  function resetLayout() {
    setLayoutPrefs({ widths: {}, hiddenKeys: [...DEFAULT_HIDDEN_SYSTEM_COLUMNS] });
    const hiddenByDefault = new Set(DEFAULT_HIDDEN_SYSTEM_COLUMNS);
    updateFilterRows(current => current.filter(row => !hiddenByDefault.has(row.colKey)));
  }

  const navigateCell = useCallback((rowIndex: number, colIndex: number, direction: CellDirection) => {
    let nextRow = rowIndex;
    let nextCol = colIndex;
    if (direction === "up") nextRow = Math.max(0, rowIndex - 1);
    else if (direction === "down") nextRow = Math.min(leads.length - 1, rowIndex + 1);
    else if (direction === "left") nextCol = Math.max(0, colIndex - 1);
    else if (direction === "right") nextCol = Math.min(visibleColumns.length - 1, colIndex + 1);

    if (showAll && nextRow >= renderLimit) setRenderLimit(limit => limit + 100);
    setActiveCell({ row: nextRow, col: nextCol });
    requestAnimationFrame(() => {
      const target = gridContainerRef.current?.querySelector<HTMLElement>(`[data-sheet-cell="${nextRow}:${nextCol}"]`);
      target?.focus();
    });
  }, [leads.length, visibleColumns.length, setActiveCell, showAll, renderLimit]);

  async function saveCell(lead: ExtendedLeadCard, col: LeadSheetColumn, nextValue: string) {
    try {
      let updated: ExtendedLeadCard;
      if (col.kind === "intake") {
        const targetKey = col.answerKey || col.key;
        const nextAnswers = { ...(lead.answers || {}) };
        if (nextValue) nextAnswers[targetKey] = nextValue;
        else delete nextAnswers[targetKey];
        const sharedName = companyWideApplied && isNameField({ key: targetKey, label: col.label }) ? nextValue.trim() : "";
        updated = await crmService.updateLead(lead.id, { answers: nextAnswers, ...(sharedName ? { customerName: sharedName } : {}) });
      } else if (col.key === "customerName") {
        if (!nextValue.trim()) {
          toast.error("Họ tên khách hàng không được để trống.");
          throw new Error("empty customerName");
        }
        updated = await crmService.updateLead(lead.id, { customerName: nextValue.trim() });
      } else if (col.key === "phone") {
        updated = await crmService.updateLead(lead.id, { phone: nextValue.trim() });
      } else if (col.key === "email") {
        updated = await crmService.updateLead(lead.id, { email: nextValue.trim() });
      } else if (col.key === "company") {
        updated = await crmService.updateLead(lead.id, { company: nextValue.trim() });
      } else if (col.key === "value") {
        const numeric = Number(nextValue.replace(/[\s,]/g, "")) || 0;
        if (numeric < 0) {
          toast.error("Giá trị phải là số không âm.");
          throw new Error("negative value");
        }
        updated = await crmService.updateLead(lead.id, { value: numeric });
      } else {
        return;
      }

      setLeads(current => current.map(item => item.id === lead.id ? { ...updated, legalContract: item.legalContract } : item));
      if (detailLead?.id === lead.id) setDetailLead(updated);
    } catch (cause) {
      toast.error(cause instanceof Error && cause.message !== "empty customerName" && cause.message !== "negative value"
        ? cause.message
        : "Không thể lưu thay đổi.");
      throw cause;
    }
  }

  async function handleSelectEnumUpdate(
    lead: ExtendedLeadCard,
    patch: Partial<Pick<ExtendedLeadCard, "status" | "collectionStatus">>,
  ) {
    try {
      const updated = await crmService.updateLead(lead.id, patch);
      setLeads(current => current.map(item => item.id === lead.id ? { ...updated, legalContract: item.legalContract } : item));
      if (detailLead?.id === lead.id) setDetailLead(updated);
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Không thể cập nhật trạng thái.");
    }
  }

  function nextFilterRowId() {
    filterRowSeqRef.current += 1;
    return `lead-filter-${filterRowSeqRef.current}`;
  }

  function openFilterPopover() {
    setFilterPopoverCoords(computeFilterPopoverPosition());
    if (displayedFilterRows.length === 0 && visibleFilterColumns.length > 0) {
      updateFilterRows([{ id: nextFilterRowId(), colKey: visibleFilterColumns[0].colKey, value: "" }]);
    } else if (displayedFilterRows.length !== filterRows.length) {
      updateFilterRows(displayedFilterRows);
    }
    setFilterPopoverOpen(true);
    requestAnimationFrame(() => filterPopoverRef.current?.focus({ preventScroll: true }));
  }

  function toggleFilterPopover() {
    if (filterPopoverOpen) {
      closeFilterPopover(true);
    } else {
      openFilterPopover();
    }
  }

  function handleAddFilterRow() {
    const usedKeys = new Set(displayedFilterRows.map(row => row.colKey));
    const nextCol = visibleFilterColumns.find(col => !usedKeys.has(col.colKey));
    if (!nextCol) return;
    updateFilterRows(current => [
      ...current.filter(row => visibleFilterColByKey.has(row.colKey)),
      { id: nextFilterRowId(), colKey: nextCol.colKey, value: "" },
    ]);
  }

  function handleChangeFilterRowCol(rowId: string, nextColKey: string) {
    updateFilterRows(current =>
      current.map(row => (row.id === rowId ? { ...row, colKey: nextColKey, value: "" } : row)),
    );
  }

  function handleChangeFilterRowValue(rowId: string, nextValue: string) {
    updateFilterRows(current =>
      current.map(row => (row.id === rowId ? { ...row, value: nextValue } : row)),
    );
  }

  function handleRemoveFilterRow(rowId: string) {
    updateFilterRows(current => current.filter(row => row.id !== rowId));
  }

  function handleClearAllFieldFilters() {
    updateFilterRows(
      filterPopoverOpen && visibleFilterColumns.length > 0
        ? [{ id: nextFilterRowId(), colKey: visibleFilterColumns[0].colKey, value: "" }]
        : [],
    );
  }

  function handleSortSelectChange(nextSort: string) {
    const sepIndex = nextSort.lastIndexOf(":");
    if (sepIndex <= 0) return;
    const nextField = nextSort.slice(0, sepIndex);
    const nextDir = nextSort.slice(sepIndex + 1);
    if (nextDir !== "asc" && nextDir !== "desc") return;
    setSortField(nextField);
    setSortDir(nextDir);
    setPage(1);
  }

  function handleResetAllFilters() {
    setSearchQuery("");
    updateFilterRows([]);
    setFilterPopoverOpen(false);
    setSortField("updatedAt");
    setSortDir("desc");
    setPage(1);
  }

  function toggleRowSelection(id?: string) {
    if (!canSelectRows) return;
    setBulkError("");
    setSelection(current => {
      const visible = leads.map(lead => lead.id);
      const ids = new Set(current?.query === pageQuery ? visible.filter(key => current.ids.has(key)) : []);
      if (!id) return ids.size === visible.length ? null : { query: pageQuery, ids: new Set(visible) };
      if (ids.has(id)) ids.delete(id);
      else ids.add(id);
      return ids.size ? { query: pageQuery, ids } : null;
    });
  }

  async function applyBulkAction(action: LeadBulkAction, ids = selectedRows.map(lead => lead.id)) {
    if (!canManageLeads || !canSelectRows || !ids.length) return;
    setBulkBusy(true);
    setBulkError("");
    try {
      const { affected, skipped } = await crmService.applyLeadBulkAction(ids, action);
      setSelection(current => current?.query === pageQuery ? null : current);
      setBulkStatus("");
      setBulkCollectionStatus("");
      setBulkDelete(null);
      const result = action.action === "delete" ? `Đã xóa ${affected} Lead.` : `Đã cập nhật ${affected} Lead.`;
      const reason = action.action === "delete" ? "không còn trong bảng" : "đã ở trạng thái này hoặc không còn trong bảng";
      toast.success(skipped ? `${result} Bỏ qua ${skipped} Lead ${reason}.` : result);
    } catch (cause) {
      setBulkError(cause instanceof Error ? cause.message : "Không thể xử lý các Lead đã chọn.");
    } finally {
      setBulkBusy(false);
    }
  }

  async function handleExport(selected?: ExtendedLeadCard[]) {
    if (exporting) return;
    setExporting(true);
    try {
      const rows = selected ?? await crmService.getAllLeadRows({
        channel: activeChannel,
        accountId,
        search: searchQuery,
        ...(contractBranchId ? { contractBranchId } : {}),
        ...(effectiveFieldFilters.length > 0 ? { fieldFilters: effectiveFieldFilters } : {}),
        sort: effectiveSortParam,
      });
      await downloadLeadsExcel(rows, visibleColumns);
      toast.success(`Đã xuất ${rows.length} Lead ra tệp Excel.`);
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Không thể xuất tệp Excel.");
    } finally {
      setExporting(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await Promise.resolve(deleteLead(deleteTarget.id));
      setLeads(current => current.filter(item => item.id !== deleteTarget.id));
      setTotalItems(current => Math.max(0, current - 1));
      if (detailLead?.id === deleteTarget.id) setDetailLead(null);
      setDeleteTarget(null);
    } catch {
      toast.error("Không thể xóa Lead.");
    } finally {
      setDeleting(false);
    }
  }

  function openQuickAddColumnModal() {
    setEditingQuickCol(null);
    setQuickColLabel("");
    setQuickColType("text");
    setQuickColOptions("Lựa chọn 1, Lựa chọn 2");
    setQuickColRequired(true);
    setQuickColError("");
    setQuickColModalOpen(true);
  }

  function openQuickEditColumnModal(col: LeadSheetColumn) {
    setEditingQuickCol(col);
    setQuickColLabel(col.label);
    setQuickColType(col.type || "text");
    setQuickColOptions(col.options?.length ? col.options.join(", ") : "Lựa chọn 1, Lựa chọn 2");
    setQuickColRequired(Boolean(col.required));
    setQuickColError("");
    setQuickColModalOpen(true);
  }

  async function handleQuickAddColumn(event: React.FormEvent) {
    event.preventDefault();
    const label = quickColLabel.trim();
    if (!label || quickColBusy) {
      if (!label) setQuickColError(editingQuickCol ? "Nhập tên cột." : "Nhập tên cột mới.");
      return;
    }
    if (quickColType === LEGAL_CONTRACT_COLUMN_KEY) {
      setLayoutPrefs(current => ({
        ...current, contractLabel: label.slice(0, 100),
        hiddenKeys: current.hiddenKeys.filter(key => key !== LEGAL_CONTRACT_COLUMN_KEY),
      }));
      revealContractColumn();
      setQuickColModalOpen(false);
      return;
    }
    const options = (quickColType === "single_select" || quickColType === "multi_select")
      ? quickColOptions.split(",").map(opt => opt.trim()).filter(Boolean)
      : [];
    if ((quickColType === "single_select" || quickColType === "multi_select") && options.length < 2) {
      setQuickColError("Cột lựa chọn cần ít nhất 2 lựa chọn (ngăn cách bằng dấu phẩy).");
      return;
    }

    if (editingQuickCol && editingQuickCol.answerKey) {
      const targetPlatform = editingQuickCol.platform;
      const targetAccountId = editingQuickCol.accountId;
      const isExcelColumn = editingQuickCol.answerKey.startsWith("excel_");
      const targetProfile = targetPlatform && targetAccountId
        ? profiles.find(p => p.platform === targetPlatform && p.accountId === targetAccountId) || scopedProfile
        : companyProfile || scopedProfile;
      const existsInProfile = Boolean(targetProfile?.fields.some(field => field.key === editingQuickCol.answerKey));
      if (!isExcelColumn && !targetProfile) {
        setQuickColError("Không tìm thấy bộ trường chứa cột này.");
        return;
      }
      setQuickColBusy(true);
      setQuickColError("");
      try {
        if (isExcelColumn) {
          await crmService.updateLeadIntakeColumn(editingQuickCol.answerKey, {
            label: label.slice(0, 100),
            type: quickColType,
            required: quickColRequired,
            options: options.slice(0, 30),
          });
        }
        if (targetProfile && existsInProfile) {
          const updatedFields = targetProfile.fields.map(field =>
            field.key === editingQuickCol.answerKey
              ? {
                  ...field,
                  label: label.slice(0, 100),
                  type: quickColType,
                  required: quickColRequired,
                  options: options.slice(0, 30),
                  question: field.question || defaultBotQuestion(label, quickColType).slice(0, 300),
                }
              : field,
          );
          const scope = targetPlatform && targetAccountId
            ? { platform: targetPlatform, accountId: targetAccountId }
            : undefined;
          await crmService.saveAndActivateLeadIntakeProfile({
            ...scope,
            ...(targetProfile.applyToAllAccounts ? { applyToAllAccounts: true } : {}),
            goal: targetProfile.goal || "Thu thập thông tin khách hàng tiềm năng",
            completionMessage: targetProfile.completionMessage || "Cảm ơn anh/chị đã cung cấp thông tin, bên em sẽ tư vấn ngay ạ.",
            fields: updatedFields,
            needGroups: targetProfile.needGroups,
            sourceDocumentIds: targetProfile.sourceDocumentIds || [],
          });
        }
        setQuickColModalOpen(false);
        setEditingQuickCol(null);
        toast.success(`Đã cập nhật cột "${label}".`);
        await loadProfiles();
        void loadLeads();
      } catch (cause) {
        setQuickColError(cause instanceof Error ? cause.message : "Không thể cập nhật cột.");
      } finally {
        setQuickColBusy(false);
      }
      return;
    }

    const baseProfile = scopedProfile;
    const existingFields = baseProfile?.fields || [];
    if (existingFields.length >= 30) {
      setQuickColError("Mỗi Sheet hỗ trợ tối đa 30 cột tùy chỉnh.");
      return;
    }
    const usedKeys = new Set(existingFields.map(field => field.key));
    const key = toIntakeFieldKey(label, usedKeys);

    const nextField: LeadIntakeField = {
      key,
      label: label.slice(0, 100),
      question: defaultBotQuestion(label, quickColType).slice(0, 300),
      type: quickColType,
      required: quickColRequired,
      options: options.slice(0, 30),
    };

    setQuickColBusy(true);
    setQuickColError("");
    try {
      const target = companyWideApplied ? null : activeAccount;
      await crmService.saveAndActivateLeadIntakeProfile({
        ...(target ? { platform: target.platform, accountId: target.accountId } : {}),
        ...(companyWideApplied ? { applyToAllAccounts: true } : {}),
        goal: baseProfile?.goal || "Thu thập thông tin khách hàng tiềm năng",
        completionMessage: baseProfile?.completionMessage || "Cảm ơn anh/chị đã cung cấp thông tin, bên em sẽ tư vấn ngay ạ.",
        fields: [...existingFields, nextField],
        needGroups: baseProfile?.needGroups,
        sourceDocumentIds: baseProfile?.sourceDocumentIds || [],
      });
      setQuickColModalOpen(false);
      toast.success(`Đã thêm cột "${label}" vào Lead Sheet${quickColRequired ? " và Chatbot" : ""}.`);
      await loadProfiles();
      void loadLeads();
    } catch (cause) {
      setQuickColError(cause instanceof Error ? cause.message : "Không thể thêm cột mới.");
    } finally {
      setQuickColBusy(false);
    }
  }

  async function handleConfirmDeleteColumn() {
    if (!deleteColumnTarget || deletingColumn || !deleteColumnTarget.answerKey) return;
    const targetPlatform = deleteColumnTarget.platform;
    const targetAccountId = deleteColumnTarget.accountId;
    const isExcelColumn = deleteColumnTarget.answerKey.startsWith("excel_");
    const targetProfile = targetPlatform && targetAccountId
      ? profiles.find(p => p.platform === targetPlatform && p.accountId === targetAccountId) || scopedProfile
      : companyProfile || scopedProfile;
    const existsInProfile = Boolean(targetProfile?.fields.some(field => field.key === deleteColumnTarget.answerKey));
    if (!isExcelColumn && !targetProfile) {
      setDeleteColumnTarget(null);
      return;
    }

    setDeletingColumn(true);
    try {
      if (isExcelColumn) {
        await crmService.deleteLeadIntakeColumn(deleteColumnTarget.answerKey);
      }
      if (targetProfile && existsInProfile) {
        const remaining = targetProfile.fields.filter(field => field.key !== deleteColumnTarget.answerKey);
        const scope = targetPlatform && targetAccountId
          ? { platform: targetPlatform, accountId: targetAccountId }
          : undefined;
        if (remaining.length === 0) {
          await crmService.archiveLeadIntakeProfile(scope);
        } else {
          await crmService.saveAndActivateLeadIntakeProfile({
            ...scope,
            goal: targetProfile.goal || "Thu thập thông tin khách hàng tiềm năng",
            completionMessage: targetProfile.completionMessage || "Cảm ơn anh/chị đã cung cấp thông tin, bên em sẽ tư vấn ngay ạ.",
            fields: remaining,
            applyToAllAccounts: targetProfile.applyToAllAccounts,
            needGroups: targetProfile.needGroups?.map(group => ({
              ...group, fieldKeys: group.fieldKeys.filter(key => key !== deleteColumnTarget.answerKey),
            })),
            sourceDocumentIds: targetProfile.sourceDocumentIds || [],
          });
        }
      }
      toast.success(`Đã xóa cột "${deleteColumnTarget.label}" khỏi Sheet.`);
      setDeleteColumnTarget(null);
      await loadProfiles();
      void loadLeads();
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Không thể xóa cột.");
    } finally {
      setDeletingColumn(false);
    }
  }

  const builderInitialAccountKey = activeAccount
    ? `${activeAccount.platform}:${activeAccount.accountId}`
    : "company";
  const columnBuilderAccountKey = companyWideApplied ? "company" : builderInitialAccountKey;

  const customColumns = allColumns.filter(col => col.kind === "intake");
  const systemColumns = allColumns.filter(col => col.kind === "system");

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 overflow-y-auto bg-surface-container-lowest p-3 sm:overflow-hidden sm:p-4">
      {/* Page Actions */}
      <div className="flex flex-wrap items-center justify-end gap-3 px-0.5">
        <div className="flex flex-wrap items-center gap-2">
          <ErpRefreshButton
            loading={loading}
            onClick={() => {
              void loadProfiles();
              void loadLeads();
            }}
          />
          <LeadActionMenu label="Quản lý">{close => <>
          {customFieldsEnabled && <button
            type="button"
            aria-haspopup="dialog"
            onClick={() => { close(); setBuilderState({ open: true, addColumn: false, accountKey: builderInitialAccountKey }); }}
            className={leadActionItemClass}
          >
            <Settings2 aria-hidden="true" className="size-3.5 text-primary" />
            Thiết lập thu thập Lead
          </button>}
          <button
            type="button"
            disabled={exporting}
            onClick={() => { close(); void handleExport(); }}
            className={leadActionItemClass}
          >
            {exporting ? <Loader2 aria-hidden="true" className="size-3.5 animate-spin" /> : <Download aria-hidden="true" className="size-3.5" />}
            Xuất Excel
          </button>
          {canManageLeads && <button type="button" aria-haspopup="dialog" className={leadActionItemClass}
            onClick={event => {
              const menuId = event.currentTarget.closest("[popover]")?.id;
              importReturnFocus.current = Array.from(document.querySelectorAll<HTMLButtonElement>("button[popovertarget]")).find(button => button.getAttribute("popovertarget") === menuId) || null;
              close(); setImportOpen(true);
            }}>
            <Upload aria-hidden="true" className="size-3.5" />Nhập Excel
          </button>}
          </>}</LeadActionMenu>
          <button type="button" onClick={() => onCreateLead(visibleColumns)} className={primaryCreateButtonClass}>
            <Plus aria-hidden="true" className="size-4" />
            Thêm Lead
          </button>
        </div>
      </div>

      {/* Standard ERP Filter & Sort Toolbar */}
      <TableFilterToolbar
        search={{
          value: searchQuery,
          onChange: setSearchQuery,
          placeholder: "Tìm kiếm trong bảng Lead…",
          ariaLabel: "Tìm Lead theo tên, số điện thoại, nội dung thu thập",
          className: "w-full sm:w-auto",
        }}
        totalCount={totalItems}
        countLabel="Lead"
        hasActiveFilters={hasActiveFilters}
        onResetFilters={handleResetAllFilters}
      >
        <button
          ref={filterTriggerRef}
          type="button"
          aria-expanded={filterPopoverOpen}
          aria-haspopup="dialog"
          aria-controls={FILTER_POPOVER_ID}
          onClick={toggleFilterPopover}
          className={cn(
            secondaryBtnClass,
            (filterPopoverOpen || activeFilterEntries.length > 0) &&
              "border-primary/40 bg-primary/10 text-primary hover:bg-primary/15",
          )}
        >
          <SlidersHorizontal aria-hidden="true" className="size-3.5 shrink-0" />
          <span>Bộ lọc</span>
          {activeFilterEntries.length > 0 && (
            <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-xs font-semibold leading-none text-on-primary tabular-nums">
              {activeFilterEntries.length}
            </span>
          )}
        </button>

        <div className="w-full sm:w-52">
          <StyledSelect
            ariaLabel="Sắp xếp danh sách Lead theo trường"
            value={sortDropdownValue}
            options={visibleSortOptions}
            onChange={handleSortSelectChange}
            className="h-9 rounded-xl text-xs"
          />
        </div>

        <div ref={columnMenuRef} className="relative">
          <button
            type="button"
            aria-expanded={columnMenuOpen}
            aria-haspopup="menu"
            onClick={() => setColumnMenuOpen(current => !current)}
            className={secondaryBtnClass}
          >
            <Columns3 aria-hidden="true" className="size-3.5 text-on-surface-variant" />
            Cột hiển thị ({visibleColumns.length})
          </button>

          {columnMenuOpen && (
            <div
              role="menu"
              aria-label="Tùy chỉnh hiển thị cột Sheet"
              className="absolute left-0 z-30 mt-1.5 w-72 rounded-xl border border-outline-variant bg-surface-container-lowest p-3 shadow-lg sm:left-auto sm:right-0"
            >
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-on-surface">Ẩn / hiện cột trên Sheet</span>
                <button
                  type="button"
                  onClick={resetLayout}
                  className="text-xs text-primary hover:underline focus-visible:outline-1 focus-visible:outline-primary"
                >
                  Mặc định
                </button>
              </div>
              <div className="visible-scrollbar max-h-72 space-y-1 overflow-y-auto pr-1">
                {customColumns.length > 0 && (
                  <>
                    {customColumns.map(col => {
                      const visible = !layoutPrefs.hiddenKeys.includes(col.key);
                      return (
                        <label
                          key={col.key}
                          className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-xs hover:bg-surface-container-low"
                        >
                          <input
                            type="checkbox"
                            checked={visible}
                            onChange={() => toggleColumnVisibility(col.key)}
                            className="size-3.5 accent-primary"
                          />
                          <span className="min-w-0 flex-1 truncate text-on-surface">{col.label}</span>
                        </label>
                      );
                    })}
                  </>
                )}

                <p className="mt-1 border-t border-outline-variant px-2 pt-2 pb-1 text-xs font-medium text-on-surface-variant">
                  Cột hệ thống (tùy chọn bật thêm)
                </p>
                {systemColumns.map(col => {
                  const isVisible = visibleColumns.some(v => v.key === col.key);
                  return (
                    <label
                      key={col.key}
                      className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-xs hover:bg-surface-container-low"
                    >
                      <input
                        type="checkbox"
                        checked={isVisible}
                        onChange={() => toggleColumnVisibility(col.key)}
                        className="size-3.5 accent-primary"
                      />
                      <span className="min-w-0 flex-1 truncate text-on-surface">{col.label}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </TableFilterToolbar>

      {activeFilterEntries.length > 0 && (
        <ul
          className="flex flex-wrap items-center gap-1.5 px-0.5"
          aria-label="Điều kiện lọc đang áp dụng"
        >
          {activeFilterEntries.map(entry => (
            <li
              key={entry.id}
              className="inline-flex max-w-full items-center rounded-lg border border-primary/25 bg-primary/10 text-xs text-on-surface"
            >
              <button
                type="button"
                onClick={openFilterPopover}
                className="inline-flex min-w-0 items-center gap-1.5 rounded-l-lg py-1 pl-2.5 pr-1.5 text-left hover:bg-primary/15 focus-visible:outline-1 focus-visible:outline-primary"
              >
                <span className="truncate font-medium text-on-surface-variant">{entry.col.label}:</span>
                <span className="truncate font-medium text-primary">{entry.valueLabel}</span>
              </button>
              <button
                type="button"
                onClick={() => handleRemoveFilterRow(entry.id)}
                aria-label={`Bỏ lọc ${entry.col.label}`}
                className="mr-1 inline-flex size-5 shrink-0 items-center justify-center rounded text-on-surface-variant hover:bg-primary/15 hover:text-on-surface focus-visible:outline-1 focus-visible:outline-primary"
              >
                <X aria-hidden="true" className="size-3" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {filterPopoverOpen && filterPopoverCoords && createPortal(
        <div
          ref={filterPopoverRef}
          id={FILTER_POPOVER_ID}
          role="dialog"
          aria-modal="false"
          aria-labelledby="lead-filter-popover-title"
          tabIndex={-1}
          style={{
            top: filterPopoverCoords.top,
            left: filterPopoverCoords.left,
            width: filterPopoverCoords.width,
            maxHeight: filterPopoverCoords.maxHeight,
          }}
          className="fixed z-50 flex flex-col overflow-hidden rounded-2xl border border-outline-variant bg-surface-container-lowest shadow-lg outline-none"
        >
          <div className="flex items-center justify-between gap-2 border-b border-outline-variant px-4 py-3">
            <div className="min-w-0">
              <h3 id="lead-filter-popover-title" className="text-sm font-semibold text-on-surface">
                Lọc theo cột hiển thị
              </h3>
              <p className="text-xs text-on-surface-variant text-pretty">
                Áp dụng đồng thời các điều kiện trên những cột đang bật.
              </p>
            </div>
            <button
              type="button"
              onClick={() => closeFilterPopover(true)}
              aria-label="Đóng bảng lọc"
              className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface focus-visible:outline-1 focus-visible:outline-primary"
            >
              <X aria-hidden="true" className="size-4" />
            </button>
          </div>

          <div className="visible-scrollbar flex-1 overflow-y-auto px-4 py-3">
            {visibleFilterColumns.length === 0 ? (
              <p className="py-3 text-center text-xs text-on-surface-variant">
                Chưa có cột nào hỗ trợ lọc đang hiển thị trên Sheet.
              </p>
            ) : displayedFilterRows.length === 0 ? (
              <p className="py-3 text-center text-xs text-on-surface-variant">
                Chưa có điều kiện lọc nào. Bấm “Thêm điều kiện” bên dưới để lọc dữ liệu.
              </p>
            ) : (
              <ul className="space-y-2.5" aria-label="Danh sách điều kiện lọc">
                {displayedFilterRows.map((row, rowIndex) => {
                  const selectedCol = visibleFilterColByKey.get(row.colKey) || visibleFilterColumns[0];
                  const otherUsedKeys = new Set(
                    displayedFilterRows.filter(item => item.id !== row.id).map(item => item.colKey),
                  );
                  const rowColOptions = visibleFilterColumns
                    .filter(col => col.colKey === selectedCol.colKey || !otherUsedKeys.has(col.colKey))
                    .map(col => ({ value: col.colKey, label: col.label }));
                  const placeholderText = selectedCol.type === "currency" || selectedCol.type === "number"
                    ? `Nhập ${selectedCol.label.toLowerCase()}…`
                    : `Lọc ${selectedCol.label.toLowerCase()}…`;

                  return (
                    <li
                      key={row.id}
                      className="flex flex-col gap-2 rounded-xl border border-outline-variant bg-surface-container-low/50 p-2 sm:flex-row sm:items-center"
                    >
                      <div className="w-full sm:w-44 sm:shrink-0">
                        <StyledSelect
                          ariaLabel={`Trường lọc ${rowIndex + 1}`}
                          value={selectedCol.colKey}
                          options={rowColOptions}
                          onChange={(nextColKey) => handleChangeFilterRowCol(row.id, nextColKey)}
                          className="h-9 rounded-xl text-xs"
                        />
                      </div>

                      <div className="flex min-w-0 flex-1 items-center gap-1.5">
                        {selectedCol.options ? (
                          <div className="min-w-0 flex-1">
                            <StyledSelect
                              ariaLabel={`Giá trị lọc ${selectedCol.label}`}
                              value={row.value}
                              placeholder="Chọn giá trị…"
                              options={[
                                { value: "", label: "Chọn giá trị…" },
                                ...selectedCol.options,
                              ]}
                              onChange={(nextValue) => handleChangeFilterRowValue(row.id, nextValue)}
                              className="h-9 rounded-xl text-xs"
                            />
                          </div>
                        ) : selectedCol.type === "date" ? (
                          <DateInput24
                            ariaLabel={`Giá trị lọc ${selectedCol.label}`}
                            value={row.value}
                            onChange={(nextValue) => handleChangeFilterRowValue(row.id, nextValue)}
                            className="!h-9 !min-h-9 min-w-0 flex-1 !rounded-xl !border-outline-variant !bg-surface-container-lowest text-xs hover:!border-primary focus-within:!border-primary focus-within:!ring-0"
                          />
                        ) : (
                          <div className="relative min-w-0 flex-1">
                            <input
                              type="text"
                              inputMode={selectedCol.type === "number" || selectedCol.type === "currency" ? "numeric" : undefined}
                              aria-label={`Giá trị lọc ${selectedCol.label}`}
                              value={row.value}
                              onChange={(event) => handleChangeFilterRowValue(row.id, event.target.value)}
                              onKeyDown={(event) => {
                                if (event.key === "Enter") {
                                  event.preventDefault();
                                  closeFilterPopover(true);
                                }
                              }}
                              placeholder={placeholderText}
                              className="h-9 w-full rounded-xl border border-outline-variant bg-surface-container-lowest pl-3 pr-8 text-xs text-on-surface placeholder:text-on-surface-variant/60 outline-none focus:border-primary"
                            />
                            {row.value && (
                              <button
                                type="button"
                                onClick={() => handleChangeFilterRowValue(row.id, "")}
                                aria-label={`Xóa giá trị ${selectedCol.label}`}
                                className="absolute right-2 top-1/2 inline-flex size-5 -translate-y-1/2 items-center justify-center rounded text-on-surface-variant hover:text-on-surface focus-visible:outline-1 focus-visible:outline-primary"
                              >
                                <X aria-hidden="true" className="size-3.5" />
                              </button>
                            )}
                          </div>
                        )}

                        <button
                          type="button"
                          onClick={() => handleRemoveFilterRow(row.id)}
                          aria-label={`Xóa điều kiện lọc ${selectedCol.label}`}
                          title={`Xóa điều kiện ${selectedCol.label}`}
                          className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl border border-outline-variant bg-surface-container-lowest text-on-surface-variant hover:border-error/40 hover:bg-error/10 hover:text-error focus-visible:outline-1 focus-visible:outline-primary"
                        >
                          <Trash2 aria-hidden="true" className="size-3.5" />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-outline-variant bg-surface-container-low/40 px-4 py-2.5">
            <button
              type="button"
              disabled={!visibleFilterColumns.some(col => !displayedFilterRows.some(row => row.colKey === col.colKey))}
              onClick={handleAddFilterRow}
              className="inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-primary hover:bg-primary/10 focus-visible:outline-1 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Plus aria-hidden="true" className="size-3.5" />
              Thêm điều kiện
            </button>

            <div className="flex items-center gap-2">
              {displayedFilterRows.some(row => row.value.trim() !== "") && (
                <button
                  type="button"
                  onClick={handleClearAllFieldFilters}
                  className="inline-flex h-8 items-center rounded-lg px-2.5 text-xs font-medium text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface focus-visible:outline-1 focus-visible:outline-primary"
                >
                  Xóa tất cả
                </button>
              )}
              <button
                type="button"
                onClick={() => closeFilterPopover(true)}
                className="inline-flex h-8 items-center rounded-lg bg-primary px-3 text-xs font-medium text-on-primary hover:opacity-95 focus-visible:outline-1 focus-visible:outline-primary"
              >
                Xong
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}

      <span role="status" className="sr-only">Đã chọn {selectedCount} Lead trên trang này</span>
      {selectedCount > 0 && (
        <div role="group" aria-label="Thao tác hàng loạt Lead" aria-busy={bulkBusy}
          className="flex flex-wrap items-center gap-2 rounded-xl border border-outline-variant bg-surface-container-lowest p-2.5">
          <span className="px-1 text-sm font-medium tabular-nums">Đã chọn {selectedCount} Lead</span>
          {allRowsSelected && !showAll && totalItems > selectedCount && <button type="button" className={secondaryBtnClass} disabled={!canSelectRows}
            onClick={() => {
              selectAllQuery.current = JSON.stringify([companyCode, filterSignature, 1, 0]);
              setPageSize(0);
              setPage(1);
            }}>Chọn tất cả {totalItems.toLocaleString("vi-VN")} Lead</button>}
          {canManageLeads && <button type="button" className={secondaryBtnClass} disabled={!canSelectRows} onClick={() => setBulkSyncLeads([...selectedRows])}>
            <ArrowRightLeft aria-hidden="true" className="size-3.5" /> Đồng bộ khách hàng
          </button>}
          {canManageLeads && onSendZalo && <button type="button" className={secondaryBtnClass}
            disabled={!canSelectRows} onClick={() => {
              const oaIds = [...new Set(selectedRows.map(lead => lead.zaloIdentity?.oaId || (lead.sourcePlatform === "zalo" ? lead.sourceAccountId : undefined)).filter(Boolean))];
              onSendZalo(selectedRows.map(lead => lead.id), false, oaIds.length === 1 ? oaIds[0] : undefined, selectedRows);
            }}>Gửi mẫu Zalo</button>}
          <LeadActionMenu label="Thao tác khác" disabled={bulkBusy}>{close => <div className="space-y-2">
          {canManageLeads && (
            <>
              <p className="px-2 text-xs font-medium text-on-surface">Cập nhật Lead đã chọn</p>
              <label className="block space-y-1 px-2 text-xs text-on-surface-variant"><span>Trạng thái chốt</span>
              <StyledSelect ariaLabel="Trạng thái chốt hàng loạt" placeholder="Trạng thái chốt"
                value={bulkStatus} options={bulkStatusOptions} onChange={setBulkStatus} disabled={!canSelectRows}
                className="h-9 w-full" appearance="erp" /></label>
              <label className="block space-y-1 px-2 text-xs text-on-surface-variant"><span>Tình trạng Bot</span>
              <StyledSelect ariaLabel="Tình trạng Bot hàng loạt" placeholder="Tình trạng Bot"
                value={bulkCollectionStatus} options={bulkCollectionOptions} onChange={setBulkCollectionStatus}
                disabled={!canSelectRows} className="h-9 w-full" appearance="erp" /></label>
              <button type="button" className={leadActionItemClass} disabled={!canSelectRows || (!bulkStatus && !bulkCollectionStatus)}
                onClick={() => void applyBulkAction({
                  action: "update",
                  ...(bulkStatus ? { status: bulkStatus as ExtendedLeadCard["status"] } : {}),
                  ...(bulkCollectionStatus ? { collectionStatus: bulkCollectionStatus as LeadCollectionStatus } : {}),
                })}>
                {bulkBusy && !deleteBatch ? "Đang cập nhật…" : "Áp dụng"}
              </button>
            </>
          )}
          <button type="button" className={leadActionItemClass} disabled={!canSelectRows || exporting}
            onClick={() => { close(); void handleExport(selectedRows); }}>
            <Download aria-hidden="true" className="size-3.5" /> Xuất Excel đã chọn
          </button>
          {canManageLeads && (
            <button type="button" aria-haspopup="dialog" disabled={!canSelectRows}
              className={leadDangerActionClass}
              onClick={() => { close(); setBulkError(""); setBulkDelete({ query: pageQuery, ids: selectedRows.map(lead => lead.id) }); }}>
              <Trash2 aria-hidden="true" className="size-3.5" /> Xóa đã chọn
            </button>
          )}
          </div>}</LeadActionMenu>
          <button type="button" className={secondaryBtnClass} disabled={bulkBusy}
            onClick={() => { setSelection(null); setBulkError(""); }}>Bỏ chọn</button>
          {bulkError && !deleteBatch && <p role="alert" className="w-full px-1 text-xs text-error">{bulkError}</p>}
        </div>
      )}

      {/* Worksheet Tabs & Spreadsheet Grid */}
      <div className="flex flex-col rounded-2xl border border-outline-variant bg-surface-container-lowest shadow-2xs sm:min-h-0 sm:flex-1">
        {error && (
          <div role="alert" className="flex shrink-0 items-center justify-between gap-2 border-b border-error/30 bg-error-container px-4 py-2.5 text-xs text-on-error-container">
            <div className="flex items-center gap-2">
              <AlertCircle aria-hidden="true" className="size-4 shrink-0" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={() => void loadLeads()}
              className="rounded border border-current px-2.5 py-1 text-xs font-medium hover:opacity-80"
            >
              Thử lại
            </button>
          </div>
        )}

        {(scrollState.canLeft || scrollState.canRight || accounts.length > 0) && (
          <div className="flex flex-wrap shrink-0 items-center justify-between gap-2 border-b border-outline-variant bg-surface-container-low/50 px-3 py-1.5 text-xs text-on-surface-variant">
            {accounts.length > 0 && (
              <div ref={pageFilterRef} className="relative">
                <button
                  type="button"
                  aria-label="Lọc Lead theo Page"
                  aria-haspopup="listbox"
                  aria-expanded={pageFilterOpen}
                  onClick={() => setPageFilterOpen(open => !open)}
                  className={cn(
                    "inline-flex h-8 max-w-64 cursor-pointer items-center justify-between gap-2 rounded-lg border bg-surface-container-lowest px-2.5 text-xs font-medium text-on-surface transition-colors hover:bg-surface-container-low focus-visible:border-primary focus-visible:outline-none",
                    selectedAccountKeys.length > 0 ? "border-primary text-primary" : "border-outline-variant",
                  )}
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    {selectedAccountScopes.length === 1 ? (
                      <>
                        <SocialPlatformIcon platform={selectedAccountScopes[0].platform} className="size-4 shrink-0" />
                        <span className="truncate">
                          {accounts.find(a => a.platform === selectedAccountScopes[0].platform && a.accountId === selectedAccountScopes[0].accountId)?.displayName || "1 Page"}
                        </span>
                      </>
                    ) : selectedAccountScopes.length > 1 ? (
                      <>
                        <Table2 aria-hidden="true" className="size-4 shrink-0 text-primary" />
                        <span className="truncate tabular-nums">Đã chọn {selectedAccountScopes.length} Page</span>
                      </>
                    ) : (
                      <>
                        <Table2 aria-hidden="true" className="size-4 shrink-0 text-primary" />
                        <span className="truncate">Tất cả Lead</span>
                      </>
                    )}
                  </span>
                  <ChevronDown aria-hidden="true" className={cn("size-3.5 shrink-0 text-on-surface-variant transition-transform", pageFilterOpen && "rotate-180")} />
                </button>

                {pageFilterOpen && (
                  <div
                    role="listbox"
                    aria-label="Lọc theo Page"
                    aria-multiselectable="true"
                    className="absolute left-0 top-full z-40 mt-1 w-72 max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-outline-variant bg-surface-container-lowest py-1 shadow-md"
                  >
                    <div
                      role="option"
                      aria-selected={selectedAccountKeys.length === 0}
                      tabIndex={0}
                      onClick={() => {
                        setMultiAccountKeys([]);
                        onSelectAccountScope?.("all");
                      }}
                      onKeyDown={e => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setMultiAccountKeys([]);
                          onSelectAccountScope?.("all");
                        }
                      }}
                      className={cn(
                        "flex cursor-pointer items-center gap-2.5 px-3 py-2 text-xs transition-colors hover:bg-primary/5",
                        selectedAccountKeys.length === 0 ? "bg-primary/10 font-medium text-primary" : "text-on-surface",
                      )}
                    >
                      <input
                        type="checkbox"
                        tabIndex={-1}
                        readOnly
                        checked={selectedAccountKeys.length === 0}
                        className="pointer-events-none size-3.5 shrink-0 accent-primary"
                      />
                      <Table2 aria-hidden="true" className="size-4 shrink-0 text-primary" />
                      <span className="min-w-0 flex-1 truncate">Tất cả Lead</span>
                    </div>

                    <div className="my-1 border-t border-outline-variant" />

                    <div className="max-h-60 overflow-y-auto">
                      {accounts.map(acc => {
                        const key = `${acc.platform}:${acc.accountId}`;
                        const checked = selectedAccountKeys.includes(key);
                        return (
                          <div
                            key={key}
                            role="option"
                            aria-selected={checked}
                            tabIndex={0}
                            onClick={() => toggleAccountFilterKey(key)}
                            onKeyDown={e => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                toggleAccountFilterKey(key);
                              }
                            }}
                            className={cn(
                              "flex cursor-pointer items-center gap-2.5 px-3 py-2 text-xs transition-colors hover:bg-primary/5",
                              checked ? "bg-primary/10 font-medium text-primary" : "text-on-surface",
                            )}
                          >
                            <input
                              type="checkbox"
                              tabIndex={-1}
                              readOnly
                              checked={checked}
                              className="pointer-events-none size-3.5 shrink-0 accent-primary"
                            />
                            <SocialPlatformIcon platform={acc.platform} className="size-4 shrink-0" />
                            <span className="min-w-0 flex-1 truncate">{acc.displayName}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
            <div className="ml-auto flex min-w-0 items-center justify-end gap-2">
              {customFieldsEnabled && accounts.length > 0 && <button
                type="button"
                onClick={() => setBuilderState({ open: true, addColumn: true, accountKey: columnBuilderAccountKey })}
                className="mr-1 inline-flex min-h-7 items-center gap-1 rounded-lg border border-primary/35 bg-primary/10 px-2.5 text-xs font-medium text-primary hover:bg-primary/15 focus-visible:outline-1 focus-visible:outline-primary"
              >
                <Plus aria-hidden="true" className="size-3.5" />
                Thêm thông tin cần hỏi
              </button>}
              {(scrollState.canLeft || scrollState.canRight) && <span className="min-w-0 max-w-[40vw] truncate tabular-nums" title={`Đang bật ${visibleColumns.length} cột · Kéo thanh cuộn hoặc bấm mũi tên để xem toàn bộ cột`}>
                Đang bật <strong className="font-medium text-on-surface">{visibleColumns.length}</strong> cột · Kéo thanh cuộn hoặc bấm mũi tên để xem toàn bộ cột
              </span>}
              {(scrollState.canLeft || scrollState.canRight) && <>
              <button
                type="button"
                disabled={!scrollState.canLeft}
                onClick={() => scrollGridBy(-260)}
                aria-label="Cuộn bảng sang trái"
                className="inline-flex size-7 items-center justify-center rounded-lg border border-outline-variant bg-surface-container-lowest text-on-surface hover:bg-surface-container-low focus-visible:outline-1 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ChevronLeft aria-hidden="true" className="size-3.5" />
              </button>
              <button
                type="button"
                disabled={!scrollState.canRight}
                onClick={() => scrollGridBy(260)}
                aria-label="Cuộn bảng sang phải"
                className="inline-flex size-7 items-center justify-center rounded-lg border border-outline-variant bg-surface-container-lowest text-on-surface hover:bg-surface-container-low focus-visible:outline-1 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ChevronRight aria-hidden="true" className="size-3.5" />
              </button>
              </>}
            </div>
          </div>
        )}

        {/* Spreadsheet Grid */}
        <div
          ref={gridContainerRef}
          onScroll={event => {
            syncGridScrollState();
            const grid = event.currentTarget;
            if (showAll && renderLimit < leads.length && grid.scrollTop + grid.clientHeight >= grid.scrollHeight - 100) {
              setRenderLimit(limit => limit + 100);
            }
          }}
          className={cn(
            "visible-scrollbar relative overflow-auto scroll-pl-12 scroll-pr-24 sm:scroll-pl-24 bg-surface-container-lowest",
            leads.length > 0 ? "max-h-96 sm:max-h-none sm:min-h-0 sm:flex-1" : "shrink-0",
          )}
        >
          <table className="w-max min-w-full border-separate border-spacing-0 text-left text-sm text-on-surface">
            <thead className="sticky top-0 z-20 bg-surface-container-low text-xs font-medium text-on-surface-variant">
              <tr>
                <th
                  scope="col"
                  style={{ width: 48, minWidth: 48, maxWidth: 48 }}
                  className="sticky left-0 z-30 w-12 border-b border-r border-outline-variant bg-surface-container-low text-center"
                >
                  <label className={checkboxLabelClass}>
                    <input type="checkbox" aria-label="Chọn tất cả Lead trên trang này" className={selectionCheckboxClass}
                      checked={allRowsSelected} disabled={!canSelectRows || leads.length === 0}
                      ref={input => { if (input) input.indeterminate = selectedCount > 0 && !allRowsSelected; }}
                      onChange={() => toggleRowSelection()} />
                  </label>
                </th>
                <th
                  scope="col"
                  style={{ width: 48, minWidth: 48, maxWidth: 48 }}
                  className="w-12 border-b border-r border-outline-variant bg-surface-container-low px-2 py-2.5 text-center font-medium tabular-nums sm:sticky sm:left-12 sm:z-30"
                >
                  #
                </th>

                {visibleColumns.map((col, colIdx) => {
                  const width = getColumnWidth(col);
                  const isStickyFirst = colIdx === 0;
                  const sortKey = col.sortKey || getSystemSortKey(col.key);
                  const isSorted = Boolean(sortKey && activeSortField === sortKey);
                  return (
                    <th
                      key={col.key}
                      data-contract-column={col.key === LEGAL_CONTRACT_COLUMN_KEY || undefined}
                      scope="col"
                      style={{ width, minWidth: width }}
                      className={cn(
                        "group/col relative select-none border-b border-r border-outline-variant bg-surface-container-low px-2.5 py-2 text-left font-medium",
                        isStickyFirst && "sm:sticky sm:left-24 sm:z-30 sm:shadow-xs",
                      )}
                    >
                      <div className="flex items-center gap-1.5 whitespace-nowrap">
                        <FieldTypeIcon type={col.type} />
                        {sortKey ? (
                          <button
                            type="button"
                            onClick={() => toggleSort(col)}
                            className="inline-flex min-w-0 flex-1 items-center gap-1 text-left font-medium text-on-surface hover:text-primary focus-visible:outline-1 focus-visible:outline-primary"
                          >
                            <span className="truncate" title={col.label}>{col.label}</span>
                            {isSorted ? (
                              activeSortDir === "asc"
                                ? <ArrowUp aria-hidden="true" className="size-3 shrink-0 text-primary" />
                                : <ArrowDown aria-hidden="true" className="size-3 shrink-0 text-primary" />
                            ) : (
                              <ArrowUpDown aria-hidden="true" className="size-3 shrink-0 opacity-45" />
                            )}
                          </button>
                        ) : (
                          <span className="min-w-0 flex-1 truncate font-medium text-on-surface" title={col.label}>
                            {col.label}
                          </span>
                        )}

                        {col.kind === "intake" && col.answerKey && (
                          <div className="flex shrink-0 items-center gap-0.5">
                            <button
                              type="button"
                              aria-label={`Sửa cột ${col.label}`}
                              title={`Sửa cột ${col.label}`}
                              onClick={() => openQuickEditColumnModal(col)}
                              className="inline-flex size-5 items-center justify-center rounded text-on-surface-variant opacity-70 hover:bg-surface-container hover:text-primary hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-1 focus-visible:outline-primary"
                            >
                              <Pencil aria-hidden="true" className="size-3" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Xóa cột ${col.label}`}
                              title={`Xóa cột ${col.label}`}
                              onClick={() => setDeleteColumnTarget(col)}
                              className="inline-flex size-5 items-center justify-center rounded text-on-surface-variant opacity-70 hover:bg-error-container hover:text-error hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-1 focus-visible:outline-primary"
                            >
                              <Trash2 aria-hidden="true" className="size-3" />
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Accessible Column Resize Handle */}
                      <div
                        role="separator"
                        tabIndex={0}
                        aria-orientation="vertical"
                        aria-label={`Đổi độ rộng cột ${col.label}`}
                        aria-valuemin={MIN_COL_WIDTH}
                        aria-valuemax={MAX_COL_WIDTH}
                        aria-valuenow={width}
                        onMouseDown={(event) => startResize(event, col)}
                        onKeyDown={(event) => {
                          if (event.key === "ArrowLeft") { event.preventDefault(); nudgeColumnWidth(col, -16); }
                          if (event.key === "ArrowRight") { event.preventDefault(); nudgeColumnWidth(col, 16); }
                        }}
                        className="absolute right-0 top-0 bottom-0 w-2 cursor-col-resize hover:bg-primary/40 focus-visible:bg-primary/60 focus-visible:outline-none"
                      />
                    </th>
                  );
                })}

                {customFieldsEnabled && <th scope="col" className="min-w-28 border-b border-r border-outline-variant bg-surface-container-low px-2.5 py-2 text-left font-medium">
                  <button
                    type="button"
                    onClick={openQuickAddColumnModal}
                    className="inline-flex min-h-7 items-center gap-1 whitespace-nowrap rounded-lg px-2.5 text-xs font-medium text-primary hover:bg-primary/10 focus-visible:outline-1 focus-visible:outline-primary"
                  >
                    <Plus aria-hidden="true" className="size-3.5" />
                    Thêm cột
                  </button>
                </th>}

                <th
                  scope="col"
                  style={{ width: 96, minWidth: 96, maxWidth: 96 }}
                  className="sticky right-0 z-30 w-24 whitespace-nowrap border-b border-l border-outline-variant bg-surface-container-low px-2.5 py-2 text-center font-medium"
                >
                  Thao tác
                </th>
              </tr>
            </thead>

            {leads.length > 0 && (
              <tbody className="text-sm font-normal">
                {renderedLeads.map((lead, rowIndex) => {
                  const rowNumber = (page - 1) * pageSize + rowIndex + 1;
                  const syncedModule = lead.moduleSync?.targetModule ?? getCompletedLeadModule(lead.customerTransfer);
                  return (
                    <tr key={lead.id} className="group/row transition-colors hover:bg-surface-container-low/65">
                      <td style={{ width: 48, minWidth: 48, maxWidth: 48 }}
                        className="sticky left-0 z-10 w-12 border-b border-r border-outline-variant bg-surface-container-lowest px-1 py-1 text-center group-hover/row:bg-surface-container-low">
                        <label className={checkboxLabelClass}>
                          <input type="checkbox" aria-label={`Chọn ${lead.customerName}, dòng ${rowNumber}`} className={selectionCheckboxClass}
                            checked={visibleSelection.has(lead.id)} disabled={!canSelectRows} onChange={() => toggleRowSelection(lead.id)} />
                        </label>
                      </td>
                      <td style={{ width: 48, minWidth: 48, maxWidth: 48 }} className="w-12 border-b border-r border-outline-variant bg-surface-container-lowest px-1 py-1 text-center text-xs tabular-nums text-on-surface-variant group-hover/row:bg-surface-container-low sm:sticky sm:left-12 sm:z-10">
                        <button
                          type="button"
                          onClick={() => setDetailLead(lead)}
                          aria-label={`Mở chi tiết Lead ${lead.customerName}`}
                          title="Mở bảng chi tiết Lead"
                          className="inline-flex size-8 items-center justify-center rounded-md hover:bg-primary/10 hover:text-primary focus-visible:outline-1 focus-visible:outline-primary"
                        >
                          <span className="group-hover/row:hidden">{rowNumber}</span>
                          <PanelRightOpen aria-hidden="true" className="hidden size-3.5 group-hover/row:block" />
                        </button>
                      </td>

                      {visibleColumns.map((col, colIndex) => {
                        const width = getColumnWidth(col);
                        const isStickyFirst = colIndex === 0;
                        const cellStyle = { width, minWidth: width };
                        const cellId = `${rowIndex}:${colIndex}`;
                        const isSelected = activeCell?.row === rowIndex && activeCell?.col === colIndex;

                        if (col.key === "sourceChannel") {
                          const platform = lead.sourcePlatform as LeadSocialPlatform | undefined;
                          const matchedAccount = platform && lead.sourceAccountId
                            ? accounts.find(acc => acc.platform === platform && acc.accountId === lead.sourceAccountId)
                            : null;
                          return (
                            <td key={col.key} style={cellStyle} className="border-b border-r border-outline-variant px-2.5 py-1.5 align-middle">
                              {platform ? (
                                <div className="flex min-w-0 items-center gap-1.5 text-xs text-on-surface">
                                  <SocialPlatformIcon platform={platform} className="size-3.5 shrink-0" />
                                  <span className="truncate">
                                    {matchedAccount?.displayName || lead.sourceAccountId || PLATFORM_LABELS[platform]}
                                  </span>
                                </div>
                              ) : (
                                <span className="text-xs text-on-surface-variant">{lead.excelImportSource ? "Excel" : "Thủ công"}</span>
                              )}
                            </td>
                          );
                        }

                        if (col.key === LEGAL_CONTRACT_COLUMN_KEY) {
                          const contract = lead.legalContract?.branchId === branchId ? lead.legalContract : undefined;
                          const label = !branchId ? "Chọn chi nhánh" : contract ? contractCellLabel(contract) : canManageLeads ? "Tạo hợp đồng" : "Chưa có hợp đồng";
                          return <td key={col.key} style={cellStyle} className="border-b border-r border-outline-variant px-2 py-1 align-middle text-xs">
                            <button type="button" aria-haspopup="dialog" data-sheet-cell={cellId}
                              aria-label={`${label} · ${lead.customerName}`} title={label}
                              disabled={!branchId || (!contract && !canManageLeads)}
                              className={cn(secondaryBtnClass, "max-w-full disabled:cursor-not-allowed disabled:opacity-60")}
                              onClick={() => setContractLead(lead)}>
                              <span className="truncate tabular-nums">{label}</span>
                            </button>
                          </td>;
                        }
                        if (col.key === ZALO_UID_COLUMN_KEY) {
                          const identity = lead.zaloIdentity;
                          return (
                            <td key={col.key} style={cellStyle} className="border-b border-r border-outline-variant px-2.5 py-1.5 align-middle text-xs tabular-nums">
                              {identity && <>
                                <span className="block break-all">UID {identity.uid}</span>
                                <span className="block break-all text-on-surface-variant">OA {identity.oaId}</span>
                              </>}
                            </td>
                          );
                        }

                        if (col.key === "collectionStatus") {
                          return (
                            <td key={col.key} style={cellStyle} className="border-b border-r border-outline-variant px-1.5 py-1 align-middle">
                              <StyledSelect
                                ariaLabel={`Tình trạng thu thập của ${lead.customerName}`}
                                value={lead.collectionStatus || ""}
                                options={collectionRowOptions}
                                onChange={(nextVal) => {
                                  if (!nextVal) return;
                                  void handleSelectEnumUpdate(lead, { collectionStatus: nextVal as LeadCollectionStatus });
                                }}
                                className="h-8 rounded-lg px-2 text-xs"
                              />
                            </td>
                          );
                        }

                        if (col.key === "status") {
                          return (
                            <td key={col.key} style={cellStyle} className="border-b border-r border-outline-variant px-1.5 py-1 align-middle">
                              <StyledSelect
                                ariaLabel={`Trạng thái xử lý của ${lead.customerName}`}
                                value={lead.status}
                                options={statusRowOptions}
                                onChange={(nextVal) => {
                                  void handleSelectEnumUpdate(lead, { status: nextVal as ExtendedLeadCard["status"] });
                                }}
                                className="h-8 rounded-lg px-2 text-xs"
                              />
                            </td>
                          );
                        }

                        if (col.key === "createdAt") {
                          const display = formatLeadCreatedAt(lead.createdAt);
                          const created = lead.createdAt instanceof Date ? lead.createdAt : new Date(lead.createdAt!);
                          return <td key={col.key} style={cellStyle} className="border-b border-r border-outline-variant px-2.5 py-1.5 align-middle text-xs tabular-nums text-on-surface-variant">
                            <time dateTime={display ? created.toISOString() : undefined}>{display || "Chưa có ngày tạo"}</time>
                          </td>;
                        }
                        if (col.key === "updatedAt") {
                          return (
                            <td key={col.key} style={cellStyle} className="border-b border-r border-outline-variant px-2.5 py-1.5 align-middle text-xs tabular-nums text-on-surface-variant">
                              <span className="block truncate">{lead.lastInteractionTime || "—"}</span>
                            </td>
                          );
                        }

                        const intakeApplicable = col.kind !== "intake" || companyWideApplied || !col.accountId || activeChannel !== "all" || leadHasIntakeField(lead, col);
                        const cellValue = readCellValue(lead, col, companyWideApplied);

                        return (
                          <td
                            key={col.key}
                            style={cellStyle}
                            className={cn(
                              "border-b border-r border-outline-variant p-0 align-middle",
                              isStickyFirst && "sm:sticky sm:left-24 sm:z-10 bg-surface-container-lowest sm:shadow-xs group-hover/row:bg-surface-container-low",
                              !intakeApplicable && "bg-surface-container-low/40",
                            )}
                          >
                            {intakeApplicable ? (
                              <LeadSheetCell
                                cellId={cellId}
                                label={col.label}
                                value={cellValue}
                                type={col.type}
                                options={col.options}
                                editable={col.editable}
                                isSelected={isSelected}
                                onSelect={() => setActiveCell({ row: rowIndex, col: colIndex })}
                                onNavigate={(direction) => navigateCell(rowIndex, colIndex, direction)}
                                onSave={(next) => saveCell(lead, col, next)}
                              />
                            ) : (
                              <div className="min-h-10 px-2.5 py-2 text-xs text-on-surface-variant/35" aria-hidden="true" />
                            )}
                          </td>
                        );
                      })}

                      {customFieldsEnabled && <td className="border-b border-r border-outline-variant bg-surface-container-low/25 px-2 py-1 align-middle" />}

                      <td
                        style={{ width: 96, minWidth: 96, maxWidth: 96 }}
                        className="sticky right-0 z-10 w-24 border-b border-l border-outline-variant bg-surface-container-lowest px-2 py-2 align-middle text-center group-hover/row:bg-surface-container-low"
                      >
                        <div className="flex items-center justify-center">
                          <LeadActionMenu label="Thao tác" ariaLabel={`Thao tác cho ${lead.customerName}`} iconOnly>{close => <>
                          <button
                            type="button"
                            onClick={() => { close(); setDetailLead(lead); }}
                            className={leadActionItemClass}
                          >
                            <PanelRightOpen aria-hidden="true" className="size-3.5" /> Xem chi tiết
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(syncedModule)}
                            onClick={() => { close(); setSyncLead(lead); }}
                            className={leadActionItemClass}
                          >
                            <ArrowRightLeft aria-hidden="true" className="size-3.5" />
                            {syncedModule ? "Đã đồng bộ khách hàng" : "Đồng bộ khách hàng"}
                          </button>
                          {(lead.sourceConversationId || lead.telecomConversationId) && (
                            <button
                              type="button"
                              aria-label={`Mở hội thoại với ${lead.customerName}`}
                              title="Mở hội thoại Omni-Inbox"
                              onClick={() => { close(); openLeadConversation(lead); }}
                              className={leadActionItemClass}
                            >
                              <MessageCircle aria-hidden="true" className="size-3.5" /> Mở hội thoại
                            </button>
                          )}
                          <button
                            type="button"
                            aria-label={`Xóa ${lead.customerName}`}
                            title="Xóa Lead"
                            onClick={() => { close(); setDeleteTarget(lead); }}
                            className={leadDangerActionClass}
                          >
                            <Trash2 aria-hidden="true" className="size-3.5" /> Xóa Lead
                          </button>
                          </>}</LeadActionMenu>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {showAll && renderedLeads.length < leads.length && <tr><td colSpan={visibleColumns.length + (customFieldsEnabled ? 3 : 2)}>
                  <button type="button" className={secondaryBtnClass} onClick={() => setRenderLimit(limit => limit + 100)}>Hiển thị thêm Lead</button>
                </td></tr>}
              </tbody>
            )}
          </table>
        </div>

        {loading && leads.length === 0 ? (
          <div className="bg-surface-container-lowest px-4 py-12 text-center text-sm text-on-surface-variant sm:flex sm:flex-1 sm:items-center sm:justify-center">
            <div className="inline-flex items-center gap-2">
              <Loader2 aria-hidden="true" className="size-4 animate-spin text-primary" />
              <span>Đang tải dữ liệu Lead Sheet…</span>
            </div>
          </div>
        ) : leads.length === 0 ? (
          <div className="bg-surface-container-lowest px-6 py-10 text-center sm:flex sm:flex-1 sm:items-center sm:justify-center">
            <div className="mx-auto flex max-w-sm flex-col items-center gap-2 text-pretty">
              <HrEmptyIllustration kind={hasActiveFilters ? "search" : "task"} />
              <h4 className="text-sm font-semibold text-on-surface text-balance">
                {hasActiveFilters ? "Không tìm thấy Lead phù hợp" : "Chưa có dữ liệu Lead"}
              </h4>
              <p className="text-xs text-on-surface-variant text-pretty">
                {hasActiveFilters
                  ? "Thử thay đổi bộ lọc hoặc đặt lại để xem toàn bộ danh sách."
                  : "Dữ liệu khách từ Chatbot hoặc Lead bạn tạo qua + Thêm Lead sẽ hiển thị tại đây."}
              </p>
              <button
                type="button"
                onClick={() => (hasActiveFilters ? handleResetAllFilters() : onCreateLead(visibleColumns))}
                className="mt-1 inline-flex min-h-8 items-center gap-1.5 rounded-xl border border-primary/30 bg-primary/10 px-3 text-xs font-medium text-primary hover:bg-primary hover:text-on-primary focus-visible:outline-1 focus-visible:outline-primary"
              >
                {hasActiveFilters ? "Đặt lại bộ lọc" : "Tạo Lead mới"}
              </button>
            </div>
          </div>
        ) : null}

        {/* Pagination */}
        {totalItems > 0 && (
          <TablePagination
            className="shrink-0"
            appearance="erp"
            currentPage={page}
            totalPages={totalPages}
            pageSize={showAll ? Math.max(1000, totalItems) : pageSize}
            totalItems={totalItems}
            itemLabel="Lead"
            pageSizeOptions={[25, 50, 100]}
            onPageChange={setPage}
            onPageSizeChange={(nextSize) => {
              selectAllQuery.current = "";
              setPageSize(nextSize >= 1000 ? 0 : nextSize);
              setPage(1);
            }}
          />
        )}
      </div>

      {/* Simple Quick Add / Edit Column Modal using standard ErpModal + StyledSelect */}
      <ErpModal
        isOpen={customFieldsEnabled && quickColModalOpen}
        title={
          editingQuickCol
            ? `Sửa cột "${editingQuickCol.label}"`
            : companyWideApplied
              ? "Thêm cột chung cho mọi Page/OA"
              : activeAccount
                ? `Thêm cột mới (${activeAccount.displayName})`
                : "Thêm cột mới vào Lead Sheet"
        }
        maxWidth="max-w-sm"
        closeDisabled={quickColBusy}
        onClose={() => {
          if (!quickColBusy) {
            setQuickColModalOpen(false);
            setEditingQuickCol(null);
          }
        }}
      >
        <form onSubmit={(event) => void handleQuickAddColumn(event)} className="space-y-3">
          <div className="space-y-1">
            <label htmlFor="quick-col-label" className="block text-xs text-on-surface-variant">
              {editingQuickCol ? "Tên cột" : "Tên cột mới"}
            </label>
            <input
              id="quick-col-label"
              autoFocus
              value={quickColLabel}
              disabled={quickColBusy}
              onChange={(event) => setQuickColLabel(event.target.value)}
              placeholder="VD: Ngày sinh, Nguồn khách, Ngân sách…"
              className={fieldInputClass}
            />
          </div>
          <div className="space-y-1">
            <span className="block text-xs text-on-surface-variant">Kiểu dữ liệu</span>
            <StyledSelect
              ariaLabel="Kiểu dữ liệu"
              value={quickColType}
              disabled={quickColBusy}
              options={editingQuickCol ? fieldTypeSelectOptions.filter(option => option.value !== LEGAL_CONTRACT_COLUMN_KEY) : fieldTypeSelectOptions}
              onChange={(next) => {
                setQuickColType(next as typeof quickColType);
                setQuickColError("");
                if (next === LEGAL_CONTRACT_COLUMN_KEY && !quickColLabel.trim()) setQuickColLabel(layoutPrefs.contractLabel || "Hợp đồng");
              }}
              className="h-9 rounded-xl"
            />
          </div>
          {(quickColType === "single_select" || quickColType === "multi_select") && (
            <div className="space-y-1">
              <label htmlFor="quick-col-options" className="block text-xs text-on-surface-variant">
                Các lựa chọn (ngăn cách dấu phẩy)
              </label>
              <input
                id="quick-col-options"
                value={quickColOptions}
                disabled={quickColBusy}
                onChange={(event) => setQuickColOptions(event.target.value)}
                className={fieldInputClass}
              />
            </div>
          )}
          {quickColType === LEGAL_CONTRACT_COLUMN_KEY ? (
            <p className="text-pretty text-xs text-on-surface-variant">
              {contractVisible ? "Cột hợp đồng đã hiển thị. Bạn có thể đổi tên cột." : "Mở hợp đồng của từng Lead tại chi nhánh đang chọn. Ẩn cột vẫn giữ nguyên hợp đồng."}
            </p>
          ) : <label className="flex cursor-pointer items-center gap-2 text-xs text-on-surface">
            <input
              type="checkbox"
              checked={quickColRequired}
              disabled={quickColBusy}
              onChange={(event) => setQuickColRequired(event.target.checked)}
              className="size-4 accent-primary"
            />
            <span>Chatbot chủ động hỏi trường này</span>
          </label>}
          {quickColError && (
            <p role="alert" className="rounded-xl border border-error/30 bg-error-container px-3 py-2 text-xs text-on-error-container">
              {quickColError}
            </p>
          )}
          <div className="flex items-center justify-between gap-2 border-t border-outline-variant pt-3">
            <button
              type="button"
              onClick={() => {
                setQuickColModalOpen(false);
                setBuilderState({ open: true, addColumn: false, accountKey: columnBuilderAccountKey });
              }}
              className="text-xs text-primary hover:underline focus-visible:outline-1 focus-visible:outline-primary"
            >
              Cấu hình nhiều cột…
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={quickColBusy}
                onClick={() => {
                  setQuickColModalOpen(false);
                  setEditingQuickCol(null);
                }}
                className={secondaryBtnClass}
              >
                Hủy
              </button>
              <button type="submit" disabled={quickColBusy || !quickColLabel.trim()} className={primaryCreateButtonClass}>
                {quickColBusy && <Loader2 aria-hidden="true" className="size-3.5 animate-spin" />}
                {editingQuickCol ? "Lưu thay đổi" : quickColType === LEGAL_CONTRACT_COLUMN_KEY && contractVisible ? "Cập nhật cột" : "Thêm cột"}
              </button>
            </div>
          </div>
        </form>
      </ErpModal>

      {/* Confirm Column Deletion */}
      <ConfirmDialog
        isOpen={Boolean(deleteColumnTarget)}
        title="Xóa cột khỏi Lead Sheet?"
        description={
          deleteColumnTarget
            ? companyWideApplied
              ? `Gỡ cột "${deleteColumnTarget.label}" khỏi bộ trường chung của mọi Page/OA.${companyProfile?.fields.length === 1 ? " Các Page/OA sẽ dùng lại bộ trường riêng sau khi gỡ cột cuối này." : ""}`
              : `Cột "${deleteColumnTarget.label}" sẽ được gỡ khỏi cấu hình Lead Sheet và Chatbot ngừng hỏi trường này.`
            : ""
        }
        appearance="erp"
        tone="danger"
        confirmLabel="Xóa cột"
        isSubmitting={deletingColumn}
        onClose={() => {
          if (!deletingColumn) setDeleteColumnTarget(null);
        }}
        onConfirm={() => void handleConfirmDeleteColumn()}
      />

      {/* Column & Chatbot Question Builder Modal */}
      <LeadIntakeBuilderModal
        isOpen={customFieldsEnabled && builderState.open}
        accounts={accounts}
        initialAccountKey={builderState.accountKey ?? builderInitialAccountKey}
        initialAddColumn={builderState.addColumn}
        sheetScope={effectiveScopeKey}
        onContractApplied={scope => {
          const prefs = loadSheetLayout(scope);
          setLayoutPrefsByScope(current => ({ ...current, [scope]: prefs }));
          revealContractColumn();
        }}
        focusFieldKey={builderState.focusFieldKey}
        onClose={() => setBuilderState({ open: false, addColumn: false })}
        onSaved={(savedAccount, appliesToAll) => {
          if (savedAccount) {
            toast.success(`Đã áp dụng cấu hình Lead cho ${savedAccount.displayName}.`);
            onSelectAccountScope?.(savedAccount.platform, savedAccount.accountId);
          } else {
            toast.success(appliesToAll ? "Đã áp dụng bộ trường Lead cho mọi Page/OA." : "Đã áp dụng cấu hình Lead mặc định.");
          }
          void loadProfiles().then((activeProfiles) => {
            if (!activeProfiles) return;
            const targetProfile = savedAccount
              ? activeProfiles.find((p) => p.platform === savedAccount.platform && p.accountId === savedAccount.accountId)
              : activeProfiles.find((p) => !p.platform && !p.accountId);
            const savedFieldKeys = (targetProfile?.fields || []).map((field) => field.key);
            if (savedFieldKeys.length > 0) {
              setPendingAppliedFieldKeys(savedFieldKeys);
            }
          });
          void loadLeads();
        }}
      />

      {/* Side Drawer for Full Lead Editing */}
      {importOpen && canManageLeads && <LeadExcelImportModal companyCode={companyCode} accounts={accounts}
        initialScope={importScope} onClose={() => {
        setImportOpen(false);
        requestAnimationFrame(() => importReturnFocus.current?.focus());
      }}
        onImported={() => { onSelectAccountScope?.("all"); setPage(1); void loadLeads(); }} />}
      {contractLead && <LeadLegalContract key={branchId} lead={contractLead} branchId={branchId}
        inputClass={fieldInputClass} buttonClass={secondaryBtnClass} onDismiss={() => setContractLead(null)} />}
      <LeadDetailDrawer
        branchId={branchId}
        onSendZalo={canManageLeads && onSendZalo ? lead => { setDetailLead(null); onSendZalo([lead.id], false, lead.zaloIdentity?.oaId || (lead.sourcePlatform === "zalo" ? lead.sourceAccountId : undefined), [lead]); } : undefined}
        onZaloHistory={onSendZalo ? lead => { setDetailLead(null); onSendZalo([lead.id], true, lead.zaloIdentity?.oaId); } : undefined}
        lead={leads.find(lead => lead.id === detailLead?.id) ?? detailLead}
        configuredFields={scopedProfile?.fields || []}
        sharedFields={companyWideApplied ? companyProfile?.fields : undefined}
        visibleColumnKeys={visibleColumns.map((col) => (col.kind === "intake" && col.answerKey ? col.answerKey : col.key))}
        onClose={closeDetailLead}
        onUpdated={(updated) => {
          setLeads(current => current.map(item => item.id === updated.id ? { ...updated, legalContract: item.legalContract } : item));
          toast.success("Đã lưu thay đổi Lead.");
        }}
        onSummaryUpdated={(leadId, chatSummary) => {
          setLeads(current => current.map(item => (item.id === leadId ? { ...item, chatSummary } : item)));
        }}
        onOpenChat={(lead) => {
          setDetailLead(null);
          openLeadConversation(lead);
        }}
        onOpenModuleSync={(lead) => {
          setDetailLead(null);
          setSyncLead(lead);
        }}
        onRequestDelete={(lead) => {
          setDeleteTarget(lead);
        }}
      />

      {bulkSyncLeads && <LeadBulkModuleSyncModal leads={bulkSyncLeads} companyCode={companyCode} branchId={branchId}
        onClose={() => setBulkSyncLeads(null)}
        onCompleted={(id, moduleSync) => setLeads(current => current.map(lead => lead.id === id ? { ...lead, moduleSync } : lead))} />}

      {/* Sync Lead to Education / Healthcare / Workers Module */}
      {syncLead && (
        <LeadModuleSyncModal
          key={syncLead.id}
          lead={syncLead}
          companyCode={companyCode}
          branchId={branchId}
          enabledModules={enabledModules}
          onClose={() => setSyncLead(null)}
          onCompleted={(moduleSync) => {
            setLeads(current => current.map(item => (item.id === syncLead.id ? { ...item, moduleSync } : item)));
            setSyncLead(null);
          }}
        />
      )}

      {/* Confirm Lead Deletion */}
      <ConfirmDialog
        isOpen={Boolean(deleteBatch)}
        title="Xóa các Lead đã chọn?"
        description={`${deleteBatch?.ids.length ?? 0} Lead đã chọn và dữ liệu thu thập của từng dòng sẽ bị xóa khỏi bảng Lead.`}
        appearance="erp"
        tone="danger"
        confirmLabel="Xóa các Lead đã chọn"
        isSubmitting={bulkBusy}
        error={bulkError}
        onClose={() => { if (!bulkBusy) { setBulkDelete(null); setBulkError(""); } }}
        onConfirm={() => { if (deleteBatch) void applyBulkAction({ action: "delete" }, deleteBatch.ids); }}
      />
      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        title="Xóa Lead khỏi bảng?"
        description={
          deleteTarget
            ? `Khách hàng "${deleteTarget.customerName}" và toàn bộ dữ liệu thu thập của dòng này sẽ bị xóa khỏi Lead Sheet.`
            : ""
        }
        appearance="erp"
        tone="danger"
        confirmLabel="Xóa Lead"
        isSubmitting={deleting}
        onClose={() => {
          if (!deleting) setDeleteTarget(null);
        }}
        onConfirm={() => void handleConfirmDelete()}
      />
    </div>
  );
};
