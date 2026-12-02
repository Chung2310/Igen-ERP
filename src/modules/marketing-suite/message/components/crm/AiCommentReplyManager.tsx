import { useEffect, useMemo, useState } from "react";
import { Bot, Check, Clock3, FileText, MessageSquareText, Upload, Zap } from "lucide-react";
import { toast } from "../../../../../pages/Toast";
import { useAuth } from "../../../shared/context/AuthContext";
import { getAccessToken } from "../../../shared/services/authService";
import { companyKnowledgeService } from "../../../knowledge/services/companyKnowledgeService";
import type { AIChatConfig } from "../../../shared/types/index";
import type { SocialIntegration } from "../../../shared/services/socialIntegrationService";
import { AI_REPLY_PRIMARY_MODEL } from "../../../../../../shared/marketing-suite/ai-reply-models";

type Industry = NonNullable<AIChatConfig["businessIndustry"]>;
type CareAccount = SocialIntegration & { _id: string; username: string };

interface AiCommentReplyManagerProps {
  facebookPages?: Array<{ _id: string; displayName: string; username: string; isMock?: boolean }>;
  selectedFacebookPageId?: string;
  setSelectedFacebookPageId?: (val: string) => void;
  tiktokAccounts?: Array<{ _id: string; displayName: string; username: string; isMock?: boolean }>;
  selectedTiktokAccountId?: string;
  setSelectedTiktokAccountId?: (val: string) => void;
  selectedZaloAccountId?: string;
  setSelectedZaloAccountId?: (val: string) => void;
  companySocialIntegrations?: SocialIntegration[];
}

const INDUSTRIES: Array<{ value: Industry; label: string }> = [
  { value: "general", label: "Ngành nghề khác" },
  { value: "retail", label: "Bán lẻ, thương mại" },
  { value: "food_beverage", label: "Ẩm thực, đồ uống" },
  { value: "beauty", label: "Làm đẹp, chăm sóc sức khỏe" },
  { value: "education", label: "Giáo dục, đào tạo" },
  { value: "real_estate", label: "Bất động sản" },
  { value: "services", label: "Dịch vụ" },
];

const DEFAULT_CONFIG: AIChatConfig = {
  enabled: false,
  chatReplyEnabled: true,
  commentReplyEnabled: false,
  imageReplyEnabled: true,
  humanReplyPauseMinutes: 30,
  autoClassify: true,
  autoCloseDeal: false,
  autoFeedback: false,
  replyDelay: 15,
  advancedInstructions: "",
  trainingKnowledge: "",
  customerServiceScript: "",
  customerServiceScriptFileName: "",
  model: AI_REPLY_PRIMARY_MODEL,
  autoFollowUpEnabled: false,
  followUpDelayHours: 2,
  businessIndustry: "general",
  scenarioDocumentId: "",
};

function normalizeConfig(value?: Record<string, unknown> | null): AIChatConfig {
  const raw = value || {};
  return {
    ...DEFAULT_CONFIG,
    ...raw,
    enabled: Boolean(raw.enabled),
    chatReplyEnabled: typeof raw.chatReplyEnabled === "boolean"
      ? raw.chatReplyEnabled
      : typeof raw.enabled === "boolean" ? raw.enabled : true,
    commentReplyEnabled: Boolean(raw.commentReplyEnabled),
    imageReplyEnabled: true,
    humanReplyPauseMinutes: Number(raw.humanReplyPauseMinutes) || 30,
    autoFollowUpEnabled: Boolean(raw.autoFollowUpEnabled),
    followUpDelayHours: Number(raw.followUpDelayHours) || 2,
    businessIndustry: INDUSTRIES.some((item) => item.value === raw.businessIndustry)
      ? raw.businessIndustry as Industry
      : "general",
    scenarioDocumentId: typeof raw.scenarioDocumentId === "string" ? raw.scenarioDocumentId : "",
  };
}

function delayParts(delayHours: number) {
  if (delayHours >= 168 && delayHours % 168 === 0) return { value: delayHours / 168, unit: "weeks" as const };
  if (delayHours >= 24 && delayHours % 24 === 0) return { value: delayHours / 24, unit: "days" as const };
  return { value: delayHours, unit: "hours" as const };
}

function channelScope(platform: SocialIntegration["platform"]) {
  return platform === "Facebook" ? "facebook" as const
    : platform === "TikTok" ? "tiktok" as const : "zalo" as const;
}

function integrationConfig(account?: SocialIntegration) {
  return normalizeConfig(account?.aiAutoReplyConfig);
}

export function AiCommentReplyManager({
  selectedFacebookPageId = "",
  setSelectedFacebookPageId = () => undefined,
  selectedTiktokAccountId = "",
  setSelectedTiktokAccountId = () => undefined,
  selectedZaloAccountId = "",
  setSelectedZaloAccountId = () => undefined,
  companySocialIntegrations = [],
}: AiCommentReplyManagerProps) {
  const { hasPermission } = useAuth();
  const canManageInbox = hasPermission("omni-inbox:manage");
  const accounts = useMemo(() => companySocialIntegrations.filter((item): item is CareAccount =>
    Boolean(item.isConnected && item._id && item.username && !item.isMock && !item._id.startsWith("company_"))), [companySocialIntegrations]);

  const initialAccount = useMemo(() => accounts.find((item) => item.username === selectedFacebookPageId)
    || accounts.find((item) => item.username === selectedTiktokAccountId)
    || accounts.find((item) => item.username === selectedZaloAccountId)
    || accounts[0], [accounts, selectedFacebookPageId, selectedTiktokAccountId, selectedZaloAccountId]);
  const [activeAccountId, setActiveAccountId] = useState("");
  const activeAccount = accounts.find((item) => item._id === activeAccountId) || initialAccount;
  const [targetAccountIds, setTargetAccountIds] = useState<string[]>([]);
  const [config, setConfig] = useState<AIChatConfig>(DEFAULT_CONFIG);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [followUpAmount, setFollowUpAmount] = useState(2);
  const [followUpUnit, setFollowUpUnit] = useState<"hours" | "days" | "weeks">("hours");

  useEffect(() => {
    if (!activeAccount) return;
    setActiveAccountId(activeAccount._id);
    setTargetAccountIds((current) => current.includes(activeAccount._id) ? current : [activeAccount._id]);
    if (activeAccount.platform === "Facebook") setSelectedFacebookPageId(activeAccount.username);
    if (activeAccount.platform === "TikTok") setSelectedTiktokAccountId(activeAccount.username);
    if (activeAccount.platform === "Zalo") setSelectedZaloAccountId(activeAccount.username);
  }, [activeAccount?._id]);

  useEffect(() => {
    if (!activeAccount?._id) {
      setConfig(DEFAULT_CONFIG);
      return;
    }
    let current = true;
    setLoading(true);
    const load = async () => {
      try {
        let stored = activeAccount.aiAutoReplyConfig;
        const response = await fetch(`/api/v1/omni-inbox/accounts/${activeAccount._id}`, {
          cache: "no-store",
          headers: { Authorization: `Bearer ${getAccessToken()}` },
        });
        const result = await response.json().catch(() => ({}));
        if (response.ok && result.data?.aiAutoReplyConfig) stored = result.data.aiAutoReplyConfig;
        const next = normalizeConfig(stored);
        if (!current) return;
        setConfig(next);
        const parts = delayParts(next.followUpDelayHours || 2);
        setFollowUpAmount(parts.value);
        setFollowUpUnit(parts.unit);
      } catch (error) {
        console.error("[AiCareSettings] Could not load account configuration:", error);
        if (current) setConfig(integrationConfig(activeAccount));
      } finally {
        if (current) setLoading(false);
      }
    };
    void load();
    return () => { current = false; };
  }, [activeAccount?._id]);

  const updateDelay = (amount: number, unit: "hours" | "days" | "weeks") => {
    const max = unit === "weeks" ? 12 : unit === "days" ? 84 : 2016;
    const min = unit === "hours" ? 0.5 : 1;
    const safeAmount = Math.min(max, Math.max(min, amount));
    setFollowUpAmount(safeAmount);
    setFollowUpUnit(unit);
    const factor = unit === "weeks" ? 168 : unit === "days" ? 24 : 1;
    setConfig((previous) => ({ ...previous, followUpDelayHours: safeAmount * factor }));
  };

  const selectAccount = (id: string) => {
    setActiveAccountId(id);
    setTargetAccountIds([id]);
  };

  const handleUploadScenario = async (file?: File) => {
    if (!file || !activeAccount) return;
    if (!hasPermission("company-knowledge:manage")) {
      toast.error("Bạn chưa có quyền quản lý kho tri thức.");
      return;
    }
    setUploading(true);
    try {
      const result = await companyKnowledgeService.upload(file, {
        channelScope: [channelScope(activeAccount.platform)],
        purposeScope: ["all"],
        pageScope: "selected",
        pageIds: [activeAccount.username],
        documentType: "scenario",
      });
      if (!result.documentId) throw new Error("Không nhận được mã kịch bản sau khi tải lên.");
      setConfig((previous) => ({
        ...previous,
        scenarioDocumentId: result.documentId,
        customerServiceScriptFileName: result.title || file.name,
      }));
      toast.success("Đã tải kịch bản. Nhấn Lưu cấu hình để gắn với trang này.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Không tải được kịch bản.");
    } finally {
      setUploading(false);
    }
  };

  const handleSave = async () => {
    if (!activeAccount) return;
    const selectedIds = Array.from(new Set([...targetAccountIds, activeAccount._id]));
    const nextConfig: AIChatConfig = {
      ...config,
      enabled: Boolean(config.chatReplyEnabled || config.commentReplyEnabled || config.autoFollowUpEnabled),
      imageReplyEnabled: true,
      autoClassify: true,
      autoCloseDeal: true,
      autoFeedback: true,
      disabledAt: config.chatReplyEnabled || config.commentReplyEnabled || config.autoFollowUpEnabled ? null : new Date().toISOString(),
    };
    setSaving(true);
    let saved = 0;
    const failures: string[] = [];
    try {
      for (const id of selectedIds) {
        const target = accounts.find((item) => item._id === id);
        if (!target) continue;
        let storedTargetConfig = target.aiAutoReplyConfig;
        if (id !== activeAccount._id) {
          const currentResponse = await fetch(`/api/v1/omni-inbox/accounts/${id}`, {
            cache: "no-store",
            headers: { Authorization: `Bearer ${getAccessToken()}` },
          });
          const currentResult = await currentResponse.json().catch(() => ({}));
          if (currentResponse.ok && currentResult.data?.aiAutoReplyConfig) storedTargetConfig = currentResult.data.aiAutoReplyConfig;
        }
        const savedTargetConfig = normalizeConfig(storedTargetConfig);
        const targetConfig = {
          ...nextConfig,
          commentReplyEnabled: target.platform === "Facebook" && nextConfig.commentReplyEnabled,
          autoFollowUpEnabled: (target.platform === "Facebook" || target.platform === "Zalo") && nextConfig.autoFollowUpEnabled,
          // The uploaded script belongs to the active Page; retain each other Page's own script.
          scenarioDocumentId: id === activeAccount._id ? nextConfig.scenarioDocumentId : savedTargetConfig.scenarioDocumentId,
          customerServiceScriptFileName: id === activeAccount._id ? nextConfig.customerServiceScriptFileName : savedTargetConfig.customerServiceScriptFileName,
        };
        const response = await fetch(`/api/v1/omni-inbox/accounts/${id}/ai-config`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${getAccessToken()}` },
          body: JSON.stringify({ aiAutoReplyConfig: targetConfig }),
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) {
          failures.push(target.displayName || target.username);
          continue;
        }
        saved += 1;
      }
      if (!saved) throw new Error(failures.length ? `Không lưu được cấu hình cho ${failures.join(", ")}.` : "Không có trang hợp lệ để lưu cấu hình.");
      setConfig(nextConfig);
      toast.success(failures.length ? `Đã lưu ${saved} trang; chưa lưu được ${failures.length} trang.` : `Đã lưu cấu hình cho ${saved} trang.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Không lưu được cấu hình.");
    } finally {
      setSaving(false);
    }
  };

  const toggleTarget = (id: string) => setTargetAccountIds((current) => current.includes(id)
    ? current.filter((item) => item !== id)
    : [...current, id]);

  if (!accounts.length) {
    return <section className="mx-auto max-w-3xl rounded-2xl border border-outline-variant bg-surface-container-lowest p-6 text-center">
      <MessageSquareText aria-hidden="true" className="mx-auto mb-3 size-8 text-on-surface-variant" />
      <h2 className="text-base font-semibold text-on-surface">Chưa có trang social được kết nối</h2>
      <p className="mt-1 text-sm text-on-surface-variant">Kết nối Facebook, Zalo hoặc TikTok để cấu hình chăm sóc AI.</p>
    </section>;
  }

  const followUpMax = followUpUnit === "weeks" ? 12 : followUpUnit === "days" ? 84 : 2016;
  const supportsComments = activeAccount?.platform === "Facebook";
  const supportsFollowUp = activeAccount?.platform === "Facebook" || activeAccount?.platform === "Zalo";

  if (!canManageInbox) {
    return <section role="status" className="mx-auto max-w-3xl rounded-2xl border border-outline-variant bg-surface-container-lowest p-6 text-center text-sm text-on-surface-variant">Bạn chưa có quyền cấu hình chăm sóc AI.</section>;
  }

  return <div className="mx-auto grid h-full max-w-6xl grid-cols-1 gap-4 overflow-y-auto p-3 md:p-5 lg:grid-cols-[minmax(0,1fr)_320px]">
    <main className="space-y-4">
      <header>
        <h2 data-typography="page-title" className="text-lg font-semibold text-on-surface">Chăm sóc AI</h2>
      </header>

      <section className="rounded-2xl border border-outline-variant bg-surface-container-lowest p-4 md:p-5">
        <label htmlFor="ai-care-active-page" className="mb-2 block text-sm font-medium text-on-surface">Trang đang cấu hình</label>
        <select id="ai-care-active-page" disabled={loading} value={activeAccount?._id || ""} onChange={(event) => selectAccount(event.target.value)}
          className="min-h-10 w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 text-sm text-on-surface focus:border-primary focus:outline-none">
          {accounts.map((account) => <option key={account._id} value={account._id}>{account.displayName} · {account.platform}</option>)}
        </select>
      </section>

      <section aria-labelledby="ai-care-automation-title" className="rounded-2xl border border-outline-variant bg-surface-container-lowest p-4 md:p-5">
        <h3 id="ai-care-automation-title" className="mb-4 text-sm font-semibold text-on-surface">Tự động chăm sóc</h3>
        <div className="space-y-4">
          <label className="flex min-h-12 cursor-pointer items-center justify-between gap-4 rounded-xl border border-outline-variant px-3 py-2.5">
            <span className="flex items-center gap-3 text-sm font-medium text-on-surface"><Bot aria-hidden="true" className="size-4 text-primary" />Tự trả lời tin nhắn</span>
            <input aria-label="Bật chatbot trả lời tin nhắn" type="checkbox" disabled={loading} checked={Boolean(config.chatReplyEnabled)} onChange={(event) => setConfig((previous) => ({ ...previous, chatReplyEnabled: event.target.checked }))} className="size-4 accent-primary" />
          </label>
          {supportsComments ? <label className="flex min-h-12 cursor-pointer items-center justify-between gap-4 rounded-xl border border-outline-variant px-3 py-2.5">
            <span className="flex items-center gap-3 text-sm font-medium text-on-surface"><Zap aria-hidden="true" className="size-4 text-primary" />Tự trả lời bình luận</span>
            <input aria-label="Bật AI trả lời bình luận" type="checkbox" disabled={loading} checked={Boolean(config.commentReplyEnabled)} onChange={(event) => setConfig((previous) => ({ ...previous, commentReplyEnabled: event.target.checked }))} className="size-4 accent-primary" />
          </label> : <p className="rounded-xl border border-outline-variant px-3 py-3 text-xs text-on-surface-variant">Tự trả lời bình luận hiện khả dụng với Facebook Page.</p>}
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm font-medium text-on-surface">
              Ngành nghề
              <select disabled={loading} value={config.businessIndustry || "general"} onChange={(event) => setConfig((previous) => ({ ...previous, businessIndustry: event.target.value as Industry }))}
                className="mt-1.5 min-h-10 w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 text-sm text-on-surface focus:border-primary focus:outline-none">
                {INDUSTRIES.map((industry) => <option key={industry.value} value={industry.value}>{industry.label}</option>)}
              </select>
            </label>
            <label className="block text-sm font-medium text-on-surface">
              Tạm dừng AI sau khi nhân viên trả lời
              <span className="mt-1.5 flex min-h-10 items-center gap-2 rounded-xl border border-outline-variant bg-surface-container-lowest px-3">
                <Clock3 aria-hidden="true" className="size-4 shrink-0 text-on-surface-variant" />
                <select aria-label="Thời gian tạm dừng chatbot sau khi nhân viên trả lời" disabled={loading} value={config.humanReplyPauseMinutes || 30}
                  onChange={(event) => setConfig((previous) => ({ ...previous, humanReplyPauseMinutes: Number(event.target.value) }))}
                  className="w-full border-0 bg-transparent p-0 text-sm text-on-surface focus:outline-none">
                  {[15, 30, 60, 120, 240].map((minutes) => <option key={minutes} value={minutes}>{minutes < 60 ? `${minutes} phút` : `${minutes / 60} giờ`}</option>)}
                </select>
              </span>
              <span className="mt-1 block text-xs font-normal text-on-surface-variant">AI tiếp tục khi khách nhắn tin mới.</span>
            </label>
          </div>
          <label className={`flex min-h-12 items-center justify-between gap-4 rounded-xl border border-outline-variant px-3 py-2.5 ${supportsFollowUp ? "cursor-pointer" : "opacity-60"}`}>
            <span className="flex items-center gap-3 text-sm font-medium text-on-surface"><Clock3 aria-hidden="true" className="size-4 text-primary" />Tự follow-up khách</span>
            <input aria-label="Bật tự động follow-up khách hàng" type="checkbox" checked={Boolean(config.autoFollowUpEnabled)} disabled={loading || !supportsFollowUp} onChange={(event) => setConfig((previous) => ({ ...previous, autoFollowUpEnabled: event.target.checked }))} className="size-4 accent-primary" />
          </label>
          {!supportsFollowUp && <p className="text-xs text-on-surface-variant">Follow-up hiện khả dụng với Facebook và Zalo.</p>}
          {config.autoFollowUpEnabled && <div className="grid gap-2">
            <label htmlFor="ai-care-followup-amount" className="text-sm font-medium text-on-surface">Thời gian follow-up</label>
            <div className="grid grid-cols-[minmax(90px,1fr)_minmax(120px,1fr)] gap-3">
              <input id="ai-care-followup-amount" aria-label="Số lượng thời gian trước khi follow-up" type="number" disabled={loading} min={followUpUnit === "hours" ? 0.5 : 1} max={followUpMax} step={followUpUnit === "hours" ? 0.5 : 1}
                value={followUpAmount} onChange={(event) => updateDelay(Number(event.target.value) || 1, followUpUnit)}
                className="min-h-10 rounded-xl border border-outline-variant bg-surface-container-lowest px-3 text-sm text-on-surface focus:border-primary focus:outline-none" />
              <select aria-label="Đơn vị thời gian follow-up" disabled={loading} value={followUpUnit} onChange={(event) => updateDelay(followUpAmount, event.target.value as typeof followUpUnit)}
                className="min-h-10 rounded-xl border border-outline-variant bg-surface-container-lowest px-3 text-sm text-on-surface focus:border-primary focus:outline-none">
                <option value="hours">giờ</option><option value="days">ngày</option><option value="weeks">tuần</option>
              </select>
            </div>
            <p className="text-xs text-on-surface-variant">Facebook tự bỏ qua follow-up sau 24 giờ từ tin nhắn gần nhất của khách.</p>
          </div>}
        </div>
      </section>

      <section aria-labelledby="ai-care-scenario-title" className="rounded-2xl border border-outline-variant bg-surface-container-lowest p-4 md:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 id="ai-care-scenario-title" className="flex items-center gap-2 text-sm font-semibold text-on-surface"><FileText aria-hidden="true" className="size-4 text-primary" />Kịch bản chăm sóc</h3>
          <label className={`inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-xl border border-outline-variant px-3 text-sm font-medium text-on-surface hover:bg-surface-container-low focus-within:outline-2 focus-within:outline-primary ${uploading ? "opacity-60" : ""}`}>
            <Upload aria-hidden="true" className="size-4 text-primary" />{uploading ? "Đang tải…" : "Tải kịch bản"}
            <input type="file" accept=".pdf,.doc,.docx,.txt,.md" className="sr-only" disabled={uploading || loading || !hasPermission("company-knowledge:manage")} onChange={(event) => { void handleUploadScenario(event.target.files?.[0]); event.currentTarget.value = ""; }} />
          </label>
        </div>
        <p className="mt-2 text-sm text-on-surface-variant">{config.customerServiceScriptFileName || (config.scenarioDocumentId ? "Đã gắn kịch bản" : "Chưa có kịch bản")}</p>
        <p className="mt-1 text-xs text-on-surface-variant">Kịch bản được gắn riêng với {activeAccount?.displayName || "trang đang chọn"}.</p>
      </section>

      <div className="flex justify-end pb-4">
        <button type="button" onClick={() => void handleSave()} disabled={saving || loading}
          className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-on-primary hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-wait disabled:opacity-60">
          <Check aria-hidden="true" className="size-4" />{saving ? "Đang lưu…" : "Lưu cấu hình"}
        </button>
      </div>
    </main>

    <aside className="space-y-3">
      <section aria-labelledby="ai-care-targets-title" className="rounded-2xl border border-outline-variant bg-surface-container-lowest p-4">
        <h3 id="ai-care-targets-title" className="mb-3 text-sm font-semibold text-on-surface">Áp dụng cấu hình cho</h3>
        <div className="max-h-80 space-y-1 overflow-y-auto">
          {accounts.map((account) => <label key={account._id} className="flex min-h-10 cursor-pointer items-center gap-2 rounded-lg px-2 text-sm text-on-surface hover:bg-surface-container-low">
            <input type="checkbox" aria-label={`Áp dụng cấu hình cho ${account.displayName}`} disabled={loading} checked={targetAccountIds.includes(account._id)} onChange={() => toggleTarget(account._id)} className="size-4 accent-primary" />
            <span className="min-w-0 flex-1 truncate">{account.displayName}</span>
            <span className="text-xs text-on-surface-variant">{account.platform}</span>
          </label>)}
        </div>
      </section>
      <section className="rounded-2xl border border-outline-variant bg-surface-container-lowest p-4">
        <p className="text-sm font-medium text-on-surface">Ảnh khách gửi</p>
        <p className="mt-1 text-xs text-on-surface-variant">AI tự đọc nội dung ảnh và dùng làm ngữ cảnh hội thoại.</p>
      </section>
      {loading && <p role="status" className="text-xs text-on-surface-variant">Đang tải cấu hình trang…</p>}
    </aside>
  </div>;
}
