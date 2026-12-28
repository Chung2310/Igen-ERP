import { packPlannerDraft, usePlannerAutosave, type DraftRecord, type PlannerSnapshot, type StudioWorkspace } from './campaignPlannerDraft';
import { MarketingDialog } from '../../../shared/components/common/MarketingDialog';
import { ConfirmDialog } from '../../../../../components/common/ConfirmDialog';
import { ErpModal } from '../../../../../components/common/ErpModal';
import { cn } from '../../../../student-management/lib/utils';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarClock, History, Loader2, Plus, X, Check, ArrowRight } from 'lucide-react';
import { socialIntegrationService, SocialIntegration } from '../../../shared/services/socialIntegrationService';
import { CampaignStatus, marketingCampaignService, MarketingCampaignSummary } from '../../services/marketingCampaignService';
import { toast } from '../../../../../pages/Toast';
import { StyledSelect, type StyledSelectOption } from '../../../../../components/common/StyledSelect';
import { DateInput24, TimeInput24 } from '../../../../../components/common/TimeInput24';
import { MIN_CAMPAIGN_BRIEF_LENGTH } from '../../../../../../shared/marketing-suite/campaign-brief';
import CampaignPromptBox from './CampaignPromptBox';
import { campaignWeeks } from './CampaignWeeks';
import { studioMedium, defaultStudioPlan, type CampaignStudioPlan } from '../../../../../../shared/marketing-suite/campaign-studio';
import { CampaignMediaOverview } from './CampaignMediaOverview';
import { IgenAiIcon } from './CampaignMediaIllustrations';
import { planNames, type StudioPlans } from './CampaignStudioPlanForm';
import { CampaignStudioDialog } from './CampaignStudioDialog';
import { CampaignCreateAction } from './CampaignCreateAction';
import { CampaignDailyScheduleDialog } from './CampaignDailyScheduleDialog';
import { sourceForPosting, videoWithoutAI, type PostSource } from './CampaignPostSource';
import { CampaignPostFiles } from './CampaignIgenDrive';
import { copyDriveMedia, fileType, type PostFiles } from './campaignMediaFiles';
import { CampaignVideoEditor } from './CampaignVideoEditor';
import { mediaAssignments } from './campaignMediaAssignments';
import { hasVideoSource, usesVideoSource, replaceVideoSource, prepareCampaignVideos, type VideoDraft } from './CampaignRenderVideos';
import CampaignDetailModal, { CampaignSlot } from './CampaignDetailModal';
import CampaignItem from './CampaignItem';
import { SocialAccountMultiSelect } from './SocialAccountMultiSelect';

interface CampaignPlannerTabProps {
  canUseMarketingTools?: boolean;
  userProfile?: {
    canUseAssistantVisualTools?: boolean;
    uid?: string;
    companyCode?: string;
    id?: string;
    facebookIntegration?: {
      isConnected?: boolean;
      pageId?: string;
      pageName?: string;
    };
  } | null;
}

const CAMPAIGN_TIMEZONE = 'Asia/Bangkok';
const DEFAULT_ACCOUNT_OPTION_VALUE = '__default__';

function getDateKeyInTimezone(date: Date, timezone = CAMPAIGN_TIMEZONE) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function parseDateKey(dateKey: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) return null;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return date.getUTCFullYear() === Number(match[1])
    && date.getUTCMonth() === Number(match[2]) - 1
    && date.getUTCDate() === Number(match[3])
    ? date
    : null;
}

function formatDateKey(date: Date) {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
}

function addDaysToDateKey(dateKey: string, days: number) {
  const date = parseDateKey(dateKey);
  if (!date) return dateKey;
  date.setUTCDate(date.getUTCDate() + days);
  return formatDateKey(date);
}

const toDateInput = (date: Date) => getDateKeyInTimezone(date);
const CAMPAIGNS_PER_PAGE = 20;
const CAMPAIGN_RESEARCH_SOURCES = ['google', 'facebook', 'tiktok'];

export default function CampaignPlannerTab(props: CampaignPlannerTabProps) {
  const id = props.userProfile?.uid || props.userProfile?.id;
  return id ? <AccountPlanner key={JSON.stringify([props.userProfile?.companyCode, id])} {...props} /> : <Planner {...props} />;
}

function AccountPlanner(props: CampaignPlannerTabProps) {
  const [record, setRecord] = useState<DraftRecord>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    void marketingCampaignService.getPlannerDraft().then(result => {
      if (!active) return;
      if (result.snapshot && JSON.parse(result.snapshot)?.version !== 1) throw new Error('Phiên bản không hỗ trợ');
      setRecord(result);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [attempt]);
  if (failed) return <div className="p-4 text-sm text-on-surface">
    <p role="alert">Không tải được bản nháp chiến dịch.</p>
    <button type="button" className="mt-2 rounded-lg border border-outline px-3 py-2 hover:bg-surface-container focus-visible:outline-2 focus-visible:outline-primary"
      onClick={() => { setFailed(false); setAttempt(n => n + 1); }}>Thử lại</button>
  </div>;
  if (!record) return <p role="status" className="p-4 text-sm text-on-surface-variant">Đang tải bản nháp…</p>;
  return <Planner {...props} initial={record} />;
}

function Planner({ userProfile, canUseMarketingTools = false, initial }: CampaignPlannerTabProps & { initial?: DraftRecord }) {
  const draft = useMemo<PlannerSnapshot | undefined>(() => initial?.snapshot ? JSON.parse(initial.snapshot) : undefined, [initial]);
  const [missing, setMissing] = useState<string[]>(draft?.missing ?? []);
  const [studioDraft, setStudioDraft] = useState<StudioWorkspace | undefined>(draft?.studioDraft);
  const [accountsReady, setAccountsReady] = useState(!draft);

  const today = useMemo(() => toDateInput(new Date()), []);
  const earliestTime = Date.now() + 15 * 60_000;
  const defaultStart = Date.parse(today + 'T09:00:00+07:00') < earliestTime ? addDaysToDateKey(today, 1) : today;
  const nextWeek = addDaysToDateKey(defaultStart, 6);
  const [prompt, setPrompt] = useState(draft?.prompt ?? '');
  const [briefWarning, setBriefWarning] = useState<AbortController | null>(null);
  useEffect(() => () => briefWarning?.abort(), [briefWarning]);
  const [startDate, setStartDate] = useState(draft?.startDate ?? defaultStart);
  const [endDate, setEndDate] = useState(draft?.endDate ?? nextWeek);
  const [postsPerDay, setPostsPerDay] = useState(draft?.postsPerDay ?? 1);
  const [postingTimes, setPostingTimes] = useState(draft?.postingTimes ?? ['09:00']);
  const [customSchedule, setCustomSchedule] = useState<Record<string, string[]>>(draft?.customSchedule ?? {});
  const [showCustomSchedule, setShowCustomSchedule] = useState(draft?.showCustomSchedule ?? false);
  const [integrations, setIntegrations] = useState<SocialIntegration[]>([]);
  const [integrationIds, setIntegrationIds] = useState<Partial<Record<'Facebook' | 'TikTok' | 'Zalo', string[]>>>(draft?.integrationIds ?? {});
  const manuallySelectedIntegrations = useRef<Partial<Record<'Facebook' | 'TikTok' | 'Zalo', boolean>>>(
    Object.fromEntries(Object.keys(draft?.integrationIds ?? {}).map(platform => [platform, true])),
  );
  const [selectedPlatforms, setSelectedPlatforms] = useState<Array<'Facebook' | 'TikTok' | 'Zalo'>>(draft?.selectedPlatforms ?? ['Facebook']);
  const selectedPlatform = selectedPlatforms[0] || 'Facebook';
  const hasSelectedPrimaryAccount = (integrationIds[selectedPlatform] || []).length > 0;
  const togglePlatform = (platform: 'Facebook' | 'TikTok' | 'Zalo') => {
    setSelectedPlatforms((current) => {
      if (isSinglePost) return [platform];
      if (current.includes(platform)) return current.length === 1 ? current : current.filter((item) => item !== platform);
      return [...current, platform];
    });
  };
  const [loading, setLoading] = useState(false);
  const [loadingCampaigns, setLoadingCampaigns] = useState(true);
  const [campaigns, setCampaigns] = useState<MarketingCampaignSummary[]>([]);
  const qualityMode = 'premium';
  const [publishMode, setPublishMode] = useState<'auto' | 'manual'>(draft?.publishMode ?? 'auto');
  const [isSinglePost, setSinglePost] = useState(draft?.isSinglePost ?? false);
  const [showChannels, setShowChannels] = useState(false);
  const [studioTarget, setStudioTarget] = useState<number | null>(draft?.studioTarget ?? null);
  const [studioImageRatio, setStudioImageRatio] = useState<'1:1' | '9:16' | '16:9'>(draft?.studioImageRatio ?? '1:1');
  const [studioCredits, setStudioCredits] = useState<Record<number, number>>({});
  const [plansByLabel, setPlansByLabel] = useState<Record<string, CampaignStudioPlan>>(draft?.plansByLabel ?? {});
  const [aiChoices, setAiChoices] = useState<Record<string, 'image' | 'video'>>(draft?.aiChoices ?? {});
  const [imageMode, setImageMode] = useState<'ai' | 'order'>(draft?.imageMode ?? 'order');
  const [setupStep, setSetupStep] = useState<'schedule' | 'media' | 'quick'>(draft?.setupStep ?? 'schedule');
  const quick = setupStep === 'quick';
  const [textOnly, setTextOnly] = useState(draft?.textOnly ?? false);
  const [quickMedia, setQuickMedia] = useState<'1:1' | '9:16' | '16:9' | 'video'>(draft?.quickMedia ?? '1:1');
  const [videoDrafts,setVideoDrafts] = useState<VideoDraft[]>(draft?.videoDrafts ?? []);
  const [videoKey, setVideoKey] = useState<string | undefined>(draft?.videoKey);
  const [editingVideos, setEditingVideos] = useState<VideoDraft[] | null>(draft?.editingVideos ?? null);
  // Open the setup dialog before restoring its native video editor.
  const [videoReady, setVideoReady] = useState(!draft?.editingVideos);
  useEffect(() => {
    if (videoReady) return;
    const frame = requestAnimationFrame(() => setVideoReady(true));
    return () => cancelAnimationFrame(frame);
  }, [videoReady]);
  const [pendingVideos, setPendingVideos] = useState<VideoDraft[] | null>(draft?.pendingVideos ?? null);
  const [showSetup, setShowSetup] = useState(draft?.showSetup ?? false);
  const [creationProgress, setCreationProgress] = useState('');
  const [creationError, setCreationError] = useState('');
  const creationStatusAction = useRef<HTMLButtonElement>(null);
  const restoreCreationFocus = useRef(false);
  const [initialBrief, setInitialBrief] = useState(draft?.initialBrief ?? '');
  const [chatCampaign, setChatCampaign] = useState<MarketingCampaignSummary | null>(null);
  const chatLog = useRef<HTMLDivElement>(null);
  const [chatMessages, setChatMessages] = useState<Array<{ role: 'user' | 'assistant'; text: string; campaignId?: string; created?: boolean }>>(draft?.initialBrief && !quick ? [{ role: 'user', text: draft.initialBrief }] : []);
  const isTikTokCampaign = selectedPlatforms.includes('TikTok');
  const isTikTokOnly = selectedPlatforms.length === 1 && selectedPlatforms[0] === 'TikTok';
  const canUseLocalMockFacebookPage = typeof window !== 'undefined'
    && ['localhost', '127.0.0.1', '::1'].includes(window.location.hostname);
  const canUseLocalMockTikTokAccount = typeof window !== 'undefined'
    && ['localhost', '127.0.0.1', '::1'].includes(window.location.hostname);

  useEffect(() => {
    if (!showSetup && restoreCreationFocus.current && (loading || creationError)) {
      restoreCreationFocus.current = false;
      creationStatusAction.current?.focus();
    }
  }, [creationError, loading, showSetup]);

  // Cleanup customSchedule when date range changes
  const [previousDateRange, setPreviousDateRange] = useState({ startDate, endDate });
  if (previousDateRange.startDate !== startDate || previousDateRange.endDate !== endDate) {
    setPreviousDateRange({ startDate, endDate });
    const start = parseDateKey(startDate);
    const end = parseDateKey(endDate);

    setCustomSchedule((prev) => {
      if (Object.keys(prev).length === 0) return prev;
      if (!start || !end || end < start) {
        return {};
      }

      const updated = { ...prev };
      let changed = false;
      for (const date of Object.keys(updated)) {
        if (!parseDateKey(date) || date < startDate || date > endDate) {
          delete updated[date];
          changed = true;
        }
      }
      return changed ? updated : prev;
    });
  }

  // File Upload states
  const [uploadedDocName, setUploadedDocName] = useState('');
  const [uploadedDocText, setUploadedDocText] = useState('');
  const [uploadedImageBase64, setUploadedImageBase64] = useState('');
  const [loadingDoc, setLoadingDoc] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [sources, setSources] = useState<Record<number, PostSource>>({});
  const [uploadedFiles, setUploadedFiles] = useState<PostFiles>(draft?.uploadedFiles ?? {});
  const [studioFiles, setStudioFiles] = useState<PostFiles>(draft?.studioFiles ?? {});
  const packed = initial && !loading ? packPlannerDraft({
    version: 1, prompt, initialBrief, selectedPlatforms, integrationIds, startDate, endDate, postsPerDay, postingTimes,
    customSchedule, showCustomSchedule, publishMode, isSinglePost, showSetup, setupStep, quickMedia, textOnly, imageMode,
    studioImageRatio, studioTarget, studioDraft, plansByLabel, aiChoices, videoDrafts, videoKey, editingVideos, pendingVideos,
    uploadedFiles, studioFiles, missing,
  }, sources, uploadedDocName) : undefined;
  const autosave = usePlannerAutosave(initial, packed?.text ?? (loading ? undefined : null));
  const showAutosaveNotice = Boolean(autosave && autosave !== 'Đã lưu bản nháp' && autosave !== 'Đã khôi phục bản nháp');
  const draftNotice = initial && !loading && (showAutosaveNotice || (packed?.needsFiles && !missing.length) || missing.length > 0) ? <div className="min-w-0 flex-1 text-pretty text-xs text-on-surface-variant">
    {showAutosaveNotice && <span role="status">{autosave}</span>}
    {packed?.needsFiles && !missing.length && <p>Tệp chưa tải lên cần chọn lại khi mở bản nháp.</p>}
    {missing.length > 0 && <div className="mt-1 text-on-tertiary-container bg-tertiary-container rounded-lg p-2">
      <p className="max-h-20 overflow-y-auto break-words">Cần chọn lại tệp chưa tải lên: {missing.join(', ')}</p>
      <button type="button" className="min-h-9 underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-primary"
        onClick={() => setMissing([])}>Đã kiểm tra tệp</button>
    </div>}
  </div> : null;
  const assigned = mediaAssignments(uploadedFiles, studioFiles, videoDrafts, pendingVideos);

  // Pagination states
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCampaigns, setTotalCampaigns] = useState(0);
  const [filterStatus, setFilterStatus] = useState<'all' | CampaignStatus>('all');
  const [createdFrom, setCreatedFrom] = useState('');
  const [createdTo, setCreatedTo] = useState('');
  const [historyOpen, setHistoryOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [listError, setListError] = useState('');
  const [toDelete, setToDelete] = useState<MarketingCampaignSummary | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const listRequest = useRef(0);
  const searchRef = useRef<HTMLInputElement>(null);

  // Detail Modal states
  const [selectedCampaignId, setSelectedCampaignId] = useState<string | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [campaignDetail, setCampaignDetail] = useState<{ campaign: MarketingCampaignSummary; slots: CampaignSlot[] } | null>(null);

  const [confirmConfig, setConfirmConfig] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    onConfirm: () => void | Promise<void>;
    confirmText?: string;
    cancelText?: string;
    isDangerous?: boolean;
  }>({
    isOpen: false,
    title: '',
    message: '',
    onConfirm: () => { },
  });

  const hasHistoryFilters = Boolean(search || filterStatus !== 'all' || createdFrom || createdTo);
  const resetFilters = () => {
    setCreatedFrom('');
    setCreatedTo('');
    setSearch('');
    setFilterStatus('all');
  };

  const closeHistory = () => {
    setHistoryOpen(false);
    resetFilters();
  };

  async function deleteCampaign() {
    if (!toDelete || deleting) return;
    setDeleting(true);
    setDeleteError('');
    try {
      await marketingCampaignService.remove(toDelete._id);
      setCampaigns(items => items.filter(item => item._id !== toDelete._id));
      setChatCampaign(item => item?._id === toDelete._id ? null : item);
      setToDelete(null);
      searchRef.current?.focus();
      void loadCampaigns(campaigns.length === 1 ? Math.max(1, currentPage - 1) : currentPage);
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : 'Không thể xóa chiến dịch.');
    } finally {
      setDeleting(false);
    }
  }

  useEffect(() => {
    const log = chatLog.current;
    if (log && chatMessages.length) log.scrollTop = log.scrollHeight;
  }, [chatMessages]);

  // Polling for campaign list
  useEffect(() => {
    const hasActiveCampaign = campaigns.some(c => c.status === 'active' || c.waitingForIgenCut);
    if (!hasActiveCampaign) return;

    const interval = setInterval(() => {
      if (document.hidden) return; // Skip if tab is in background
      void loadCampaigns(currentPage);
    }, 120000); // 2 minutes

    return () => clearInterval(interval);
  }, [currentPage, campaigns, search, filterStatus, createdFrom, createdTo]);

  // Polling for campaign detail modal
  useEffect(() => {
    if (!selectedCampaignId || !campaignDetail) return;
    const preparingDraft = campaignDetail.campaign.status === 'draft' && campaignDetail.campaign.prepareInDraft;
    if (!preparingDraft && campaignDetail.campaign.status !== 'active') return;
    let current = true;
    const interval = setInterval(() => {
      if (document.hidden) return; // Skip if tab is in background
      marketingCampaignService.detail(selectedCampaignId)
        .then((res) => {
          if (!current) return;
          setCampaignDetail({
            campaign: res.campaign,
            slots: res.slots as CampaignSlot[],
          });
        })
        .catch(console.error);
    }, preparingDraft ? 10000 : 60000);

    return () => { current = false; clearInterval(interval); };
  }, [selectedCampaignId, campaignDetail]);

  async function loadCampaigns(page = 1) {
    const request = ++listRequest.current;
    setListError('');
    setLoadingCampaigns(true);
    try {
      const result = await marketingCampaignService.list(page, CAMPAIGNS_PER_PAGE, search, filterStatus, createdFrom, createdTo);
      if (request !== listRequest.current) return;
      setCampaigns(result.campaigns);
      setTotalPages(result.pagination.totalPages);
      setTotalCampaigns(result.pagination.total);
      setCurrentPage(result.pagination.page);
    } catch (error: unknown) {
      if (request === listRequest.current) setListError(error instanceof Error ? error.message : 'Không thể tải danh sách chiến dịch.');
    } finally {
      if (request === listRequest.current) setLoadingCampaigns(false);
    }
  }

  useEffect(() => {
    let active = true;
    void socialIntegrationService.getAccounts("marketing-campaigns").then((items) => {
      if (!active) return;
      const connected = items
        .filter((item) => item.isConnected && (item.platform === 'Facebook' || item.platform === 'TikTok' || (item.platform === 'Zalo' && !!item._id)))
        .sort((first, second) => String(first._id || '').localeCompare(String(second._id || '')));
      setIntegrations(connected);
      setAccountsReady(true);
    }).catch(() => {
      if (active) setIntegrations([]);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!accountsReady) return;
    setIntegrationIds((current) => {
      const next = { ...current };
      let changed = false;
      for (const platform of selectedPlatforms) {
        const accounts = integrations.filter((item) => item.platform === platform && item._id);
        const hasDefaultOption =
          (platform === 'Facebook' && Boolean(userProfile?.facebookIntegration?.isConnected))
          || (platform === 'Facebook' && canUseLocalMockFacebookPage && accounts.length === 0)
          || (platform === 'TikTok' && canUseLocalMockTikTokAccount && accounts.length === 0);
        const validSet = new Set<string>([
          ...(hasDefaultOption ? [DEFAULT_ACCOUNT_OPTION_VALUE] : []),
          ...accounts.map((item) => item._id),
        ]);
        const prevList = current[platform] || [];
        const filtered = prevList.filter((id) => validSet.has(id));
        if (manuallySelectedIntegrations.current[platform]) {
          if (filtered.length !== prevList.length) {
            next[platform] = filtered;
            changed = true;
          }
          continue;
        }
        if (filtered.length > 0) {
          if (filtered.length !== prevList.length) {
            next[platform] = filtered;
            changed = true;
          }
          continue;
        }
        const fallback = accounts[0]?._id || (hasDefaultOption ? DEFAULT_ACCOUNT_OPTION_VALUE : '');
        const nextList = fallback ? [fallback] : [];
        if (nextList.length !== prevList.length || nextList[0] !== prevList[0]) {
          next[platform] = nextList;
          changed = true;
        }
      }
      return changed ? next : current;
    });
  }, [accountsReady, integrations, selectedPlatforms, userProfile?.facebookIntegration?.isConnected, canUseLocalMockFacebookPage, canUseLocalMockTikTokAccount]);

  useEffect(() => {
    setLoadingCampaigns(true);
    const timer = setTimeout(() => void loadCampaigns(1), search ? 250 : 0);
    return () => {
      clearTimeout(timer);
      listRequest.current++;
    };
  }, [search, filterStatus, createdFrom, createdTo, historyOpen]);

  const loadScript = (src: string, globalVar: string): Promise<unknown> => {
    return new Promise((resolve, reject) => {
      const windowRecord = window as unknown as Record<string, unknown>;
      if (windowRecord[globalVar]) {
        resolve(windowRecord[globalVar]);
        return;
      }
      const existingScript = document.querySelector(`script[src="${src}"]`);
      if (existingScript) {
        existingScript.addEventListener('load', () => resolve(windowRecord[globalVar]));
        existingScript.addEventListener('error', (e) => reject(e));
        return;
      }
      const script = document.createElement('script');
      script.src = src;
      script.async = true;
      script.onload = () => resolve(windowRecord[globalVar]);
      script.onerror = (e) => reject(e);
      document.body.appendChild(script);
    });
  };

  const processFile = async (file: File) => {
    if (file.size > 10 * 1024 * 1024) {
      toast.warning('Dung lượng file không được vượt quá 10MB!');
      return;
    }

    setUploadedDocName(file.name);
    setLoadingDoc(true);
    setUploadedDocText('');
    setUploadedImageBase64('');

    const fileExt = file.name.split('.').pop()?.toLowerCase();
    const isImage = file.type.startsWith('image/');

    if (isImage) {
      const reader = new FileReader();
      reader.onload = (evt) => {
        const base64Data = evt.target?.result as string;
        setUploadedImageBase64(base64Data);
        setLoadingDoc(false);
        toast.success('Đã tải hình ảnh lên thành công!');
      };
      reader.onerror = () => {
        setLoadingDoc(false);
        toast.error('Lỗi khi đọc tệp tin hình ảnh.');
      };
      reader.readAsDataURL(file);
    } else if (fileExt === 'txt' || fileExt === 'md') {
      const reader = new FileReader();
      reader.onload = (evt) => {
        const text = evt.target?.result as string;
        setUploadedDocText(text);
        setLoadingDoc(false);
        toast.success('Đã trích xuất nội dung văn bản thành công!');
      };
      reader.onerror = () => {
        setLoadingDoc(false);
        toast.error('Lỗi khi đọc file văn bản.');
      };
      reader.readAsText(file);
    } else if (fileExt === 'pdf') {
      try {
        const pdfjsObj = await loadScript('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.4.120/pdf.min.js', 'pdfjsLib');
        const pdfjs = pdfjsObj as {
          GlobalWorkerOptions: { workerSrc: string };
          getDocument: (args: { data: Uint8Array }) => {
            promise: Promise<{
              numPages: number;
              getPage: (num: number) => Promise<{
                getTextContent: () => Promise<{
                  items: Array<{ str: string }>;
                }>;
              }>;
            }>;
          };
        };
        pdfjs.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.4.120/pdf.worker.min.js';

        const arrayBuffer = await file.arrayBuffer();
        const pdf = await pdfjs.getDocument({ data: new Uint8Array(arrayBuffer) }).promise;
        let extractedText = '';
        for (let i = 1; i <= pdf.numPages; i++) {
          const page = await pdf.getPage(i);
          const textContent = await page.getTextContent();
          const pageText = textContent.items.map((item) => item.str).join(' ');
          extractedText += pageText + '\n';
        }
        if (!extractedText.trim()) {
          throw new Error('Không thể trích xuất văn bản từ PDF (tài liệu rỗng hoặc dạng scan ảnh).');
        }
        setUploadedDocText(extractedText);
        setLoadingDoc(false);
        toast.success(`Đã trích xuất tài liệu PDF (${pdf.numPages} trang) thành công!`);
      } catch (err: unknown) {
        setLoadingDoc(false);
        console.error(err);
        toast.error(err instanceof Error ? err.message : 'Lỗi xử lý file PDF.');
      }
    } else if (fileExt === 'docx') {
      try {
        const mammothObj = await loadScript('https://cdnjs.cloudflare.com/ajax/libs/mammoth/1.6.0/mammoth.browser.min.js', 'mammoth');
        const mammoth = mammothObj as {
          extractRawText: (args: { arrayBuffer: ArrayBuffer }) => Promise<{ value: string }>;
        };
        const arrayBuffer = await file.arrayBuffer();
        const result = await mammoth.extractRawText({ arrayBuffer });
        const extractedText = result.value;
        if (!extractedText.trim()) {
          throw new Error('Tài liệu Word trống hoặc không có văn bản.');
        }
        setUploadedDocText(extractedText);
        setLoadingDoc(false);
        toast.success('Đã trích xuất tài liệu Word thành công!');
      } catch (err: unknown) {
        setLoadingDoc(false);
        console.error(err);
        toast.error(err instanceof Error ? err.message : 'Lỗi xử lý file Word.');
      }
    } else if (fileExt === 'xlsx' || fileExt === 'xls' || fileExt === 'csv') {
      try {
        const XLSX = await import('xlsx');
        const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array' });
        let extractedText = '';
        for (const sheetName of workbook.SheetNames) {
          const worksheet = workbook.Sheets[sheetName];
          let csv = XLSX.utils.sheet_to_csv(worksheet);
          csv = csv
            .split('\n')
            .filter((line) => line.trim() && !/^,+$/.test(line.trim()))
            .join('\n');
          if (csv.trim()) {
            extractedText += `--- BẢNG TÍNH: ${sheetName} ---\n${csv}\n\n`;
          }
        }
        if (!extractedText.trim()) {
          throw new Error('Bảng tính Excel/CSV trống hoặc không có văn bản.');
        }
        setUploadedDocText(extractedText.trim());
        setLoadingDoc(false);
        toast.success('Đã trích xuất bảng tính Excel/CSV thành công!');
      } catch (err: unknown) {
        setLoadingDoc(false);
        console.error(err);
        toast.error(err instanceof Error ? err.message : 'Lỗi xử lý file Excel/CSV.');
      }
    } else {
      setLoadingDoc(false);
      toast.error('Định dạng file không được hỗ trợ. Vui lòng tải hình ảnh, .txt, .md, .pdf, .docx hoặc Excel/CSV.');
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = () => {
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void processFile(file);
    }
  };

  const handleRemoveDocument = () => {
    setUploadedDocName('');
    setUploadedDocText('');
    setUploadedImageBase64('');
    toast.success('Đã gỡ tập tin đính kèm.');
  };


  const buildSourceBriefContext = (baseText?: string) => {
    const primaryText = String(baseText || prompt || '').trim();
    const parts = [primaryText];

    if (uploadedDocText) {
      parts.push(
        `TÀI LIỆU ĐÍNH KÈM:\nTên tài liệu: ${uploadedDocName || 'Tài liệu tải lên'}\nNội dung tài liệu:\n${uploadedDocText}`
      );
    }

    return parts.filter(Boolean).join('\n\n').trim();
  };

  const startNewConversation = () => {
    setMissing([]);
    setStudioDraft(undefined);
    setStudioTarget(null);
    setEditingVideos(null);
    setTextOnly(false);
    setShowCustomSchedule(false);
    setSetupStep('schedule');
    setPendingVideos(null);

    setVideoDrafts([]);
    setChatCampaign(null);
    setChatMessages([]);
    manuallySelectedIntegrations.current = {};
    setIntegrationIds({});
    setPrompt('');
    setBriefWarning(null);
    setInitialBrief('');
    setUploadedDocName('');
    setUploadedDocText('');
    setUploadedImageBase64('');
    setSources({});
    setUploadedFiles({});
    setStudioFiles({});
    setShowSetup(false);
    setSelectedCampaignId(null);
    setAiChoices({});
    setPlansByLabel({});
    setStudioImageRatio('1:1');
    setSinglePost(false);
    setSelectedPlatforms(['Facebook']);
    setIntegrationIds({});
    setStartDate(defaultStart);
    setEndDate(nextWeek);
    setPostsPerDay(1);
    setPostingTimes(['09:00']);
    setCustomSchedule({});
    setPublishMode('auto');
    setImageMode('order');
    requestAnimationFrame(() => chatLog.current?.querySelector('textarea')?.focus());
  };

  const promptInput = useRef<HTMLTextAreaElement>(null);
  const closeSetup = () => {
    if (quick) {
      setInitialBrief('');
      setSetupStep('schedule');
      setShowSetup(false);
      return;
    }
    setPrompt(initialBrief);
    setInitialBrief('');
    setChatMessages([]);
    setShowSetup(false);
  };

  const hideSetupDuringCreation = () => {
    restoreCreationFocus.current = true;
    setShowSetup(false);
  };

  const briefError = prompt.trim().length < MIN_CAMPAIGN_BRIEF_LENGTH
    ? `Ý tưởng chiến dịch cần ít nhất ${MIN_CAMPAIGN_BRIEF_LENGTH} ký tự.`
    : '';

  const openSetup = (fast: boolean) => {
    const message = prompt.trim();
    if (loading || loadingDoc) return;
    if (briefError) {
      briefWarning?.abort();
      const controller = new AbortController();
      setBriefWarning(controller);
      promptInput.current?.focus();
      toast.warning(briefError, 4000, controller.signal);
      return;
    }
    if (missingAccount) {
      setShowChannels(true);
      return;
    }
    setInitialBrief(message);
    setTextOnly(false);
    setShowChannels(false);
    setCreationError('');
    setBriefWarning(null);
    if (fast) {
      setQuickMedia('1:1');
      setSetupStep('quick');
    } else {
      setChatCampaign(null);
      setChatMessages([{ role: 'user', text: message }]);
      setPrompt('');
      setSetupStep(isSinglePost ? 'media' : 'schedule');
    }
    setShowSetup(true);
  };

  // Load campaign details on selection
  useEffect(() => {
    if (!selectedCampaignId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- Clear the old detail immediately when the modal selection is removed.
      setCampaignDetail(null);
      return;
    }
    let active = true;
    setLoadingDetail(true);
    marketingCampaignService.detail(selectedCampaignId)
      .then((res) => {
        if (active) {
          setCampaignDetail({
            campaign: res.campaign,
            slots: res.slots as CampaignSlot[],
          });
        }
      })
      .catch((error: unknown) => {
        if (active) {
          toast.error(error instanceof Error ? error.message : 'Không thể tải chi tiết chiến dịch.');
          setSelectedCampaignId(null);
        }
      })
      .finally(() => {
        if (active) {
          setLoadingDetail(false);
        }
      });
    return () => {
      active = false;
    };
  }, [selectedCampaignId]);

  const allDatesInRange = useMemo(() => {
    const start = parseDateKey(startDate);
    const end = parseDateKey(endDate);
    if (!start || !end || end < start) return [];

    const dates: string[] = [];
    const temp = new Date(start);
    while (temp <= end) {
      dates.push(formatDateKey(temp));
      temp.setUTCDate(temp.getUTCDate() + 1);
    }
    return dates;
  }, [startDate, endDate]);

  const dayCount = allDatesInRange.length;

  const totalPosts = useMemo(() => {
    if (isSinglePost) return 1;
    let count = 0;
    for (const date of allDatesInRange) {
      const times = customSchedule[date] || postingTimes;
      count += times.length;
    }
    return count;
  }, [isSinglePost, allDatesInRange, customSchedule, postingTimes]);

  const displayDate = (date: string) => date.split('-').reverse().join('/');
  const schedule = allDatesInRange.flatMap(date => (customSchedule[date] || postingTimes).map(time => ({ date, time })));
  const studioPosts = isSinglePost ? [selectedPlatform] : schedule.map(({ date, time }, i) =>
    displayDate(date) + ' · ' + time + ' · ' + (selectedPlatforms[i % selectedPlatforms.length] || ''));
  const customPlans: StudioPlans = {};
  const studioLocks = new Map(assigned.studioLocks);
  studioPosts.forEach((label, i) => {
    const post = i + 1;
    if (selectedPlatforms[i % selectedPlatforms.length] === 'Zalo') assigned.videoLocks.set(post, 'Zalo OA chỉ dùng ảnh');
    if (videoWithoutAI(sources[post]) && !studioLocks.has(post)) {
      studioLocks.set(post, 'Video vượt quá 15 MB');
    }
    const saved = plansByLabel[label];
    if (!saved || assigned.owners.has(post) || studioLocks.has(post)) return;
    customPlans[post] = { ...saved, post };
    const lock = 'AI Studio · ' + planNames[saved.tool];
    assigned.uploadLocks.set(post, lock);
    assigned.videoLocks.set(post, lock);
  });
  function mediaWeeks() {
    if (isSinglePost || !schedule.length) return [];
    const calendar = campaignWeeks({ startDate, endDate, timezone: 'Asia/Ho_Chi_Minh' });
    let offset = 0;
    return calendar.ranges.map((range, index) => {
      const start = offset;
      for (const date of calendar.daysOf(index)) offset += (customSchedule[date] || postingTimes).length;
      return { range, start, end: offset };
    });
  }
  // Keep dropped files available to the editors without locking the post.
  const postFiles = { ...assigned.files };
  const supplied = new Set(assigned.owners.keys());
  studioPosts.forEach((_, i) => {
    const post = i + 1;
    if (supplied.has(post) || customPlans[post]) return;
    const files = sourceForPosting(sources[post], selectedPlatforms[i % selectedPlatforms.length]);
    if (!files) return;
    postFiles[post] = files;
    supplied.add(post);
  });
  const mediaCount = Object.values(postFiles).flat().length;
  const quickVideo = quick && quickMedia === 'video' && selectedPlatforms.includes('Facebook');
  const imageRatio = quick ? quickMedia === 'video' ? '1:1' : quickMedia : studioImageRatio;
  const aiMediaTypes = studioPosts.map((label, i): 'image' | 'video' => {
    const platform = selectedPlatforms[i % selectedPlatforms.length];
    const mediaType = assigned.types.get(i + 1) ?? (postFiles[i + 1]?.length ? sources[i + 1]?.kind : undefined);
    if (mediaType) return mediaType;
    if (platform === 'TikTok') return 'video';
    if (platform === 'Zalo') return 'image';
    const plan = customPlans[i + 1];
    if (plan) return studioMedium(plan.tool);
    if (sources[i + 1]?.kind === 'video') return 'video';
    if (quick) return quickVideo ? 'video' : 'image';
    return aiChoices[label] ?? 'image';
  });
  const suppliedPosts = [...supplied].sort((a,b) => a - b);
  const unassigned = (index: number) => !supplied.has(index + 1) && !studioLocks.has(index + 1) && !customPlans[index + 1];
  const facebookPost = (index: number) => selectedPlatforms[index % selectedPlatforms.length] === 'Facebook';
  const canUseText = aiMediaTypes.some((_, index) => unassigned(index) && facebookPost(index));
  const useText = textOnly && canUseText;
  const autoTypes = aiMediaTypes.filter((_, index) => unassigned(index) && !(useText && facebookPost(index)));
  const studioPlans = aiMediaTypes.flatMap((type, i) => {
    const post = i + 1;
    if (supplied.has(post) || studioLocks.has(post)) return [];
    if (customPlans[post]) return [customPlans[post]];
    if (useText && facebookPost(i)) return [];
    if (isSinglePost && (!quick || type !== 'video')) return [];
    if (!quick && imageMode !== 'ai') return [];
    const plan = defaultStudioPlan(post, type, imageRatio);
    const ref = sources[post]?.reference;
    if (ref && (type === 'video' || ref.kind === 'image')) plan.refs = [ref];
    return [plan];
  });
  const usesStudio = isSinglePost ? !useText && (imageMode === 'ai' || (quick && !supplied.has(1))) : studioPlans.length > 0;
  const quickMediaLabel = 'Định dạng ảnh/video AI';
  const changePostsPerDay = (value: number) => {
    setPostsPerDay(value);
    setPostingTimes((current) => Array.from({ length: value }, (_, index) => current[index] || `${String(9 + index * 3).padStart(2, '0')}:00`));
  };

  const videoRows = new Map<number, VideoDraft>();
  for (const row of videoDrafts) {
    if (usesVideoSource(row)) {
      for (const post of row.targets.split(',').map(Number)) videoRows.set(post, row);
    }
  }
  const needsVideo = videoDrafts.some(row => usesVideoSource(row) && !hasVideoSource(row));
  const hasPersonalFacebook = Boolean(userProfile?.facebookIntegration?.isConnected && userProfile?.facebookIntegration?.pageId);
  function buildCampaignInput(): Parameters<typeof marketingCampaignService.create>[0] {
    const integrationIdsPayload: Partial<Record<'Facebook' | 'TikTok' | 'Zalo', string[]>> = {};
    for (const platform of selectedPlatforms) {
      const rawValues = integrationIds[platform] || [];
      // An omitted Facebook target requests the local mock. [''] selects the user's personal Page.
      if (platform === 'Facebook' && canUseLocalMockFacebookPage && !hasPersonalFacebook
        && rawValues.length === 1 && rawValues[0] === DEFAULT_ACCOUNT_OPTION_VALUE) continue;
      if (rawValues.length > 0) {
        integrationIdsPayload[platform] = rawValues.map((value) =>
          value === DEFAULT_ACCOUNT_OPTION_VALUE ? '' : value
        );
      }
    }
    return {
      sourceBrief: buildSourceBriefContext(initialBrief),
      campaignType: isSinglePost ? 'single' : 'campaign',
      startDate: isSinglePost ? today : startDate,
      endDate: isSinglePost ? today : endDate,
      postsPerDay: isSinglePost ? 1 : postsPerDay,
      postingTimes: isSinglePost ? ['09:00'] : postingTimes,
      timezone: 'Asia/Bangkok',
      platforms: selectedPlatforms,
      integrationIds: integrationIdsPayload,
      candidateCount: 3,
      qualityMode,
      publishMode: isTikTokOnly ? 'manual' : (isSinglePost ? 'auto' : publishMode),
      publishOnLaunch: isSinglePost,
      imageMode: usesStudio ? 'ai' : 'order',
      studioPlans: studioPlans.length ? studioPlans.map(plan => ({ ...plan, refs: plan.refs?.map(({kind, name, mime}) => ({kind, name, mime})) })) : undefined,
      studioImageRatio: usesStudio && aiMediaTypes.includes('image') ? imageRatio : undefined,
      studioFilePosts: usesStudio && suppliedPosts.length ? suppliedPosts : undefined,
      aiMediaTypes: usesStudio ? aiMediaTypes : undefined,
      mediaPolicy: isTikTokOnly ? 'video' : useText ? 'text' : 'auto',
      customSchedule: !isSinglePost && Object.keys(customSchedule).length > 0 ? customSchedule : undefined,
      apifySources: CAMPAIGN_RESEARCH_SOURCES,
    };
  }

  const handleCreateCampaign = async (input: Parameters<typeof marketingCampaignService.create>[0]) => {
    if (loading) return;
    setCreationError('');
    if (missing.length) return toast.warning('Hãy kiểm tra danh sách tệp cần chọn lại trước khi tạo chiến dịch.');
    if (!initialBrief.trim()) return toast.warning('Vui lòng nhập mục tiêu hoặc brief chiến dịch.');
    if ((!isSinglePost && !dayCount) || totalPosts > 450) return toast.warning('Chiến dịch phải có ngày hợp lệ và tối đa 450 bài.');
    if (Object.keys(postFiles).some(key => Number(key) > (isSinglePost ? 1 : totalPosts))) return toast.warning('Có bài đã chọn tệp nằm ngoài lịch. Hãy kiểm tra lại bước chọn media.');
    if (needsVideo) return toast.warning('Hãy thêm video nguồn cho các bài cần dựng.');
    if (assigned.conflicts.size) return toast.warning('Gỡ media trùng ở bài ' + [...assigned.conflicts].join(', ') + ' trước khi tạo chiến dịch.');
    for (const [key, files] of Object.entries(postFiles)) {
      if (usesStudio && files.some(file => fileType(file) !== aiMediaTypes[Number(key) - 1])) {
        return toast.warning('Kiểm tra lại loại tệp Studio của bài ' + key);
      }
      if (selectedPlatforms[(Number(key) - 1) % selectedPlatforms.length] === 'Zalo' && files.some(file => fileType(file) !== 'image')) {
        return toast.warning('Hãy chọn ảnh cho bài Zalo OA số ' + key);
      }
      if (selectedPlatforms[(Number(key) - 1) % selectedPlatforms.length] === 'TikTok' && files.some(file => fileType(file) !== 'video')) {
        return toast.warning('Bài ' + key + ' đăng lên TikTok. Hãy gỡ ảnh và chọn một video.');
      }
    }
    if (selectedPlatforms.includes('Zalo') && !integrationIds.Zalo?.length) return toast.warning('Vui lòng chọn Zalo OA đã kết nối.');
    const selectedTikTokIds = (integrationIds.TikTok || []).filter((id) => id !== DEFAULT_ACCOUNT_OPTION_VALUE);
    const selectedFacebookValues = integrationIds.Facebook || [];
    for (const platform of selectedPlatforms) {
      const accountSelect = getPlatformAccountSelect(platform);
      if (accountSelect.options.length > 0 && accountSelect.selectedValues.length === 0) {
        return toast.warning(`Vui lòng chọn ít nhất một tài khoản ${platform} trước khi tạo chiến dịch.`);
      }
    }
    if (selectedPlatforms.includes('TikTok') && selectedTikTokIds.length === 0 && !canUseLocalMockTikTokAccount) {
      return toast.warning('Vui lòng kết nối tài khoản TikTok doanh nghiệp đang hoạt động trước khi tạo chiến dịch.');
    }
    if (selectedPlatforms.includes('Facebook') && selectedFacebookValues.length === 0
      && !hasPersonalFacebook
      && !canUseLocalMockFacebookPage) {
      return toast.warning('Vui lòng kết nối Facebook Page trước khi tạo chiến dịch.');
    }

    const canUsePersonalFacebook = selectedPlatform === 'Facebook' && hasPersonalFacebook;
    const canUseLocalMock =
      (selectedPlatform === 'Facebook' && canUseLocalMockFacebookPage)
      || (selectedPlatform === 'TikTok' && canUseLocalMockTikTokAccount);
    if (!hasSelectedPrimaryAccount && !canUsePersonalFacebook && !canUseLocalMock) {
      return toast.warning(
        selectedPlatform === 'TikTok'
          ? 'Vui lòng kết nối tài khoản TikTok doanh nghiệp trước khi tạo chiến dịch video.'
          : 'Vui lòng kết nối một Facebook Page trước khi tạo lịch tự động.'
      );
    }

    setLoading(true);
    setCreationError('');
    setCreationProgress('Đang chuẩn bị dữ liệu chiến dịch…');
    try {
      const {renderVideos, postMedia} = await prepareCampaignVideos(videoDrafts, totalPosts, setCreationProgress,
        (key, id) => setVideoDrafts(rows => rows.map(row => row.key === key ? { ...row, sourceId:id } : row)));
      for (const [key, files] of Object.entries(postFiles)) {
        const post = Number(key);
        setCreationProgress('Đang chuẩn bị tệp cho bài ' + post + '…');
        const videoOnly = selectedPlatforms[(post - 1) % selectedPlatforms.length] === 'TikTok';
        postMedia.push({ post, urls: await copyDriveMedia(files, videoOnly) });
      }
      setCreationProgress('Đang gửi yêu cầu tạo chiến dịch…');
      const images = !isTikTokCampaign && input.imageMode === 'ai' && uploadedImageBase64 ? [uploadedImageBase64] : undefined;
      const prepared = [];
      for (const plan of studioPlans) {
        const refs = [];
        for (const ref of plan.refs ?? []) {
          setCreationProgress('Đang tải tệp tham chiếu cho bài ' + plan.post + '…');
          const file = ref.file ?? await (await fetch(ref.dataUrl!)).blob();
          const { id } = await marketingCampaignService.uploadStudioReference(file);
          refs.push({ id, name: ref.name, mime: ref.mime, kind: ref.kind });
        }
        prepared.push({ ...plan, refs: refs.length ? refs : undefined });
      }
      const result = await marketingCampaignService.create({ ...input, studioPlans: prepared.length ? prepared : undefined, images, renderVideos, postMedia }, setCreationProgress);
      const { campaign } = result;
      let nextStep = isSinglePost
        ? 'AI đang viết bài. Bạn có thể xem và chỉnh sửa bản nháp trước khi bấm “Khởi chạy”.'
        : 'AI đang viết nội dung từng bài. Bạn có thể xem và chỉnh sửa trong chi tiết chiến dịch. Bài chỉ được đăng sau khi bạn khởi chạy.';
      if (renderVideos.some(video => video.aspectRatio)) {
        nextStep += ' Mở chi tiết chiến dịch để xem, sửa và duyệt kịch bản slide từng bài trước khi gửi iGenCut.';
      }
      if (renderVideos.some(video => !video.aspectRatio)) {
        nextStep += (nextStep ? ' ' : '') + (result.onlineDevices === 0
          ? 'Đang chờ iGenCut. Hãy mở iGenCut trên máy tính và đăng nhập bằng tài khoản đã tạo chiến dịch để bắt đầu dựng video.'
          : `Video đã vào hàng chờ dựng trên iGenCut. Bạn có ${result.onlineDevices} máy đang kết nối.`);
      }
      if (input.studioPlans?.length) {
        nextStep += (nextStep ? ' ' : '') + 'AI đang chuẩn bị media cho ' + input.studioPlans.length + ' bài theo cấu hình đã lưu.';
      }
      if (isTikTokCampaign) {
        nextStep += isSinglePost && input.imageMode !== 'ai' && !postMedia.length && !renderVideos.length
          ? ' Bạn cần bổ sung video và xác nhận trước khi đăng lên TikTok.'
          : ' Bạn cần xác nhận video trước khi đăng lên TikTok.';
      }
      setMissing([]);
      setStudioDraft(undefined);
      setCampaigns(current => [campaign, ...current]);
      setVideoDrafts([]);
      setPendingVideos(null);
      setChatCampaign(campaign);
      setChatMessages((current) => [...(quick ? [{ role: 'user' as const, text: initialBrief.trim() }] : current), {
        role: 'assistant',
        created: true,
        text: nextStep.trim(),
        campaignId: campaign._id,
      }]);
      setShowSetup(false);
      if (quick) setSetupStep('schedule');
      setInitialBrief('');
      setPrompt('');
      setBriefWarning(null);
      setUploadedDocName('');
      setUploadedDocText('');
      setUploadedImageBase64('');
      setSources({});
      setUploadedFiles({});
      setStudioFiles({});
      setAiChoices({});
      setPlansByLabel({});
      setStudioImageRatio('1:1');
      setImageMode('order');
      setCustomSchedule({});
      setShowCustomSchedule(false);
      void loadCampaigns(1);
    } catch (error: unknown) {
      setCreationError(error instanceof Error ? error.message : 'Chưa nhận được kết quả. Hãy kiểm tra danh sách chiến dịch trước khi thử lại.');
    } finally {
      setCreationProgress('');
      setLoading(false);
    }
  };

  const executeLifecycle = async (campaign: MarketingCampaignSummary, action: 'pause' | 'resume' | 'cancel') => {
    try {
      const updated = await marketingCampaignService.lifecycle(campaign._id, action);
      setCampaigns((current) => current.map((item) => item._id === updated._id ? updated : item));
      setChatCampaign((current) => current?._id === updated._id ? updated : current);
      if (filterStatus !== 'all') void loadCampaigns(campaigns.length === 1 ? Math.max(1, currentPage - 1) : currentPage);
      toast.success(action === 'pause' ? 'Đã tạm dừng chiến dịch.' : action === 'resume' ? 'Đã tiếp tục chiến dịch.' : 'Đã hủy chiến dịch.');
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'Không thể cập nhật chiến dịch.');
    }
  };

  const handleLifecycle = async (campaign: MarketingCampaignSummary, action: 'pause' | 'resume' | 'cancel') => {
    if (action === 'cancel') {
      setConfirmConfig({
        isOpen: true,
        title: 'Hủy chiến dịch',
        message: `Bạn có chắc chắn muốn hủy chiến dịch "${campaign.title}" không? Tất cả các lịch bài đăng dự kiến chưa hoàn thành sẽ bị hủy bỏ.`,
        isDangerous: true,
        confirmText: 'Xác nhận hủy',
        cancelText: 'Quay lại',
        onConfirm: async () => {
          setConfirmConfig(prev => ({ ...prev, isOpen: false }));
          await executeLifecycle(campaign, action);
        }
      });
      return;
    }
    await executeLifecycle(campaign, action);
  };

  const statusLabel: Record<CampaignStatus, string> = {
    draft: 'Bản nháp', preparing: 'Đang chuẩn bị nội dung', active: 'Đang chạy', paused: 'Tạm dừng', completed: 'Hoàn thành', cancelled: 'Đã hủy', failed: 'Có lỗi',
  };
  const activeSetupSteps = isSinglePost ? ['media'] : ['schedule', 'media'];
  const currentSetupStepIndex = activeSetupSteps.indexOf(setupStep);
  const duplicateDay = Object.keys(customSchedule).find(date => new Set(customSchedule[date]).size !== customSchedule[date].length);
  const tooSoon = allDatesInRange.find(date => (customSchedule[date] || postingTimes)
    .some(time => Date.parse(date + 'T' + time + ':00+07:00') < earliestTime));
  const scheduleError = isSinglePost ? '' : !dayCount || startDate < today ? 'Chọn ngày bắt đầu từ hôm nay và ngày kết thúc không sớm hơn ngày bắt đầu.'
    : dayCount > 93 ? 'Mỗi chiến dịch kéo dài tối đa 93 ngày.'
    : totalPosts > 450 ? 'Giảm số ngày hoặc số bài mỗi ngày để không vượt quá 450 bài.'
    : !totalPosts ? 'Chọn ít nhất một giờ đăng trong lịch chiến dịch.'
    : tooSoon ? 'Có giờ đăng ngày ' + displayDate(tooSoon) + ' đã qua hoặc còn dưới 15 phút. Hãy đổi giờ hoặc ngày bắt đầu.'
    : new Set(postingTimes).size !== postingTimes.length ? 'Các giờ đăng trong ngày không được trùng nhau.'
    : duplicateDay ? 'Giờ đăng bị trùng vào ngày ' + displayDate(duplicateDay) + '. Hãy sửa trong lịch từng ngày.'
    : '';
  const statusFilterOptions: StyledSelectOption[] = [
    { value: 'all', label: 'Tất cả trạng thái' },
    { value: 'draft', label: 'Bản nháp' },
    { value: 'preparing', label: 'Đang chuẩn bị nội dung' },
    { value: 'active', label: 'Đang chạy' },
    { value: 'paused', label: 'Tạm dừng' },
    { value: 'completed', label: 'Hoàn thành' },
    { value: 'cancelled', label: 'Đã hủy' },
    { value: 'failed', label: 'Có lỗi' },
  ];
  const postsPerDayOptions: StyledSelectOption[] = [1, 2, 3, 4, 5].map((value) => ({
    value: String(value),
    label: `${value} bài`,
  }));
  const getPlatformAccountSelect = (platform: 'Facebook' | 'TikTok' | 'Zalo') => {
    const platformIntegrations = integrations.filter((item) => item.platform === platform && item._id);
    const defaultLabel = platform === 'Facebook' && userProfile?.facebookIntegration?.isConnected
      ? userProfile.facebookIntegration.pageName || 'Facebook Page cá nhân'
      : platform === 'Facebook' && canUseLocalMockFacebookPage && platformIntegrations.length === 0
        ? 'Fanpage giả lập (local)'
        : platform === 'TikTok' && canUseLocalMockTikTokAccount && platformIntegrations.length === 0
          ? 'Tài khoản TikTok giả lập (local)'
          : null;
    const options: StyledSelectOption[] = [
      ...(defaultLabel ? [{ value: DEFAULT_ACCOUNT_OPTION_VALUE, label: defaultLabel }] : []),
      ...platformIntegrations.map((item) => ({
        value: item._id,
        label: item.displayName || item.username,
      })),
    ];
    const selectedValues = integrationIds[platform] || [];
    return {
      selectedValues,
      options,
      disabled: options.length === 0,
      placeholder: 'Chưa có tài khoản được kết nối',
      onChange: (nextValues: string[]) => {
        manuallySelectedIntegrations.current[platform] = true;
        setIntegrationIds((current) => ({
          ...current,
          [platform]: nextValues,
        }));
      },
    };
  };
  function videoSource(post: number) {
    const source = sources[post];
    return source?.kind === 'video' ? source.localFile : undefined;
  }
  function imageSource(post: number) {
    const source = sources[post];
    return source?.kind === 'image' ? source.localFile : undefined;
  }
  function openVideoEditor(post?: number) {
    const rows = pendingVideos ?? videoDrafts;
    const existing = rows.find(row => row.targets.split(',').map(Number).includes(post ?? 0));
    const target = post ?? (rows.length ? 0 : studioPosts.findIndex((_, i) => !assigned.videoLocks.has(i + 1)) + 1);
    const added: VideoDraft | undefined = target && !existing && !assigned.videoLocks.has(target)
      ? { key: crypto.randomUUID(), targets: String(target), style: imageSource(target) ? 'chalkboard-quiz' : 'amber-talk',
          slideImage: imageSource(target), preferImage: !!imageSource(target), notes: '', file: videoSource(target) } : undefined;
    setVideoKey(existing?.key ?? added?.key);
    if (existing && !existing.file && !existing.sourceId && !existing.sourceMedia && !existing.driveVideo && videoSource(target)) {
      setEditingVideos(rows.map(row => row === existing ? { ...row, file: videoSource(target) } : row));
    } else setEditingVideos(added ? [...rows, added] : rows);
  }
  function uploadButton(post: number, chooseSource?: () => void, visualCard?: boolean) {
    return <CampaignPostFiles chooseSource={chooseSource} post={post} label={studioPosts[post - 1]}
      platform={selectedPlatforms[(post - 1) % selectedPlatforms.length]} value={uploadedFiles}
      change={setUploadedFiles} locked={assigned.uploadLocks.get(post)} disabled={loading} visualCard={visualCard} />;
  }
  function saveVideoEditor() {
    if (!editingVideos) return;
    setPendingVideos(null);
    setVideoDrafts(editingVideos);
    setEditingVideos(null);
  }
  const showTimeline = setupStep === 'media' && !isSinglePost;
  const mediaPicker = (
    <section aria-label="Chọn chức năng media" className={cn('w-full min-w-0 space-y-3 empty:hidden', showTimeline && 'p-4 sm:px-6')}>
    {selectedPlatforms.includes('Zalo') && <p className="text-pretty text-sm tabular-nums text-on-surface-variant">
      Zalo OA dùng ảnh đầu tiên làm ảnh bìa. Mỗi ảnh tối đa 20 MB. Hệ thống tự nén xuống dưới 1 MB khi cần trước khi đăng.
      {integrations.some(item => item.isMock && integrationIds.Zalo?.includes(item._id)) && ' OA giả lập chỉ dùng để xem thử, không đăng bài thật.'}
    </p>}
    {!isSinglePost && !!Object.keys(aiChoices).length && autoTypes.length > 0 && <label className="flex min-h-10 items-center gap-2 text-sm">
      <input type="checkbox" className="size-4 accent-primary" checked={imageMode === 'ai'} disabled={loading}
        onChange={e => setImageMode(e.target.checked ? 'ai' : 'order')} />
      Dùng AI cho {autoTypes.length} bài chưa gán
    </label>}
    {studioTarget !== null && <CampaignStudioDialog draft={studioDraft} onDraft={setStudioDraft} autosave={autosave} sources={sources} initialPost={studioTarget} singlePost={isSinglePost} posts={studioPosts} platforms={selectedPlatforms}
      credits={studioCredits} canUseVisualTools={userProfile?.canUseAssistantVisualTools} plans={customPlans} fill={imageMode === 'ai'} ratio={studioImageRatio} types={aiMediaTypes} files={studioFiles} locked={studioLocks} canUseMarketingTools={canUseMarketingTools}
      close={() => { setStudioDraft(undefined); setStudioTarget(null); }}
      apply={(types, ratio, files, plans = {}, fill, stayOpen) => {
        setImageMode((isSinglePost ? files[1]?.length || plans[1] : fill) ? 'ai' : 'order');
        setPlansByLabel(Object.fromEntries(Object.values(plans).map(plan => [studioPosts[plan.post - 1], plan])));
        setStudioFiles(files);
        setStudioImageRatio(ratio);
        setAiChoices(Object.fromEntries(studioPosts.map((label, i) => [label, types[i]])));
        if (!stayOpen) { setStudioDraft(undefined); setStudioTarget(null); }
      }}
      />}
    {Object.keys(uploadedFiles).map(Number).filter(post => post > studioPosts.length).map(post =>
      <button key={post} type="button" className="block text-sm text-error underline" disabled={loading}
        onClick={() => setUploadedFiles(current => { const next = { ...current }; delete next[post]; return next; })}>
        Gỡ tệp của bài {post} đã nằm ngoài lịch
      </button>)}
    {!isSinglePost && videoDrafts.length > 0 && <button type="button" aria-haspopup="dialog" disabled={loading}
      onClick={() => openVideoEditor()} className="block min-h-9 text-sm font-medium text-primary hover:underline focus-visible:outline-2 focus-visible:outline-primary">
      Chỉnh sửa {videoDrafts.length} video
    </button>}
    {!!studioPlans.length && <p className="text-pretty text-xs text-on-surface-variant">
      {isSinglePost ? 'Đã lưu cấu hình. AI sẽ tạo media khi bạn bấm “Tạo bản nháp”.' : 'AI chỉ tạo media sau khi bạn xác nhận tạo chiến dịch.'}
    </p>}
    </section>
  );
  const channels = selectedPlatforms.map(platform => {
    const { selectedValues, options } = getPlatformAccountSelect(platform);
    const count = options.filter(option => selectedValues.includes(option.value)).length;
    return { platform, count };
  });
  const missingAccount = channels.some(({ count }) => count === 0);
  const quickConflict = quick && (pendingVideos?.length || Object.keys(plansByLabel).length !== Object.keys(customPlans).length ||
    suppliedPosts.some(post => post > totalPosts) || assigned.conflicts.size > 0);
  const quickInvalid = quick && (missingAccount || !!quickConflict);
  const availablePlatforms = (['Facebook', 'TikTok', 'Zalo'] as const).filter(platform =>
    platform !== 'Zalo' || integrations.some(item => item.platform === 'Zalo'));
  const channelPicker = (
    <div className="space-y-3 p-3">
      <div className={cn("grid gap-2", availablePlatforms.length === 3 ? 'grid-cols-3' : 'grid-cols-2')} role="group" aria-label="Nền tảng">
        {availablePlatforms.map(platform => {
          const selected = selectedPlatforms.includes(platform);
          return (
            <button key={platform} type="button" aria-pressed={selected} onClick={() => togglePlatform(platform)}
              className={cn('flex min-h-10 items-center justify-center gap-2 rounded-lg border p-2 text-sm focus-visible:border-primary focus-visible:outline-none',
                availablePlatforms.length === 3 && 'flex-col gap-1 px-1',
                selected ? 'border-primary bg-primary/10 text-on-surface' : 'border-outline-variant hover:bg-primary/5')}>
              <img src={platform === 'Facebook' ? '/marketing-suite/facebook-logo.svg' : platform === 'Zalo' ? '/marketing-suite/zalo-logo.svg' : '/marketing-suite/tiktok-logo.svg'}
                alt="" className={cn('size-4 object-contain', platform === 'TikTok' && '[.dark_&]:invert')} />
              {platform}
              {selected && availablePlatforms.length === 2 && <Check size={14} aria-hidden="true" />}
            </button>
          );
        })}
      </div>
      <div className="space-y-3">
        {selectedPlatforms.map((platform) => {
          const accountSelect = getPlatformAccountSelect(platform);
          const fieldLabel = platform === 'Facebook' ? 'Facebook Page' : platform === 'Zalo' ? 'Zalo OA' : 'Kênh TikTok';
          return (
            <div key={platform}>
              <span className="mb-1.5 block text-sm font-medium text-on-surface">{fieldLabel}</span>
              <SocialAccountMultiSelect
                ariaLabel={fieldLabel}
                selectedValues={accountSelect.selectedValues}
                options={accountSelect.options}
                placeholder={accountSelect.placeholder}
                disabled={accountSelect.disabled}
                onChange={accountSelect.onChange}
              />
            </div>
          );
        })}
      </div>
      <div className="flex items-center justify-between gap-3 border-t border-outline-variant pt-2">
        <p role="status" className="text-xs text-on-surface-variant">
          {missingAccount ? 'Chọn tài khoản cho từng nền tảng.' : isSinglePost ? 'Chọn một nền tảng.' : 'Có thể chọn cả hai nền tảng.'}
        </p>
        <button type="button" disabled={missingAccount} onClick={() => setShowChannels(false)}
          className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-on-primary focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50">Xong</button>
      </div>
    </div>
  );
  const promptComposer = <CampaignPromptBox
    briefError={briefWarning ? briefError : ''}
    setPrompt={value => {
      setBriefWarning(null);
      setPrompt(value);
    }}
    channels={channels}
    channelPicker={channelPicker}
    channelsOpen={showChannels}
    onChannelsOpenChange={setShowChannels}
    singlePost={isSinglePost}
    promptInput={promptInput}
    onQuickSetup={() => openSetup(true)}
    onToggleMode={() => {
      setSinglePost(!isSinglePost);
      if (!isSinglePost) setSelectedPlatforms([selectedPlatform]);
    }}
    placeholder={chatCampaign ? 'Mô tả chiến dịch mới bạn muốn tạo...' : undefined} prompt={prompt} uploadedDocName={uploadedDocName} uploadedImageBase64={uploadedImageBase64} loadingDoc={loadingDoc} isDragging={isDragging} handleDragOver={handleDragOver} handleDragLeave={handleDragLeave} handleDrop={handleDrop} handleRemoveDocument={handleRemoveDocument} onSend={() => openSetup(false)} sending={loading} variant={chatMessages.length === 0 ? 'landing' : 'conversation'} />;

  return (
    <div className="relative flex h-full min-h-0 flex-1 gap-2 overflow-hidden bg-surface font-sans text-on-surface">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-surface-container-lowest bg-surface-container-lowest">
        <section className={cn('relative flex min-h-0 min-w-0 flex-1 flex-col px-4 pb-4 pt-5 sm:px-8 sm:pb-5 sm:pt-6', chatMessages.length === 0 ? 'campaign-chat-home-canvas' : 'bg-surface-container-lowest')}>
          <div className="mb-3 flex shrink-0 flex-wrap items-center justify-end gap-2">
            {!showSetup && draftNotice}
            <button
              type="button"
              onClick={startNewConversation}
              disabled={loading || loadingDoc}
              className="inline-flex min-h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-transparent bg-primary px-2.5 py-1.5 text-xs font-medium text-on-primary shadow-xs enabled:hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Plus size={15} aria-hidden="true" />
              Tạo chiến dịch mới
            </button>
            <button
              type="button"
              onClick={() => setHistoryOpen((prev) => !prev)}
              aria-expanded={historyOpen}
              aria-haspopup="dialog"
              aria-label="Lịch sử chiến dịch"
              title="Lịch sử chiến dịch"
              className={cn(
                'inline-flex min-h-9 cursor-pointer items-center whitespace-nowrap gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium shadow-xs focus-visible:outline-2 focus-visible:outline-primary',
                historyOpen
                  ? 'border-primary bg-primary/10 text-primary'
                  : 'border-outline-variant bg-surface-container-lowest text-on-surface hover:bg-surface-container-low',
              )}
            >
              <History size={15} aria-hidden="true" className="shrink-0" />
              <span>Lịch sử</span>
              {loadingCampaigns ? (
                <Loader2 size={12} aria-hidden="true" className="animate-spin text-primary" />
              ) : (
                <span className="rounded-full bg-surface-container-low px-1.5 py-0.5 text-xs leading-none tabular-nums text-on-surface-variant">
                  {totalCampaigns}
                </span>
              )}
            </button>
          </div>
          {!showSetup && (loading || creationError) && <div className={cn('mb-3 flex shrink-0 items-start justify-between gap-3 rounded-lg border px-3 py-2 text-sm',
            creationError ? 'border-error/40 bg-error/5 text-error' : 'border-outline-variant bg-surface-container-low text-on-surface')}>
            <p role={creationError ? 'alert' : 'status'} className="min-w-0 text-pretty">{creationError || creationProgress || 'Đang xử lý yêu cầu tạo…'}</p>
            <button ref={creationStatusAction} type="button" onClick={() => setShowSetup(true)}
              className="shrink-0 rounded-md px-2 py-1 font-medium text-primary hover:bg-primary/10 focus-visible:outline-2 focus-visible:outline-primary">
              {creationError ? 'Mở chi tiết' : 'Xem tiến độ'}
            </button>
          </div>}
          <div ref={chatLog} role="log" aria-label="Trò chuyện với iGen AI" className={cn('relative mx-auto min-h-0 w-full max-w-4xl flex-1 overflow-y-auto overscroll-contain', chatMessages.length === 0 ? 'flex flex-col' : 'space-y-6 pb-5')} aria-live="polite">
            {chatMessages.length === 0 && (
              <div className="relative mx-auto flex min-h-full w-full max-w-[840px] flex-1 flex-col items-center justify-center gap-[18px] py-12 text-center">
                <h2 className="campaign-welcome-title relative text-balance text-on-surface">Bạn muốn tạo chiến dịch gì?</h2>
                <p className="sr-only">Mô tả sản phẩm, khách hàng và mục tiêu. Bạn có thể gửi tài liệu hoặc ảnh kèm theo.</p>

                <div className="w-full max-w-[780px] text-left">{promptComposer}</div>
              </div>
            )}
            {chatMessages.map((message, index) => {
              if (message.role === 'user') return (
                <div key={index} className="flex justify-end">
                  <p className="max-w-full whitespace-pre-wrap break-words rounded-2xl rounded-tr-md bg-primary/10 px-4 py-3 text-sm leading-relaxed sm:max-w-2xl">
                    <span className="sr-only">Bạn viết </span>{message.text}
                  </p>
                </div>
              );
              const campaign = chatCampaign?._id === message.campaignId ? chatCampaign : null;
              const single = campaign?.campaignType === 'single';
              const latest = index === chatMessages.length - 1;
              return (
                <article key={index} className="flex items-start gap-3 text-sm leading-6 text-on-surface">
                  <span className="grid size-8 shrink-0 place-items-center rounded-full bg-primary/10 text-primary">
                    <IgenAiIcon size={18} />
                  </span>
                  <div className="min-w-0 max-w-2xl space-y-2 break-words">
                    <h3 className="pt-1 font-semibold">iGen AI</h3>
                    {campaign && message.created && <>
                      <p className="text-pretty">
                        Mình đã tạo {single ? 'bản nháp' : 'kế hoạch cho chiến dịch'} <strong>“{campaign.title}”</strong>{single && <> trên {campaign.platforms.join(' và ')}</>}.
                      </p>
                      {!single && <p className="text-pretty tabular-nums">
                        Kế hoạch gồm <strong>{campaign.statistics.totalSlots} bài</strong> trên <strong>{campaign.platforms.join(' và ')}</strong>,{' '}
                        {campaign.startDate === campaign.endDate
                          ? <>đăng ngày <strong>{displayDate(campaign.startDate)}</strong></>
                          : <>từ <strong>{displayDate(campaign.startDate)}</strong> đến <strong>{displayDate(campaign.endDate)}</strong></>}.
                      </p>}
                    </>}
                    {message.text && <p className="whitespace-pre-wrap text-pretty">{message.text}</p>}
                    {campaign && latest && <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1">
                      <button type="button" aria-haspopup="dialog" onClick={() => setSelectedCampaignId(campaign._id)}
                        className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-primary/40 bg-primary/10 px-3 text-sm font-semibold text-on-surface hover:bg-primary/15 focus-visible:outline-2 focus-visible:outline-primary">
                        {single ? 'Xem chi tiết bài đăng' : 'Xem chi tiết chiến dịch'} <ArrowRight size={16} className="text-primary" aria-hidden="true" />
                      </button>
                      <span className="text-xs text-on-surface-variant">{campaign.waitingForIgenCut ? 'Chờ iGenCut' : statusLabel[campaign.status]}</span>
                    </div>}
                  </div>
                </article>
              );
            })}
          </div>
          {chatMessages.length > 0 && <div className="relative mx-auto w-full max-w-4xl shrink-0 pt-2">

            {promptComposer}
            <p className="sr-only">Enter để gửi · Shift + Enter để xuống dòng</p>
          </div>}
        </section>

      </div>

      {videoReady && editingVideos && <CampaignVideoEditor allowMissingSource sourceForPost={videoSource} imageForPost={imageSource} initialKey={videoKey} onActiveChange={setVideoKey} autosave={autosave} rows={editingVideos} locked={assigned.videoLocks} labels={studioPosts} brief={initialBrief} busy={loading}
        change={rows => setEditingVideos(rows.map(row => {
          const slideImage = imageSource(Number(row.targets.split(',')[0]));
          return row.slideImage === slideImage ? row : {...row, slideImage, preferImage:!!slideImage};
        }))} save={saveVideoEditor}
        close={() => { setPendingVideos(editingVideos); setEditingVideos(null); }}
        cancel={() => { setPendingVideos(null); setEditingVideos(null); }} />}
      {showSetup && <MarketingDialog open labelledBy="campaign-setup-title" onClose={() => { if (loading) hideSetupDuringCreation(); else closeSetup(); }} className="p-2 sm:p-4">
        <section className={cn('max-h-full w-full overflow-hidden rounded-2xl border border-outline-variant bg-surface-container-lowest text-on-surface shadow-xl [&_button:focus-visible]:outline-2 [&_button:focus-visible]:outline-primary',
          'flex flex-col', !quick ? 'max-w-4xl' : 'max-w-2xl')}>
          <header className={cn('shrink-0 border-b border-outline-variant p-4 sm:px-6', showTimeline ? 'space-y-3 py-3' : 'space-y-3.5')}>
            <div className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
                <span aria-hidden="true" className="h-5 w-1 shrink-0 rounded-full bg-primary" />
                <h2 id="campaign-setup-title" className="text-balance text-lg font-semibold">{quick ? (isSinglePost ? 'Thiết lập nhanh · Một bài' : 'Thiết lập nhanh · Nhiều bài') : isSinglePost ? 'Tạo bài đăng' : 'Tạo chiến dịch'}</h2>
                {draftNotice}
              </div>
              <button type="button" onClick={() => { if (loading) hideSetupDuringCreation(); else closeSetup(); }} aria-label="Đóng thiết lập" className="rounded-lg p-2 text-on-surface-variant hover:bg-surface-container focus-visible:outline-2 focus-visible:outline-primary"><X size={18} aria-hidden="true" /></button>
            </div>
            {!quick && activeSetupSteps.length > 1 && <ol aria-label="Các bước thiết lập" className="flex gap-2">
              {activeSetupSteps.map((step, index) => (
                <li key={step} aria-current={step === setupStep ? 'step' : undefined}
                  className={cn('flex flex-1 items-center gap-1.5 border-b-2 pb-2 text-xs font-medium sm:gap-2 sm:text-sm',
                    index <= currentSetupStepIndex ? 'border-primary text-on-surface' : 'border-outline-variant text-on-surface-variant')}>
                  <span className={cn('grid size-6 shrink-0 place-items-center rounded-full tabular-nums',
                    index <= currentSetupStepIndex ? 'bg-primary text-on-primary' : 'bg-surface-container')}>
                    {index < currentSetupStepIndex ? <Check size={14} aria-label="Đã xong" /> : index + 1}
                  </span>
                  {step === 'schedule' ? 'Lịch đăng' : 'Ảnh & video'}
                </li>
              ))}
            </ol>}
          </header>
          <div key={setupStep} className="min-h-0 overflow-y-auto overscroll-contain">
          <div className={cn('min-w-0 space-y-4', !showTimeline && 'p-4 sm:px-6')}>
            {!quick && !showTimeline && <h3 aria-live="polite" className="text-balance text-base font-semibold">{setupStep === 'schedule' ? 'Chọn ngày và giờ đăng' : 'Chuẩn bị ảnh và video'}</h3>}
            {setupStep !== 'media' && <fieldset disabled={loading} className="min-w-0 space-y-4">
                {!isSinglePost && <>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <span className="mb-1.5 block text-sm font-medium text-on-surface">Ngày bắt đầu</span>
                      <DateInput24
                        ariaLabel="Ngày bắt đầu"
                        required
                        min={today}
                        value={startDate}
                        onChange={(nextStart) => {
                          setStartDate(nextStart);
                          if (nextStart && endDate && nextStart > endDate) setEndDate(nextStart);
                        }}
                      />
                    </div>
                    <div>
                      <span className="mb-1.5 block text-sm font-medium text-on-surface">Ngày kết thúc</span>
                      <DateInput24
                        ariaLabel="Ngày kết thúc"
                        required
                        min={startDate || today}
                        value={endDate}
                        onChange={setEndDate}
                      />
                    </div>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <span className="mb-1.5 block text-sm font-medium text-on-surface">Số bài mỗi ngày</span>
                      <StyledSelect
                        ariaLabel="Số bài mỗi ngày"
                        value={String(postsPerDay)}
                        options={postsPerDayOptions}
                        onChange={(value) => changePostsPerDay(Number(value))}
                      />
                    </div>
                    <div>
                      <p className="mb-1.5 text-sm font-medium">Giờ đăng</p>
                      <div className={cn('grid gap-2', postingTimes.length > 1 && 'grid-cols-2')}>
                        {postingTimes.map((time, index) => (
                          <TimeInput24
                            key={index}
                            value={time}
                            onChange={(newTime) => setPostingTimes((current) => current.map((item, itemIndex) => itemIndex === index ? newTime : item))}
                            ariaLabel={`Giờ đăng bài ${index + 1}`}
                            variant="compact"
                            className="w-full"
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                </>}
                {quick && <div className="space-y-1.5">
                  {!isTikTokOnly && autoTypes.length > 0 && <>
                    <p className="text-sm font-medium">{quickMediaLabel}</p>
                    <StyledSelect ariaLabel={quickMediaLabel} value={quickVideo ? 'video' : imageRatio}
                      onChange={value => setQuickMedia(value as typeof quickMedia)}
                      options={[
                        { value: '1:1', label: 'Ảnh vuông · 1:1' },
                        { value: '9:16', label: 'Ảnh dọc · 9:16' },
                        { value: '16:9', label: 'Ảnh ngang · 16:9' },
                        ...(selectedPlatforms.includes('Facebook') ? [{ value: 'video', label: 'Video dọc · 9:16 · Theo kịch bản · 720p' }] : []),
                      ]} />
                  </>}
                  {isTikTokCampaign && <p className="text-pretty text-xs text-on-surface-variant">{autoTypes.length ? 'TikTok dùng video dọc theo kịch bản, 720p và cần xác nhận trước khi đăng.' : 'Bạn cần xác nhận video trước khi đăng lên TikTok.'}</p>}
                  {quickVideo && selectedPlatforms.includes('Zalo') && <p className="text-xs text-on-surface-variant">Zalo OA dùng ảnh vuông 1:1.</p>}
                  {(suppliedPosts.length > 0 || Object.keys(customPlans).length > 0) && <p className="text-xs tabular-nums text-on-surface-variant">Giữ media và cấu hình đã chọn cho {suppliedPosts.length + Object.keys(customPlans).length} bài.</p>}
                </div>}
                {isSinglePost ? !isTikTokOnly && <p className="text-pretty text-sm text-on-surface-variant">
                  AI sẽ viết bài để bạn xem và chỉnh sửa. Bài chỉ được đăng sau khi bạn bấm “Khởi chạy”.
                </p> : (
                  <div className="space-y-2.5 pt-1">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      {isTikTokOnly ? (!quick && <p className="text-sm text-on-surface-variant">Mỗi video TikTok cần bạn xác nhận trước khi đăng.</p>) : (
                        <label className="flex cursor-pointer items-center gap-2 text-sm">
                          <input type="checkbox" checked={publishMode === 'auto'} onChange={event => setPublishMode(event.target.checked ? 'auto' : 'manual')} className="size-4 accent-primary" />
                          Tự động đăng {isTikTokCampaign ? 'các bài ngoài TikTok ' : ''}theo lịch khi nội dung sẵn sàng
                        </label>
                      )}
                      {(!quick || !!Object.keys(customSchedule).length) && <button type="button" aria-haspopup="dialog" disabled={!dayCount || dayCount > 93} onClick={() => setShowCustomSchedule(true)}
                        className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-outline-variant bg-surface-container-lowest px-3 py-2 text-sm font-medium text-on-surface transition-colors hover:bg-surface-container-low disabled:opacity-50">
                        <CalendarClock size={16} aria-hidden="true" className="text-primary" />
                        Tùy chỉnh lịch từng ngày
                        {!!Object.keys(customSchedule).length && ' (' + Object.keys(customSchedule).length + ')'}
                      </button>}
                    </div>
                    {quick && canUseText && (
                      <label className="flex w-fit cursor-pointer items-center gap-2 text-pretty text-sm">
                        <input type="checkbox" checked={textOnly} disabled={loading} className="size-4 shrink-0 accent-primary focus-visible:outline-2 focus-visible:outline-primary"
                          onChange={event => setTextOnly(event.target.checked)} />
                        <span className="flex flex-wrap items-baseline gap-x-1.5">
                          <span>Chỉ đăng văn bản</span>
                          <span aria-hidden="true" className="text-outline">·</span>
                          <span className="text-xs text-on-surface-variant">Bài Facebook chưa có ảnh/video</span>
                        </span>
                      </label>
                    )}
                  </div>
                )}
                {isSinglePost && quick && canUseText && (
                  <label className="flex w-fit cursor-pointer items-center gap-2 text-pretty text-sm">
                    <input type="checkbox" checked={textOnly} disabled={loading} className="size-4 shrink-0 accent-primary focus-visible:outline-2 focus-visible:outline-primary"
                      onChange={event => setTextOnly(event.target.checked)} />
                    Chỉ đăng văn bản trên Facebook
                  </label>
                )}
                {showCustomSchedule && dayCount > 0 && <CampaignDailyScheduleDialog
                  dates={allDatesInRange} defaults={postingTimes} value={customSchedule}
                  onClose={() => setShowCustomSchedule(false)}
                  onApply={next => { setCustomSchedule(next); setShowCustomSchedule(false); }}
                />}
            </fieldset>}
            {setupStep === 'media' && <>
              {isSinglePost && isTikTokCampaign && <p className="text-pretty text-sm text-on-surface-variant">Bạn cần xác nhận video trước khi đăng lên TikTok.</p>}
              {mediaPicker}
            </>}
          </div>
          {setupStep === 'media' && <CampaignMediaOverview
                sources={sources} videoRows={videoRows} changeSource={(post, value) => {
                  if (videoRows.has(post)) {
                    const key = crypto.randomUUID();
                    setVideoDrafts(rows => replaceVideoSource(rows, post, key, value?.localFile));
                    setPendingVideos(rows => rows && replaceVideoSource(rows, post, key, value?.localFile));
                  }
                  const label = studioPosts[post - 1];
                  if (customPlans[post]?.tool === 'image') {
                    setPlansByLabel(current => {
                      const plan = current[label];
                      if (plan?.tool !== 'image') return current;
                      return { ...current, [label]: { ...plan, refs: value?.reference ? [value.reference] : undefined } };
                    });
                  }
                  setSources(current => {
                    const next = { ...current };
                    if (value) next[post] = value;
                    else delete next[post];
                    return next;
                  });
                }}
                weeks={mediaWeeks()} schedule={schedule} platforms={selectedPlatforms} upload={uploadButton}
                locked={assigned.studioLocks}
                posts={studioPosts} owners={assigned.owners} files={postFiles} plans={studioPlans} custom={customPlans}
                credits={studioCredits} busy={loading} single={isSinglePost} textOnly={textOnly} openStudio={setStudioTarget} editVideo={openVideoEditor}
                remove={post => {
                  const update = uploadedFiles[post] ? setUploadedFiles : setStudioFiles;
                  update(current => { const next = { ...current }; delete next[post]; return next; });
                  if (isSinglePost) setImageMode('order');
                }} />}
          </div>
          <footer className="shrink-0 space-y-3 border-t border-outline-variant p-4 sm:px-6">
            {creationProgress && <p role="status" className="text-pretty text-sm tabular-nums text-on-surface">{creationProgress}</p>}
            {creationError && <p role="alert" className="text-pretty wrap-anywhere text-sm text-error">{creationError}</p>}
            {quickInvalid && <p role="status" className="text-pretty text-sm text-on-surface-variant">
              {quickConflict ? 'Có bản nháp hoặc media chưa khớp lịch. Hãy kiểm tra trong thiết lập chi tiết.' :
                'Đóng thiết lập và chọn lại tài khoản ở nút nền tảng.'}
            </p>}
            {!isSinglePost && (scheduleError || (!quick && setupStep !== 'media' && (!!mediaCount || Object.keys(sources).length > 0))) && <div role="status" className="text-sm tabular-nums">
              {scheduleError && <p className="text-pretty text-error">{scheduleError}</p>}
              {!quick && (!!mediaCount || Object.keys(sources).length > 0) && <p className="text-xs text-on-surface-variant">Tệp đã chọn được giữ theo số thứ tự bài. Kiểm tra lại ở bước tiếp theo nếu bạn đổi lịch.</p>}
            </div>}
            {setupStep === 'media' && needsVideo && <p role="status" className="text-pretty text-sm text-on-surface-variant">Thêm video nguồn cho bài {Array.from(videoRows).filter(([, row]) => !hasVideoSource(row)).map(([post]) => post).join(', ')} để {isSinglePost ? 'tạo bài đăng' : 'tạo chiến dịch'}.</p>}
            {!quick && setupStep === 'media' && canUseText && (
              <label className="flex min-h-10 w-fit items-center gap-2 text-pretty text-sm">
                <input type="checkbox" checked={textOnly} disabled={loading} className="size-4 shrink-0 accent-primary focus-visible:outline-2 focus-visible:outline-primary"
                  onChange={event => setTextOnly(event.target.checked)} />
                {isSinglePost ? 'Chỉ đăng văn bản trên Facebook' : (
                  <span className="flex flex-wrap items-baseline gap-x-1.5">
                    <span>Chỉ đăng văn bản</span>
                    <span aria-hidden="true" className="text-outline">·</span>
                    <span className="text-xs text-on-surface-variant">Bài Facebook chưa có ảnh/video</span>
                  </span>
                )}
              </label>
            )}
            <div className={cn('flex flex-wrap items-center justify-between gap-3', showTimeline && '[&>div:last-child]:ml-auto')}>
              <div className="flex flex-wrap items-center gap-2">
                {!isSinglePost && (quick || setupStep === 'schedule') && !scheduleError && !loading && (
                  <p role="status" className="flex items-center gap-2 text-sm tabular-nums text-on-surface">
                    <CalendarClock size={17} aria-hidden="true" className="text-primary" />
                    <span>{dayCount} ngày · <strong>{totalPosts} bài đăng</strong></span>
                  </p>
                )}
                {(loading || (!quick && currentSetupStepIndex > 0)) && <button type="button" onClick={() => loading ? hideSetupDuringCreation() : setSetupStep('schedule')}
                  className="shrink-0 rounded-lg border border-outline-variant px-4 py-2 text-sm font-medium hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-primary">
                  {loading ? 'Ẩn' : 'Quay lại'}
                </button>}
                {showTimeline && studioPosts.some((_, i) => !videoWithoutAI(sources[i + 1])) && <button type="button" aria-haspopup="dialog" disabled={loading} onClick={() => setStudioTarget(0)}
                  className="inline-flex items-center gap-2 rounded-lg border border-primary/40 bg-primary/10 px-3 py-2 text-sm font-semibold text-on-surface hover:bg-primary/15 disabled:opacity-50">
                  <IgenAiIcon size={16} className="text-primary" />Tạo nội dung AI hàng loạt
                </button>}
              </div>
              {setupStep !== 'schedule' ? (
                <CampaignCreateAction onCredits={setStudioCredits} input={buildCampaignInput()} loading={loading} scheduleInvalid={!!scheduleError || quickInvalid || needsVideo}
                  label={isSinglePost ? 'Tạo bản nháp' : 'Tạo chiến dịch'}
                  onCreate={handleCreateCampaign} />
              ) : (
                <button type="button" disabled={loading || !!scheduleError} onClick={() => setSetupStep('media')}
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-on-primary enabled:hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50">
                  Chọn ảnh và video <ArrowRight size={16} aria-hidden="true" />
                </button>
              )}
            </div>
          </footer>
        </section>
      </MarketingDialog>}

      {historyOpen && (
        <ErpModal native title="Lịch sử chiến dịch" maxWidth="max-w-2xl" onClose={closeHistory}>
          <div className="grid gap-2 sm:grid-cols-3">
            <input ref={searchRef} type="search" maxLength={100} aria-label="Tìm theo tên chiến dịch"
              placeholder="Tìm theo tên chiến dịch" value={search} onChange={event => setSearch(event.target.value)}
              className="h-9 min-w-0 rounded-lg border border-outline-variant bg-surface-container-lowest px-3 text-sm text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:outline-none sm:col-span-2" />
            <StyledSelect ariaLabel="Lọc theo trạng thái" value={filterStatus} options={statusFilterOptions}
              onChange={value => setFilterStatus(value as 'all' | CampaignStatus)} className="h-9" />
          </div>
          <fieldset className="grid min-w-0 grid-cols-2 gap-2">
            <legend className="sr-only">Lọc theo ngày tạo chiến dịch</legend>
            <div className="min-w-0">
              <span className="mb-1 block text-xs font-medium text-on-surface-variant">Ngày tạo từ</span>
              <DateInput24 ariaLabel="Ngày tạo từ" value={createdFrom} onChange={setCreatedFrom} max={createdTo || undefined}
                className="rounded-lg border-outline-variant! bg-surface-container-lowest! focus-within:border-primary! focus-within:ring-0!" />
            </div>
            <div className="min-w-0">
              <span className="mb-1 block text-xs font-medium text-on-surface-variant">Đến ngày</span>
              <DateInput24 ariaLabel="Ngày tạo đến" value={createdTo} onChange={setCreatedTo} min={createdFrom || undefined}
                className="rounded-lg border-outline-variant! bg-surface-container-lowest! focus-within:border-primary! focus-within:ring-0!" />
            </div>
          </fieldset>
          <div className="flex items-center justify-between gap-2 text-sm text-on-surface-variant">
            <span role="status" className="tabular-nums">
              {loadingCampaigns ? 'Đang tải chiến dịch…' : listError ? '' : totalCampaigns + ' chiến dịch'}
            </span>
            {hasHistoryFilters && (
              <button type="button" onClick={resetFilters} className="rounded-lg px-2 py-1 font-medium text-on-surface hover:bg-surface-container focus-visible:outline-2 focus-visible:outline-primary">Xóa bộ lọc</button>
            )}
          </div>
          {listError ? (
            <div role="alert" className="text-pretty text-sm text-error">{listError}
              <button type="button" className="ml-2 underline" onClick={() => void loadCampaigns(1)}>Thử lại</button>
            </div>
          ) : !loadingCampaigns && (campaigns.length === 0 ? (
            <p className="py-8 text-center text-pretty text-sm text-on-surface-variant">
              {hasHistoryFilters ? 'Không tìm thấy chiến dịch phù hợp. Hãy thử xóa bộ lọc.' : 'Chưa có chiến dịch nào. Nhập ý tưởng ở khung tạo chiến dịch để bắt đầu.'}
            </p>
          ) : (
            <>
              <ul className="max-h-[50dvh] space-y-2 overflow-y-auto overscroll-contain">
                {campaigns.map(campaign => (
                  <li key={campaign._id}>
                    <CampaignItem campaign={campaign} statusLabel={statusLabel} onOpenDetail={setSelectedCampaignId}
                      onDelete={() => { setDeleteError(''); setToDelete(campaign); }}
                      onLifecycle={handleLifecycle} compact selected={chatCampaign?._id === campaign._id} />
                  </li>
                ))}
              </ul>
              {totalPages > 1 && (
                <div className="mt-3 flex select-none items-center justify-center gap-2 border-t border-outline-variant pt-3">
                  <button
                    type="button"
                    onClick={() => void loadCampaigns(currentPage - 1)}
                    disabled={currentPage === 1}
                    className="cursor-pointer rounded-lg border border-outline-variant px-2 py-1 text-xs font-medium text-on-surface hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50"
                  >
                    Trang trước
                  </button>
                  <span className="text-xs font-medium tabular-nums text-on-surface-variant">
                    Trang {currentPage} / {totalPages}
                  </span>
                  <button
                    type="button"
                    onClick={() => void loadCampaigns(currentPage + 1)}
                    disabled={currentPage === totalPages}
                    className="cursor-pointer rounded-lg border border-outline-variant px-2 py-1 text-xs font-medium text-on-surface hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50"
                  >
                    Trang sau
                  </button>
                </div>
              )}
            </>
          ))}
        </ErpModal>
      )}

      {toDelete && (
        <ConfirmDialog native appearance="erp" isOpen title="Xóa chiến dịch?" confirmLabel="Xóa chiến dịch"
          description={'Chiến dịch “' + toDelete.title + '” sẽ bị xóa khỏi lịch sử. Các lịch chưa đăng sẽ bị hủy. Bài đã đăng trên mạng xã hội vẫn được giữ nguyên.'}
          error={deleteError} isSubmitting={deleting} onClose={() => setToDelete(null)} onConfirm={deleteCampaign} />
      )}

      <CampaignDetailModal
        canUseVisualTools={userProfile?.canUseAssistantVisualTools}
        canUseMarketingTools={canUseMarketingTools}
        isOpen={Boolean(selectedCampaignId)}
        onClose={() => setSelectedCampaignId(null)}
        loadingDetail={loadingDetail}
        campaignDetail={campaignDetail}
        statusLabel={statusLabel}
        slotStatusColors={{
          planned: 'bg-slate-100 text-slate-700 border-slate-200',
          queued: 'bg-blue-50 text-blue-755 border-blue-200',
          generating: 'bg-indigo-50 text-indigo-700 border-indigo-200 animate-pulse',
          researching: 'bg-teal-50 text-teal-700 border-teal-200 animate-pulse',
          writing: 'bg-violet-50 text-violet-750 border-violet-200 animate-pulse',
          scoring: 'bg-purple-50 text-purple-700 border-purple-200 animate-pulse',
          awaiting_assets: 'bg-amber-50 text-amber-700 border-amber-200',
          generating_media: 'bg-pink-50 text-pink-700 border-pink-200 animate-pulse',
          verifying: 'bg-cyan-50 text-cyan-700 border-cyan-200 animate-pulse',
          pending_approval: 'bg-tertiary-container text-on-tertiary-container border-tertiary',
          ready_to_publish: 'bg-teal-50 text-teal-755 border-teal-200',
          publishing: 'bg-yellow-50 text-yellow-700 border-yellow-200 animate-pulse',
          published: 'bg-green-50 text-green-700 border-green-200',
          failed: 'bg-red-50 text-red-755 border-red-200',
          cancelled: 'bg-slate-150 text-slate-500 border-slate-200',
          skipped: 'bg-gray-150 text-gray-500 border-gray-200',
          retrying: 'bg-orange-50 text-orange-700 border-orange-200 animate-pulse',
          needs_attention: 'bg-amber-50 text-amber-700 border-amber-200',
        }}
        slotStatusLabel={{
          planned: 'Lên kế hoạch',
          queued: 'Trong hàng đợi',
          generating: 'AI đang hình thành ý tưởng...',
          researching: 'AI đang phân tích xu hướng...',
          writing: 'AI đang viết bài...',
          scoring: 'AI đang đánh giá chất lượng...',
          awaiting_assets: 'Chờ bổ sung media',
          generating_media: 'AI đang chuẩn bị media...',
          verifying: 'Đang chuẩn bị đăng',
          pending_approval: 'Chờ duyệt',
          ready_to_publish: 'Sẵn sàng đăng',
          publishing: 'Đang kết nối nền tảng để đăng...',
          published: 'Đã đăng thành công',
          failed: 'Thất bại',
          cancelled: 'Đã hủy',
          skipped: 'Đã bỏ qua',
          retrying: 'AI đang viết bài...',
          needs_attention: 'Cần chú ý',
        }}
        onActivate={async (campaignId) => {
          const result = await marketingCampaignService.activate(campaignId);
          setCampaigns((current) => current.map((item) => item._id === result.campaign._id ? result.campaign : item));
          setChatCampaign((current) => current?._id === result.campaign._id ? result.campaign : current);
          const launchMessage = result.campaign.campaignType === 'single'
            ? result.campaign.platforms.includes('TikTok') ? 'Đã khởi chạy. Bạn cần xác nhận video trước khi đăng lên TikTok.' : 'Đã khởi chạy. Bài sẽ được đăng khi sẵn sàng.'
            : 'Chiến dịch đã khởi chạy. Các bài sẵn sàng sẽ được đăng theo lịch.';
          setChatMessages((current) => chatCampaign?._id === result.campaign._id
            ? [...current, { role: 'assistant', text: launchMessage, campaignId }]
            : current);
          const detail = await marketingCampaignService.detail(campaignId);
          setCampaignDetail({ campaign: detail.campaign, slots: detail.slots as CampaignSlot[] });
          toast.success(launchMessage);
          void loadCampaigns(1);
        }}
        onRetrySlot={async (campaignId, slotId) => {
          setCampaignDetail(prev => {
            if (!prev) return null;
            return {
              ...prev,
              slots: prev.slots.map(s => s._id === slotId ? { ...s, status: 'planned', errorMessage: undefined } : s)
            };
          });
          try {
            await marketingCampaignService.retrySlot(campaignId, slotId);
            toast.success('Đã đặt lại slot để thử lại.');
            const res = await marketingCampaignService.detail(campaignId);
            setCampaignDetail({ campaign: res.campaign, slots: res.slots as CampaignSlot[] });
          } catch (error: unknown) {
            toast.error(error instanceof Error ? error.message : 'Không thể thử lại slot.');
          }
        }}
        onRetryAll={async (campaignId) => {
          try {
            const result = await marketingCampaignService.retryAllSlots(campaignId);
            toast.success(`Đã đặt lại ${result.retriedCount} slot để thử lại.`);
            const res = await marketingCampaignService.detail(campaignId);
            setCampaignDetail({ campaign: res.campaign, slots: res.slots as CampaignSlot[] });
          } catch (error: unknown) {
            toast.error(error instanceof Error ? error.message : 'Không thể thử lại các slot.');
          }
        }}
        onRefresh={async () => {
          if (selectedCampaignId) {
            const res = await marketingCampaignService.detail(selectedCampaignId);
            setCampaignDetail({ campaign: res.campaign, slots: res.slots as CampaignSlot[] });
          }
        }}
        onUpdateSlot={(slotId, updatedFields) => {
          setCampaignDetail(prev => {
            if (!prev) return null;
            return {
              ...prev,
              slots: prev.slots.map(s => s._id === slotId ? { ...s, ...updatedFields } : s)
            };
          });
        }}
      />

      {confirmConfig.isOpen && (
        <ErpModal native title={confirmConfig.title || 'Xác nhận'} maxWidth="max-w-sm" className="rounded-2xl" onClose={() => setConfirmConfig(prev => ({ ...prev, isOpen: false }))}>
            <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-on-surface-variant">{confirmConfig.message}</p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmConfig(prev => ({ ...prev, isOpen: false }))}
                className="cursor-pointer rounded-xl border border-outline-variant px-4 py-2 text-sm font-medium text-on-surface transition-colors hover:bg-surface-container-low"
              >
                {confirmConfig.cancelText || 'Hủy bỏ'}
              </button>
              <button
                type="button"
                onClick={confirmConfig.onConfirm}
                className={`cursor-pointer rounded-xl px-4 py-2 text-sm font-medium transition-colors ${confirmConfig.isDangerous ? 'bg-error text-on-error hover:bg-error/90' : 'bg-primary text-on-primary hover:bg-primary/90'
                  }`}
              >
                {confirmConfig.confirmText || 'Xác nhận'}
              </button>
            </div>
        </ErpModal>
      )}
    </div>
  );
}
