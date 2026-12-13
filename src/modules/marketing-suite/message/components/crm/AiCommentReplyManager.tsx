import { useEffect, useMemo, useState } from "react";
import { Bot, Check, Clock3, FileText, Image as ImageIcon, Upload, Zap } from "lucide-react";
import { StyledSelect } from "../../../../../components/common/StyledSelect";
import { cn } from "../../../../student-management/lib/utils";
import { SocialPlatformIcon } from "./SocialPlatformIcon";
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
  customerAddressStyle: "",
  trainingKnowledge: "",
  customerServiceScript: "",
  customerServiceScriptFileName: "",
  model: AI_REPLY_PRIMARY_MODEL,
  autoFollowUpEnabled: false,
  followUpDelayHours: 2,
  followUpPrompt: "",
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
    humanReplyPauseMinutes: Math.min(240, Math.max(5, Number(raw.humanReplyPauseMinutes) || 30)),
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
  const [humanPauseInput, setHumanPauseInput] = useState("30");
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
      setHumanPauseInput("30");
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
        const normalized = normalizeConfig(stored);
        const next = activeAccount.platform === "Facebook" && normalized.followUpDelayHours > 24
          ? { ...normalized, followUpDelayHours: 24 }
          : normalized;
        if (!current) return;
        setConfig(next);
        setHumanPauseInput(String(next.humanReplyPauseMinutes || 30));
        const parts = delayParts(next.followUpDelayHours || 2);
        setFollowUpAmount(parts.value);
        setFollowUpUnit(parts.unit);
      } catch (error) {
        console.error("[AiCareSettings] Could not load account configuration:", error);
        if (current) {
          const normalizedFallback = integrationConfig(activeAccount);
          const fallback = activeAccount.platform === "Facebook" && normalizedFallback.followUpDelayHours > 24
            ? { ...normalizedFallback, followUpDelayHours: 24 }
            : normalizedFallback;
          setConfig(fallback);
          setHumanPauseInput(String(fallback.humanReplyPauseMinutes || 30));
          const parts = delayParts(fallback.followUpDelayHours || 2);
          setFollowUpAmount(parts.value);
          setFollowUpUnit(parts.unit);
        }
      } finally {
        if (current) setLoading(false);
      }
    };
    void load();
    return () => { current = false; };
  }, [activeAccount?._id]);

  const updateDelay = (amount: number, unit: "hours" | "days" | "weeks") => {
    const selectedUnit = activeAccount?.platform === "Facebook" ? "hours" : unit;
    const max = activeAccount?.platform === "Facebook" ? 24
      : selectedUnit === "weeks" ? 12 : selectedUnit === "days" ? 84 : 2016;
    const min = selectedUnit === "hours" ? 0.5 : 1;
    const safeAmount = Math.min(max, Math.max(min, amount));
    setFollowUpAmount(safeAmount);
    setFollowUpUnit(selectedUnit);
    const factor = selectedUnit === "weeks" ? 168 : selectedUnit === "days" ? 24 : 1;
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
        const targetCommentReplyEnabled = target.platform === "Facebook" && nextConfig.commentReplyEnabled;
        const targetAutoFollowUpEnabled = (target.platform === "Facebook" || target.platform === "Zalo") && nextConfig.autoFollowUpEnabled;
        const targetEnabled = Boolean(nextConfig.chatReplyEnabled || targetCommentReplyEnabled || targetAutoFollowUpEnabled);
        const targetConfig = {
          ...nextConfig,
          commentReplyEnabled: targetCommentReplyEnabled,
          autoFollowUpEnabled: targetAutoFollowUpEnabled,
          followUpDelayHours: target.platform === "Facebook"
            ? Math.min(24, nextConfig.followUpDelayHours || 2)
            : nextConfig.followUpDelayHours,
          // The uploaded script belongs to the active Page; retain each other Page's own script.
          scenarioDocumentId: id === activeAccount._id ? nextConfig.scenarioDocumentId : savedTargetConfig.scenarioDocumentId,
          customerServiceScriptFileName: id === activeAccount._id ? nextConfig.customerServiceScriptFileName : savedTargetConfig.customerServiceScriptFileName,
          enabled: targetEnabled,
          disabledAt: targetEnabled ? null : new Date().toISOString(),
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
    return <div className="flex h-full min-h-[320px] items-center justify-center p-6">
      <section className="mx-auto max-w-md text-center">
        <svg
          aria-hidden="true"
          viewBox="0 0 200 128"
          fill="none"
          className="mx-auto mb-5 h-32 w-48 select-none"
        >
          <defs>
            <linearGradient id="ai-care-empty-bg" x1="36" y1="16" x2="164" y2="116" gradientUnits="userSpaceOnUse">
              <stop stopColor="#4db2fa" stopOpacity="0.18" />
              <stop offset="1" stopColor="#1982e6" stopOpacity="0.06" />
            </linearGradient>
            <linearGradient id="ai-care-empty-primary" x1="74" y1="30" x2="126" y2="90" gradientUnits="userSpaceOnUse">
              <stop stopColor="#4db2fa" />
              <stop offset="0.55" stopColor="#2196f3" />
              <stop offset="1" stopColor="#1982e6" />
            </linearGradient>
          </defs>

          {/* Soft ambient backdrop */}
          <ellipse cx="100" cy="68" rx="74" ry="44" fill="url(#ai-care-empty-bg)" />

          {/* Dashed connection arcs to 3 channel nodes */}
          <path d="M52 50 C64 50 68 58 76 62" stroke="#2196f3" strokeOpacity="0.45" strokeWidth="1.75" strokeLinecap="round" strokeDasharray="3.5 4" />
          <path d="M148 48 C136 48 132 58 124 62" stroke="#2196f3" strokeOpacity="0.45" strokeWidth="1.75" strokeLinecap="round" strokeDasharray="3.5 4" />
          <path d="M144 90 C134 90 129 82 122 76" stroke="#2196f3" strokeOpacity="0.45" strokeWidth="1.75" strokeLinecap="round" strokeDasharray="3.5 4" />

          {/* Left channel card (Facebook-like node) */}
          <g>
            <rect x="24" y="34" width="32" height="32" rx="10" fill="var(--color-surface-container-lowest)" stroke="#cde6fc" strokeWidth="1.5" />
            <circle cx="40" cy="50" r="9" fill="#2196f3" fillOpacity="0.14" />
            <path d="M41.5 55v-4.2h1.5l.3-1.8h-1.8v-1.1c0-.5.2-.9.9-.9h1V45.4c-.2 0-.8-.1-1.5-.1-1.5 0-2.5.9-2.5 2.6V49H38v1.8h1.4V55h2.1Z" fill="#1982e6" />
          </g>

          {/* Top-right channel card (Zalo-like node) */}
          <g>
            <rect x="144" y="30" width="32" height="32" rx="10" fill="var(--color-surface-container-lowest)" stroke="#cde6fc" strokeWidth="1.5" />
            <rect x="151" y="38" width="18" height="14" rx="4.5" fill="#2196f3" fillOpacity="0.16" />
            <path d="M156.5 43h7l-7 4.5h7" stroke="#1982e6" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </g>

          {/* Bottom-right channel card (Video/TikTok-like node) */}
          <g>
            <rect x="140" y="74" width="30" height="30" rx="10" fill="var(--color-surface-container-lowest)" stroke="#cde6fc" strokeWidth="1.5" />
            <circle cx="155" cy="89" r="8.5" fill="#2196f3" fillOpacity="0.12" />
            <path d="M153.2 85.5l5.4 3.5-5.4 3.5v-7Z" fill="#1982e6" />
          </g>

          {/* Center AI Care hub card */}
          <rect x="70" y="34" width="60" height="58" rx="16" fill="var(--color-surface-container-lowest)" stroke="#9bd0fb" strokeWidth="1.6" />
          <rect x="79" y="43" width="42" height="26" rx="9" fill="url(#ai-care-empty-primary)" />
          {/* AI Sparkle inside hub */}
          <path d="M100 48.2c.4-.9 1.6-.9 2 0l1.1 2.7c.2.5.6.9 1.1 1.1l2.7 1.1c.9.4.9 1.6 0 2l-2.7 1.1c-.5.2-.9.6-1.1 1.1l-1.1 2.7c-.4.9-1.6.9-2 0l-1.1-2.7c-.2-.5-.6-.9-1.1-1.1l-2.7-1.1c-.9-.4-.9-1.6 0-2l2.7-1.1c.5-.2.9-.6 1.1-1.1l1.1-2.7Z" fill="#ffffff" />
          {/* Skeleton reply lines */}
          <rect x="82" y="75" width="36" height="4" rx="2" fill="#2196f3" fillOpacity="0.28" />
          <rect x="88" y="82.5" width="24" height="3.5" rx="1.75" fill="#2196f3" fillOpacity="0.16" />

          {/* Floating mini sparkles */}
          <path d="M62 24l1.2 2.8 2.8 1.2-2.8 1.2L62 32l-1.2-2.8L58 28l2.8-1.2L62 24Z" fill="#4db2fa" />
          <circle cx="136" cy="24" r="2.2" fill="#4db2fa" fillOpacity="0.7" />
          <circle cx="52" cy="90" r="2.5" fill="#2196f3" fillOpacity="0.35" />
        </svg>
        <h2 className="text-balance text-base font-semibold text-on-surface">Chưa kết nối kênh mạng xã hội</h2>
        <p className="mt-1.5 text-pretty text-sm leading-relaxed text-on-surface-variant">Kết nối Facebook, Zalo hoặc TikTok để cấu hình chăm sóc AI.</p>
      </section>
    </div>;
  }

  const followUpMax = activeAccount?.platform === "Facebook" ? 24
    : followUpUnit === "weeks" ? 12 : followUpUnit === "days" ? 84 : 2016;
  const supportsComments = activeAccount?.platform === "Facebook";
  const supportsFollowUp = activeAccount?.platform === "Facebook" || activeAccount?.platform === "Zalo";

  if (!canManageInbox) {
    return <section role="status" className="mx-auto max-w-3xl rounded-2xl border border-outline-variant bg-surface-container-lowest p-6 text-center text-sm text-on-surface-variant">Bạn chưa có quyền cấu hình chăm sóc AI.</section>;
  }

  const platformIconKey = (platform?: string): "facebook" | "zalo" | "tiktok" =>
    platform === "Zalo" ? "zalo" : platform === "TikTok" ? "tiktok" : "facebook";

  return <div className="grid h-full w-full grid-cols-1 items-start gap-4 overflow-y-auto p-3 md:p-4 lg:grid-cols-[minmax(0,1fr)_360px]">
    <main className="space-y-4">
      <h2 data-typography="page-title" className="text-balance text-lg font-semibold text-on-surface">Chatbot &amp; bình luận AI</h2>
      <section className="rounded-2xl border border-outline-variant bg-surface-container-lowest p-4 md:p-5">
        <span className="mb-2 block text-sm font-medium text-on-surface">Trang đang cấu hình</span>
        <StyledSelect
          ariaLabel="Trang đang cấu hình"
          appearance="erp"
          disabled={loading}
          value={activeAccount?._id || ""}
          onChange={selectAccount}
          options={accounts.map((account) => ({
            value: account._id,
            label: `${account.displayName} · ${account.platform}`,
            icon: <SocialPlatformIcon platform={platformIconKey(account.platform)} className="size-4 shrink-0" />,
          }))}
        />
      </section>

      <section aria-labelledby="ai-care-automation-title" className="rounded-2xl border border-outline-variant bg-surface-container-lowest p-4 md:p-5">
        <h3 id="ai-care-automation-title" className="mb-3.5 text-balance text-sm font-semibold text-on-surface">Tự động chăm sóc</h3>
        <div className="space-y-3">
          <label className="flex min-h-12 cursor-pointer items-center justify-between gap-4 rounded-xl border border-outline-variant bg-surface-container-lowest px-3.5 py-2.5 transition-colors hover:bg-surface-container-low/50">
            <span className="flex items-center gap-2.5 text-sm font-medium text-on-surface">
              <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Bot aria-hidden="true" className="size-4" />
              </span>
                Chatbot trả lời theo kịch bản
            </span>
            <span className="relative inline-flex shrink-0 items-center">
              <input
                aria-label="Bật chatbot trả lời tin nhắn"
                type="checkbox"
                disabled={loading}
                checked={Boolean(config.chatReplyEnabled)}
                onChange={(event) => setConfig((previous) => ({ ...previous, chatReplyEnabled: event.target.checked }))}
                className="peer sr-only"
              />
              <span className="h-5 w-9 rounded-full bg-surface-container-high transition-colors peer-checked:bg-primary peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-primary peer-disabled:opacity-50" />
              <span className="pointer-events-none absolute left-0.5 size-4 rounded-full bg-surface-container-lowest shadow-xs transition-transform peer-checked:translate-x-4" />
            </span>
          </label>

          {supportsComments ? (
            <label className="flex min-h-12 cursor-pointer items-center justify-between gap-4 rounded-xl border border-outline-variant bg-surface-container-lowest px-3.5 py-2.5 transition-colors hover:bg-surface-container-low/50">
              <span className="flex items-center gap-2.5 text-sm font-medium text-on-surface">
                <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Zap aria-hidden="true" className="size-4" />
                </span>
                Tự trả lời bình luận
              </span>
              <span className="relative inline-flex shrink-0 items-center">
                <input
                  aria-label="Bật AI trả lời bình luận"
                  type="checkbox"
                  disabled={loading}
                  checked={Boolean(config.commentReplyEnabled)}
                  onChange={(event) => setConfig((previous) => ({ ...previous, commentReplyEnabled: event.target.checked }))}
                  className="peer sr-only"
                />
                <span className="h-5 w-9 rounded-full bg-surface-container-high transition-colors peer-checked:bg-primary peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-primary peer-disabled:opacity-50" />
                <span className="pointer-events-none absolute left-0.5 size-4 rounded-full bg-surface-container-lowest shadow-xs transition-transform peer-checked:translate-x-4" />
              </span>
            </label>
          ) : (
            <p className="rounded-xl border border-outline-variant bg-surface-container-low/40 px-3.5 py-2.5 text-pretty text-xs text-on-surface-variant">
              Tự trả lời bình luận hiện khả dụng với Facebook Page.
            </p>
          )}

          <div className="grid gap-3 pt-1 sm:grid-cols-2">
            <div className="space-y-1.5">
              <span className="block text-sm font-medium text-on-surface">Ngành nghề</span>
              <StyledSelect
                ariaLabel="Ngành nghề"
                appearance="erp"
                disabled={loading}
                value={config.businessIndustry || "general"}
                onChange={(next) => setConfig((previous) => ({ ...previous, businessIndustry: next as Industry }))}
                options={INDUSTRIES.map((industry) => ({ value: industry.value, label: industry.label }))}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="ai-care-human-pause" className="block text-sm font-medium text-on-surface">Bật lại chatbot sau</label>
              <div className="flex items-center gap-2">
                <input
                  id="ai-care-human-pause"
                  type="number"
                  min={5}
                  max={240}
                  step={1}
                  disabled={loading}
                  aria-label="Số phút chờ sau phản hồi của nhân viên"
                  value={humanPauseInput}
                  onChange={(event) => setHumanPauseInput(event.target.value)}
                  onBlur={() => {
                    const minutes = Math.min(240, Math.max(5, Number(humanPauseInput) || 30));
                    setHumanPauseInput(String(minutes));
                    setConfig((previous) => ({ ...previous, humanReplyPauseMinutes: minutes }));
                  }}
                  className="min-h-10 w-24 rounded-xl border border-outline-variant bg-surface-container-lowest px-3 text-sm tabular-nums text-on-surface focus:border-primary focus:outline-none"
                />
                <span className="text-sm text-on-surface-variant">phút · chờ khách nhắn mới trả lời</span>
              </div>
            </div>
          </div>

          <label className={cn("flex min-h-12 items-center justify-between gap-4 rounded-xl border border-outline-variant bg-surface-container-lowest px-3.5 py-2.5 transition-colors", supportsFollowUp ? "cursor-pointer hover:bg-surface-container-low/50" : "opacity-60")}>
            <span className="flex items-center gap-2.5 text-sm font-medium text-on-surface">
              <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Clock3 aria-hidden="true" className="size-4" />
              </span>
              Tự follow-up khách
            </span>
            <span className="relative inline-flex shrink-0 items-center">
              <input
                aria-label="Bật tự động follow-up khách hàng"
                type="checkbox"
                checked={Boolean(config.autoFollowUpEnabled)}
                disabled={loading || !supportsFollowUp}
                onChange={(event) => setConfig((previous) => ({ ...previous, autoFollowUpEnabled: event.target.checked }))}
                className="peer sr-only"
              />
              <span className="h-5 w-9 rounded-full bg-surface-container-high transition-colors peer-checked:bg-primary peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-primary peer-disabled:opacity-50" />
              <span className="pointer-events-none absolute left-0.5 size-4 rounded-full bg-surface-container-lowest shadow-xs transition-transform peer-checked:translate-x-4" />
            </span>
          </label>

          {!supportsFollowUp && <p className="text-pretty text-xs text-on-surface-variant">Follow-up hiện khả dụng với Facebook và Zalo.</p>}
          {config.autoFollowUpEnabled && (
            <div className="grid gap-2 rounded-xl border border-outline-variant bg-surface-container-low/40 p-3">
              <label htmlFor="ai-care-followup-amount" className="text-sm font-medium text-on-surface">Thời gian follow-up</label>
              <div className="grid grid-cols-[minmax(90px,1fr)_minmax(120px,1fr)] gap-3">
                <input
                  id="ai-care-followup-amount"
                  aria-label="Số lượng thời gian trước khi follow-up"
                  type="number"
                  disabled={loading}
                  min={followUpUnit === "hours" ? 0.5 : 1}
                  max={followUpMax}
                  step={followUpUnit === "hours" ? 0.5 : 1}
                  value={followUpAmount}
                  onChange={(event) => updateDelay(Number(event.target.value) || 1, followUpUnit)}
                  className="min-h-10 rounded-xl border border-outline-variant bg-surface-container-lowest px-3 text-sm tabular-nums text-on-surface focus:border-primary focus:outline-none"
                />
                <StyledSelect
                  ariaLabel="Đơn vị thời gian follow-up"
                  appearance="erp"
                  disabled={loading}
                  value={followUpUnit}
                  onChange={(next) => updateDelay(followUpAmount, next as typeof followUpUnit)}
                  options={activeAccount?.platform === "Facebook"
                    ? [{ value: "hours", label: "giờ" }]
                    : [
                      { value: "hours", label: "giờ" },
                      { value: "days", label: "ngày" },
                      { value: "weeks", label: "tuần" },
                    ]}
                />
              </div>
              {activeAccount?.platform === "Facebook" && <p className="text-pretty text-xs text-on-surface-variant">Facebook: tối đa 24 giờ từ tin khách.</p>}
              <label htmlFor="ai-care-followup-prompt" className="text-sm font-medium text-on-surface">Kịch bản follow-up</label>
              <textarea
                id="ai-care-followup-prompt"
                value={config.followUpPrompt || ""}
                onChange={(event) => setConfig((previous) => ({ ...previous, followUpPrompt: event.target.value }))}
                rows={2}
                className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest p-3 text-sm text-on-surface focus:border-primary focus:outline-none"
              />
            </div>
          )}
        </div>
      </section>

      <section aria-labelledby="ai-care-scenario-title" className="rounded-2xl border border-outline-variant bg-surface-container-lowest p-4 md:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 id="ai-care-scenario-title" className="flex items-center gap-2 text-balance text-sm font-semibold text-on-surface">
            <FileText aria-hidden="true" className="size-4 text-primary" />
            Kịch bản chăm sóc
          </h3>
          <label className={cn("inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-xl border border-outline-variant bg-surface-container-lowest px-3 text-sm font-medium text-on-surface transition-colors hover:bg-surface-container-low focus-within:outline-2 focus-within:outline-primary", uploading && "opacity-60")}>
            <Upload aria-hidden="true" className="size-4 text-primary" />
            {uploading ? "Đang tải…" : "Tải kịch bản"}
            <input type="file" accept=".pdf,.doc,.docx,.txt,.md" className="sr-only" disabled={uploading || loading || !hasPermission("company-knowledge:manage")} onChange={(event) => { void handleUploadScenario(event.target.files?.[0]); event.currentTarget.value = ""; }} />
          </label>
        </div>
        <p className="mt-2 text-sm text-on-surface-variant text-pretty">{config.customerServiceScriptFileName || (config.scenarioDocumentId ? "Đã gắn kịch bản" : "Chưa có kịch bản")}</p>
        <label htmlFor="ai-care-scenario-text" className="mt-3 block text-sm font-medium text-on-surface">Kịch bản trả lời</label>
        <textarea
          id="ai-care-scenario-text"
          value={config.customerServiceScript || ""}
          onChange={(event) => setConfig((previous) => ({ ...previous, customerServiceScript: event.target.value }))}
          rows={4}
          className="mt-1.5 w-full rounded-xl border border-outline-variant bg-surface-container-lowest p-3 text-sm text-on-surface focus:border-primary focus:outline-none"
        />
        <label htmlFor="ai-care-rules" className="mt-3 block text-sm font-medium text-on-surface">Quy tắc bổ sung</label>
        <textarea
          id="ai-care-rules"
          value={config.advancedInstructions || ""}
          onChange={(event) => setConfig((previous) => ({ ...previous, advancedInstructions: event.target.value }))}
          rows={3}
          className="mt-1.5 w-full rounded-xl border border-outline-variant bg-surface-container-lowest p-3 text-sm text-on-surface focus:border-primary focus:outline-none"
        />
        <label htmlFor="ai-care-address-style" className="mt-3 block text-sm font-medium text-on-surface">Cách xưng hô</label>
        <input
          id="ai-care-address-style"
          value={config.customerAddressStyle || ""}
          onChange={(event) => setConfig((previous) => ({ ...previous, customerAddressStyle: event.target.value }))}
          className="mt-1.5 w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 text-sm text-on-surface focus:border-primary focus:outline-none"
        />
      </section>

      <div className="flex justify-end pb-4">
        <button
          type="button"
          onClick={() => void handleSave()}
          disabled={saving || loading}
          className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-on-primary transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-wait disabled:opacity-60"
        >
          <Check aria-hidden="true" className="size-4" />
          {saving ? "Đang lưu…" : "Lưu cấu hình"}
        </button>
      </div>
    </main>

    <aside className="space-y-4">
      <section aria-labelledby="ai-care-targets-title" className="rounded-2xl border border-outline-variant bg-surface-container-lowest p-4 md:p-5">
        <h3 id="ai-care-targets-title" className="mb-3 text-balance text-sm font-semibold text-on-surface">Áp dụng cấu hình cho</h3>
        <div className="max-h-80 space-y-1 overflow-y-auto">
          {accounts.map((account) => (
            <label key={account._id} className="flex min-h-10 cursor-pointer items-center gap-2.5 rounded-xl px-2.5 text-sm text-on-surface transition-colors hover:bg-surface-container-low">
              <input
                type="checkbox"
                aria-label={`Áp dụng cấu hình cho ${account.displayName}`}
                disabled={loading}
                checked={targetAccountIds.includes(account._id)}
                onChange={() => toggleTarget(account._id)}
                className="size-4 shrink-0 accent-primary"
              />
              <span className="min-w-0 flex-1 truncate">{account.displayName}</span>
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-outline-variant bg-surface-container-low px-2 py-0.5 text-xs text-on-surface-variant">
                <SocialPlatformIcon platform={platformIconKey(account.platform)} className="size-3.5 shrink-0" />
                {account.platform}
              </span>
            </label>
          ))}
        </div>
      </section>

      <section className="rounded-2xl border border-outline-variant bg-surface-container-lowest p-4 md:p-5">
        <div className="flex items-center justify-between gap-2">
          <p className="flex items-center gap-2 text-sm font-semibold text-on-surface">
            <ImageIcon aria-hidden="true" className="size-4 text-primary" />
            Ảnh khách gửi
          </p>
          <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
            Tự động
          </span>
        </div>
        <p className="mt-1.5 text-pretty text-xs leading-relaxed text-on-surface-variant">
          OCR tự động · dùng làm ngữ cảnh hội thoại.
        </p>
      </section>
      {loading && <p role="status" className="text-pretty text-xs text-on-surface-variant">Đang tải cấu hình trang…</p>}
    </aside>
  </div>;
}
