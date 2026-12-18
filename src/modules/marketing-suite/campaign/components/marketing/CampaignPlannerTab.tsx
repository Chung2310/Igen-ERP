import { ErpModal } from '../../../../../components/common/ErpModal';
import { cn } from '../../../../student-management/lib/utils';
import { Clapperboard } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarClock, History, Loader2, Sparkles, FolderOpen, Upload, Zap, Plus, X, Check, Rocket, ArrowRight } from 'lucide-react';
import { socialIntegrationService, SocialIntegration } from '../../../shared/services/socialIntegrationService';
import { CampaignStatus, marketingCampaignService, MarketingCampaignSummary } from '../../services/marketingCampaignService';
import { toast } from '../../../../../pages/Toast';
import { StyledSelect, type StyledSelectOption } from '../../../../../components/common/StyledSelect';
import { uploadEditorMedia } from '../../../shared/services/videoProjectMediaService';
import { DateInput24, TimeInput24 } from '../../../../../components/common/TimeInput24';
import CampaignPromptBox from './CampaignPromptBox';
import { CampaignPostFiles, copyDriveMedia, fileType, type PostFiles } from './CampaignIgenDrive';
import { RenderForm, renderInputs, type VideoDraft } from './CampaignRenderVideos';
import CampaignDetailModal, { CampaignSlot } from './CampaignDetailModal';
import CampaignItem from './CampaignItem';
import { SocialAccountMultiSelect } from './SocialAccountMultiSelect';

interface CampaignPlannerTabProps {
  userProfile?: {
    uid?: string;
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

export default function CampaignPlannerTab({ userProfile }: CampaignPlannerTabProps) {
  const today = useMemo(() => toDateInput(new Date()), []);
  const nextWeek = useMemo(() => {
    return addDaysToDateKey(today, 6);
  }, [today]);
  const [prompt, setPrompt] = useState('');
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(nextWeek);
  const [postsPerDay, setPostsPerDay] = useState(1);
  const [postingTimes, setPostingTimes] = useState(['09:00']);
  const [customSchedule, setCustomSchedule] = useState<Record<string, string[]>>({});
  const [showCustomSchedule, setShowCustomSchedule] = useState(false);
  const [customSchedulePage, setCustomSchedulePage] = useState(1);
  const [integrations, setIntegrations] = useState<SocialIntegration[]>([]);
  const [integrationIds, setIntegrationIds] = useState<Partial<Record<'Facebook' | 'TikTok', string[]>>>({});
  const manuallySelectedIntegrations = useRef<Partial<Record<'Facebook' | 'TikTok', boolean>>>({});
  const [selectedPlatforms, setSelectedPlatforms] = useState<Array<'Facebook' | 'TikTok'>>(['Facebook']);
  const selectedPlatform = selectedPlatforms[0] || 'Facebook';
  const hasSelectedPrimaryAccount = (integrationIds[selectedPlatform] || []).length > 0;
  const togglePlatform = (platform: 'Facebook' | 'TikTok') => {
    if (platform === 'TikTok' && !selectedPlatforms.includes('TikTok')) {
      setImageMode('order');
    }
    setSelectedPlatforms((current) => {
      if (creationMode === 'single') return [platform];
      if (current.includes(platform)) return current.length === 1 ? current : current.filter((item) => item !== platform);
      return [...current, platform];
    });
  };
  const [loading, setLoading] = useState(false);
  const [loadingCampaigns, setLoadingCampaigns] = useState(true);
  const [campaigns, setCampaigns] = useState<MarketingCampaignSummary[]>([]);
  const qualityMode = 'premium';
  const [publishMode, setPublishMode] = useState<'auto' | 'manual'>('manual');
  const [creationMode, setCreationMode] = useState<'single' | 'campaign' | null>(null);
  const [imageMode, setImageMode] = useState<'ai' | 'order'>('order');
  const [wizardStep, setWizardStep] = useState<1 | 2 | 3 | 4>(1);
  const [setupStep, setSetupStep] = useState<1 | 2 | 3>(1);
  const [showAdvancedSetup, setShowAdvancedSetup] = useState(false);
  const [videoDrafts,setVideoDrafts] = useState<VideoDraft[]>([]);
  const [editingVideos, setEditingVideos] = useState<VideoDraft[] | null>(null);
  const [videoError, setVideoError] = useState('');
  const [renderError,setRenderError] = useState('');
  const [showSetup, setShowSetup] = useState(false);
  const [initialBrief, setInitialBrief] = useState('');
  const [chatCampaign, setChatCampaign] = useState<MarketingCampaignSummary | null>(null);
  const [newConversationSelected, setNewConversationSelected] = useState(false);
  const [chatMessages, setChatMessages] = useState<Array<{ role: 'user' | 'assistant'; text: string; campaignId?: string }>>([]);
  const isSinglePost = creationMode === 'single';
  const isTikTokCampaign = selectedPlatforms.includes('TikTok');
  const isTikTokOnly = selectedPlatforms.length === 1 && selectedPlatforms[0] === 'TikTok';
  const canUseLocalMockFacebookPage = typeof window !== 'undefined'
    && ['localhost', '127.0.0.1', '::1'].includes(window.location.hostname);
  const canUseLocalMockTikTokAccount = typeof window !== 'undefined'
    && ['localhost', '127.0.0.1', '::1'].includes(window.location.hostname);
  const selectedAccountLabel = 'Tài khoản mạng xã hội nhận nội dung';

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
  const [uploadedTikTokVideo, setUploadedTikTokVideo] = useState<{ name: string; url: string } | null>(null);
  const [postFiles, setPostFiles] = useState<PostFiles>({});
  const mediaCount = Object.values(postFiles).flat().length;
  const [uploadingTikTokVideo, setUploadingTikTokVideo] = useState(false);
  const [tiktokUploadProgress, setTiktokUploadProgress] = useState(0);
  const tiktokVideoInputRef = useRef<HTMLInputElement>(null);

  // Pagination states
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCampaigns, setTotalCampaigns] = useState(0);
  const [filterStatus, setFilterStatus] = useState<'all' | CampaignStatus>('all');
  const [showHistoryDrawer, setShowHistoryDrawer] = useState(false);
  const historyToggleRef = useRef<HTMLButtonElement>(null);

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

  const closeHistoryDrawer = () => {
    setShowHistoryDrawer(false);
    historyToggleRef.current?.focus();
  };

  useEffect(() => {
    if (!showHistoryDrawer) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (selectedCampaignId || editingVideos || showSetup || confirmConfig.isOpen) return;
      event.preventDefault();
      closeHistoryDrawer();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showHistoryDrawer, selectedCampaignId, editingVideos, showSetup, confirmConfig.isOpen]);

  const filteredCampaigns = useMemo(() => {
    if (filterStatus === 'all') return campaigns;
    return campaigns.filter((item) => item.status === filterStatus);
  }, [campaigns, filterStatus]);

  // Polling for campaign list
  useEffect(() => {
    const hasActiveCampaign = campaigns.some(c => c.status === 'active' || c.waitingForIgenCut);
    if (!hasActiveCampaign) return;

    const interval = setInterval(() => {
      if (document.hidden) return; // Skip if tab is in background
      void loadCampaigns(currentPage);
    }, 120000); // 2 minutes

    return () => clearInterval(interval);
  }, [currentPage, campaigns]);

  // Polling for campaign detail modal
  useEffect(() => {
    if (!selectedCampaignId || !campaignDetail || campaignDetail.campaign.status !== 'active') return;

    const interval = setInterval(() => {
      if (document.hidden) return; // Skip if tab is in background
      marketingCampaignService.detail(selectedCampaignId)
        .then((res) => {
          setCampaignDetail({
            campaign: res.campaign,
            slots: res.slots as CampaignSlot[],
          });
        })
        .catch(console.error);
    }, 60000); // 60 seconds

    return () => clearInterval(interval);
  }, [selectedCampaignId, campaignDetail]);

  async function loadCampaigns(page = 1) {
    setLoadingCampaigns(true);
    try {
      const result = await marketingCampaignService.list(page, CAMPAIGNS_PER_PAGE);
      setCampaigns(result.campaigns);
      setTotalPages(result.pagination.totalPages);
      setTotalCampaigns(result.pagination.total);
      setCurrentPage(result.pagination.page);
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'Không thể tải danh sách chiến dịch.');
    } finally {
      setLoadingCampaigns(false);
    }
  }

  useEffect(() => {
    let active = true;
    void socialIntegrationService.getAccounts("marketing-campaigns").then((items) => {
      if (!active) return;
      const connected = items
        .filter((item) => item.isConnected && (item.platform === 'Facebook' || item.platform === 'TikTok'))
        .sort((first, second) => String(first._id || '').localeCompare(String(second._id || '')));
      setIntegrations(connected);
    }).catch(() => {
      if (active) setIntegrations([]);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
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
  }, [integrations, selectedPlatforms, userProfile?.facebookIntegration?.isConnected, canUseLocalMockFacebookPage, canUseLocalMockTikTokAccount]);

  useEffect(() => {
    void loadCampaigns(1);
  }, []);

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

  const handleDocumentUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      void processFile(file);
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

  const handleTikTokVideoUpload = async (file: File) => {
    const supportedTypes = new Set(['video/mp4', 'video/quicktime', 'video/webm']);
    const supportedExtensions = /\.(mp4|mov|webm)$/i;
    if (!supportedTypes.has(file.type) && !supportedExtensions.test(file.name)) {
      toast.warning('TikTok chỉ nhận video MP4, MOV hoặc WebM.');
      return;
    }
    if (file.size > 100 * 1024 * 1024) {
      toast.warning('Tải trực tiếp video tối đa 100 MB hoặc chọn video tối đa 200 MB từ iGen Drive.');
      return;
    }

    setUploadingTikTokVideo(true);
    setTiktokUploadProgress(0);
    try {
      const uploaded = await uploadEditorMedia(file, setTiktokUploadProgress);
      setUploadedTikTokVideo({ name: file.name, url: uploaded.url });
      setImageMode('order');
      toast.success('Đã tải video TikTok lên. Video sẽ được gắn vào bài này sau khi nội dung hoàn tất.');
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'Không thể tải video TikTok lên.');
    } finally {
      setUploadingTikTokVideo(false);
      setTiktokUploadProgress(0);
    }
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
    setVideoDrafts([]); setRenderError('');
    setChatCampaign(null);
    setNewConversationSelected(true);
    setChatMessages([]);
    manuallySelectedIntegrations.current = {};
    setIntegrationIds({});
    setPrompt('');
    setInitialBrief('');
    setUploadedDocName('');
    setUploadedDocText('');
    setUploadedImageBase64('');
    setUploadedTikTokVideo(null);
    setPostFiles({});
    setShowSetup(false);
    setShowAdvancedSetup(false);
    setSetupStep(1);
    setSelectedCampaignId(null);
    setWizardStep(2);
    setCreationMode(null);
    setSelectedPlatforms(['Facebook']);
    setIntegrationIds({});
    setStartDate(today);
    setEndDate(nextWeek);
    setPostsPerDay(1);
    setPostingTimes(['09:00']);
    setCustomSchedule({});
    setPublishMode('manual');
    setImageMode('order');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const closeSetup = () => {
    setPrompt(initialBrief);
    setInitialBrief('');
    setChatMessages([]);
    setShowSetup(false);
    setShowAdvancedSetup(false);
    setSetupStep(1);
  };

  const sendChat = () => {
    const message = prompt.trim();
    if (!message || loading || loadingDoc) return;
    setChatCampaign(null);
    setNewConversationSelected(true);
    setInitialBrief(message);
    setChatMessages([{ role: 'user', text: message }]);
    setPrompt('');
    setWizardStep(2);
    setSetupStep(1);
    setShowAdvancedSetup(false);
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
    let count = 0;
    for (const date of allDatesInRange) {
      const times = customSchedule[date] || postingTimes;
      count += times.length;
    }
    return count;
  }, [allDatesInRange, customSchedule, postingTimes]);

  const postLabels = allDatesInRange.flatMap(date => (customSchedule[date] || postingTimes).map(time => date + ' · ' + time))
    .map((label,i) => label + ' · ' + (selectedPlatforms[i % selectedPlatforms.length] || ''));
  // Reset customSchedule page when dates range length changes
  const [previousScheduleDateCount, setPreviousScheduleDateCount] = useState(allDatesInRange.length);
  if (previousScheduleDateCount !== allDatesInRange.length) {
    setPreviousScheduleDateCount(allDatesInRange.length);
    setCustomSchedulePage(1);
  }

  const changePostsPerDay = (value: number) => {
    setPostsPerDay(value);
    setPostingTimes((current) => Array.from({ length: value }, (_, index) => current[index] || `${String(9 + index * 3).padStart(2, '0')}:00`));
  };

  const handleCreateCampaign = async (confirmedInput?: Parameters<typeof marketingCampaignService.create>[0]) => {
    if (!creationMode) return toast.warning('Vui lòng chọn tạo một bài đăng hoặc chiến dịch nhiều bài.');
    if (!initialBrief.trim()) return toast.warning('Vui lòng nhập mục tiêu hoặc brief chiến dịch.');
    if (!dayCount || totalPosts > 450) return toast.warning('Chiến dịch phải có ngày hợp lệ và tối đa 450 bài.');
    if (uploadingTikTokVideo) return toast.warning('Vui lòng chờ video TikTok tải lên hoàn tất.');
    if (Object.keys(postFiles).some(key => Number(key) > (isSinglePost ? 1 : totalPosts))) return toast.warning('Có bài đã chọn tệp nằm ngoài lịch. Hãy kiểm tra lại bước chọn media.');
    if (mediaCount && (uploadedTikTokVideo || videoDrafts.length || imageMode !== 'order')) return toast.warning('Vui lòng chọn lại nguồn media cho chiến dịch.');
    for (const [key, files] of Object.entries(postFiles)) {
      if (selectedPlatforms[(Number(key) - 1) % selectedPlatforms.length] === 'TikTok' && files.some(file => fileType(file) !== 'video')) {
        return toast.warning('Bài ' + key + ' đăng lên TikTok. Hãy gỡ ảnh và chọn một video.');
      }
    }
    const hasPersonalFacebook = Boolean(userProfile?.facebookIntegration?.isConnected && userProfile?.facebookIntegration?.pageId);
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

    const integrationIdsPayload: Partial<Record<'Facebook' | 'TikTok', string[]>> = {};
    for (const platform of selectedPlatforms) {
      const rawValues = integrationIds[platform] || [];
      if (rawValues.length > 0) {
        integrationIdsPayload[platform] = rawValues.map((value) =>
          value === DEFAULT_ACCOUNT_OPTION_VALUE ? '' : value
        );
      }
    }

    setLoading(true);
    try {
      let renderVideos;
      try {
        renderVideos = renderInputs(videoDrafts,totalPosts);
        if (videoDrafts.length && uploadedTikTokVideo) throw new Error('Bỏ video TikTok hoàn chỉnh trước khi yêu cầu dựng.');
        setRenderError('');
      } catch (e) {setRenderError((e as Error).message);return;}
      const brief = buildSourceBriefContext(initialBrief);
      const imagesParam = editingMode || isTikTokCampaign || imageMode === 'order' ? undefined : (uploadedImageBase64 ? [uploadedImageBase64] : undefined);

      const input: Parameters<typeof marketingCampaignService.create>[0] = {
        sourceBrief: brief,
        campaignType: isSinglePost ? 'single' : 'campaign',
        startDate,
        endDate,
        postsPerDay,
        postingTimes,
        timezone: 'Asia/Bangkok',
        platforms: selectedPlatforms,
        integrationIds: integrationIdsPayload,
        candidateCount: 3,
        qualityMode,
        publishMode: isTikTokOnly ? 'manual' : (isSinglePost ? 'auto' : publishMode),
        publishNow: isSinglePost,
        imageMode: editingMode || isTikTokCampaign ? 'order' : imageMode,
        mediaPolicy: isTikTokOnly ? 'video' : 'auto',
        initialVideoUrl: isTikTokOnly && isSinglePost ? uploadedTikTokVideo?.url : undefined,
        images: imagesParam,
        customSchedule: Object.keys(customSchedule).length > 0 ? customSchedule : undefined,
        apifySources: CAMPAIGN_RESEARCH_SOURCES,
      };
      if (!confirmedInput) {
        const estimate = await marketingCampaignService.estimateAi(input);
        setConfirmConfig({
          isOpen: true, title: 'Xác nhận lượt AI dự kiến',
          message: `${mediaCount ? 'Sao chép ' + mediaCount + ' tệp vào các bài đã chọn.\n' : ''}${estimate.totalSlots} bài · dự kiến ${estimate.estimatedCalls} lượt AI.\n${estimate.planningCalls} lập kế hoạch + ${estimate.researchCalls} nghiên cứu + ${estimate.candidateCalls} tạo/chấm phương án + ${estimate.verificationCalls} kiểm duyệt + ${estimate.imageCalls} tạo ảnh + ${estimate.captionCalls} phụ đề.\n\nNếu cần thêm một vòng tạo/chấm phương án, dự kiến ${estimate.maximumCalls} lượt. Gói doanh nghiệp còn ${estimate.remaining} lượt.\n\nMỗi lần gọi thành công trừ 1 lượt; lần gọi lỗi không trừ. Không giữ trước toàn bộ lượt chiến dịch. Tác vụ theo lịch cần gói còn hiệu lực và còn lượt khi chạy. Chưa bao gồm chỉnh sửa hoặc bổ sung media sau này.`,
          confirmText: 'Xác nhận tạo chiến dịch', cancelText: 'Quay lại', isDangerous: false,
          onConfirm: () => { setConfirmConfig((current) => ({ ...current, isOpen: false })); void handleCreateCampaign(input); },
        });
        return;
      }
      for (const [i,video] of renderVideos.entries()) {
        const draft = videoDrafts[i];
        if (!video.sourceId) {
          const uploaded = draft.file
            ? await marketingCampaignService.uploadRenderSource(draft.file)
            : draft.sourceMedia
              ? await marketingCampaignService.importRenderSourceFromMedia(draft.sourceMedia._id)
              : null;
          if (!uploaded) throw new Error(`Video ${i + 1}: vui lòng chọn video nguồn.`);
          const {id} = uploaded;
          video.sourceId = id;
          setVideoDrafts(rows => rows.map(row=>row.key===draft.key ? {...row,sourceId:id} : row));
        }
        if (draft.clip && !video.clipId) {
          const { id } = await marketingCampaignService.uploadRenderSource(draft.clip);
          video.clipId = id;
          setVideoDrafts(rows => rows.map(row => row.key === draft.key ? { ...row, clipId: id } : row));
        }
      }
      const postMedia = [];
      for (const [key, files] of Object.entries(postFiles)) {
        const post = Number(key);
        const videoOnly = selectedPlatforms[(post - 1) % selectedPlatforms.length] === 'TikTok';
        postMedia.push({ post, urls: await copyDriveMedia(files, videoOnly) });
      }
      const result = await marketingCampaignService.create({...confirmedInput, renderVideos, postMedia});
      const renderMessage = result.onlineDevices === 0
        ? 'Đã lưu chiến dịch — Chờ iGenCut. Không tìm thấy máy iGenCut online bằng tài khoản tạo chiến dịch.'
        : `Đã lưu chiến dịch và đưa video vào hàng chờ. Có ${result.onlineDevices} máy iGenCut online bằng tài khoản của bạn.`;
      const immediatePreparationMessage = result.preparation.enqueued > 0
        ? 'Đã đưa tác vụ vào worker để chuẩn bị ngay.'
        : result.preparation.deferred > 0
          ? 'Tác vụ đang chờ worker trống để bắt đầu chuẩn bị.'
          : 'Tác vụ sẽ được worker tự nhận để chuẩn bị.';
      const singlePostSuccessMessage = isTikTokCampaign
        ? `Đã tạo yêu cầu nội dung TikTok. ${immediatePreparationMessage} ${uploadedTikTokVideo || postMedia.length ? 'Video đã tải sẽ được gắn vào bài trước khi duyệt đăng.' : 'Bổ sung video và duyệt trước khi đăng.'}`
        : `Đã tạo bài và chuyển sang xử lý đăng ngay. ${immediatePreparationMessage}`;
      setCampaigns((current) => [result.campaign, ...current]);
      if (!isSinglePost || renderVideos.length) setSelectedCampaignId(result.campaign._id);
      setVideoDrafts([]);
      setChatCampaign(result.campaign);
      setNewConversationSelected(false);
      setChatMessages((current) => [...current, {
        role: 'assistant',
        text: renderVideos.length ? renderMessage : isSinglePost
          ? singlePostSuccessMessage
          : 'Đã lập bản kế hoạch chiến dịch. Mở chi tiết để xem và điều chỉnh lịch bài trước khi khởi chạy.',
        campaignId: result.campaign._id,
      }]);
      setShowSetup(false);
      setInitialBrief('');
      setPrompt('');
      setUploadedDocName('');
      setUploadedDocText('');
      setUploadedImageBase64('');
      setUploadedTikTokVideo(null);
      setPostFiles({});
      setImageMode('order');
      setCustomSchedule({});
      setShowCustomSchedule(false);
      toast.success(renderVideos.length ? renderMessage : isSinglePost
        ? singlePostSuccessMessage
        : `Đã tạo bản kế hoạch “${result.campaign.title}”. Hãy phân công từng bài rồi xác nhận khởi chạy.`);
      void loadCampaigns(1);
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'Không thể tạo chiến dịch.');
    } finally {
      setLoading(false);
    }
  };

  const executeLifecycle = async (campaign: MarketingCampaignSummary, action: 'pause' | 'resume' | 'cancel') => {
    try {
      const updated = await marketingCampaignService.lifecycle(campaign._id, action);
      setCampaigns((current) => current.map((item) => item._id === updated._id ? updated : item));
      setChatCampaign((current) => current?._id === updated._id ? updated : current);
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
    draft: 'Bản nháp', active: 'Đang chạy', paused: 'Tạm dừng', completed: 'Hoàn thành', cancelled: 'Đã hủy', failed: 'Có lỗi',
  };
  const setupQuestions = [
    'Chọn nền tảng và hình thức đăng',
    'Bạn muốn chuẩn bị ảnh và video bằng cách nào?',
    'Lên lịch đăng bài',
  ];
  const activeSetupSteps: Array<1 | 2 | 3> = isSinglePost && !isTikTokCampaign ? [1, 2] : [1, 2, 3];
  const setupStepCount = activeSetupSteps.length;
  const currentSetupStepIndex = Math.max(0, activeSetupSteps.indexOf(setupStep));
  const displayedSetupStep = currentSetupStepIndex + 1;
  const isFinalSetupStep = currentSetupStepIndex === setupStepCount - 1;
  const statusFilterOptions: StyledSelectOption[] = [
    { value: 'all', label: 'Tất cả' },
    { value: 'draft', label: 'Bản nháp' },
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
  const getPlatformAccountSelect = (platform: 'Facebook' | 'TikTok') => {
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
  const editingMode = videoDrafts.length > 0;
  function openVideoEditor() {
    setVideoError('');
    setEditingVideos(editingMode ? videoDrafts : [
      { key: crypto.randomUUID(), targets: '1', style: 'amber-talk', notes: '' },
    ]);
  }
  function selectMedia(mode: 'ai' | 'order') {
    if (mode !== 'order') setPostFiles({});
    setImageMode(mode);
    setVideoDrafts([]);
    setRenderError('');
  }
  function saveVideoEditor() {
    if (!editingVideos) return;
    try {
      renderInputs(editingVideos, totalPosts);
    } catch (error) {
      setVideoError((error as Error).message);
      return;
    }
    setVideoDrafts(editingVideos);
    setUploadedTikTokVideo(null);
    setPostFiles({});
    setImageMode('order');
    setRenderError('');
    setEditingVideos(null);
  }
  const mediaChoices = [
    { mode: 'ai', icon: Sparkles, title: 'AI tạo ảnh', description: 'Tạo media khi chuẩn bị bài' },
    { mode: 'order', icon: FolderOpen, title: 'Media của bạn', description: 'Chọn tệp riêng cho từng bài' },
    { mode: 'edit', icon: Clapperboard, title: 'Edit video', description: editingMode ? videoDrafts.length + ' video đã thiết lập' : 'Dựng video bằng iGenCut' },
  ] as const;
  const mediaPicker = (
    <div className="w-full min-w-0 space-y-2">
    <div className="grid w-full grid-cols-2 gap-3 sm:grid-cols-3">
      {mediaChoices.map(({ mode, icon: Icon, title, description }) => {
        const selected = mode === (editingMode ? 'edit' : isTikTokCampaign ? 'order' : imageMode);
        return <button key={mode} type="button" aria-pressed={selected}
          aria-haspopup={mode === 'edit' ? 'dialog' : undefined}
          disabled={loading || uploadingTikTokVideo || (mode === 'ai' && isTikTokCampaign)}
          onClick={() => mode === 'edit' ? openVideoEditor() : selectMedia(mode)}
          className={cn('flex aspect-square w-full flex-col items-center justify-center gap-2 rounded-xl border p-2 text-center text-on-surface focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50',
            selected ? 'border-primary bg-primary/5' : 'border-outline-variant enabled:hover:bg-surface-container-low')}>
          <Icon size={26} aria-hidden="true" />
          <span className="text-sm font-medium">{title}</span>
          <span className="text-pretty text-xs text-on-surface-variant">{mode === 'ai' && isTikTokCampaign ? 'TikTok cần video' : description}</span>
        </button>;
      })}
    </div>
    {!editingMode && imageMode === 'order' && !uploadedTikTokVideo && <CampaignPostFiles
      posts={isSinglePost ? ['Bài đăng'] : postLabels} platforms={selectedPlatforms}
      value={postFiles} change={setPostFiles} disabled={loading || uploadingTikTokVideo}
    />}
    </div>
  );
  const videoSummary = editingMode && <button type="button" aria-haspopup="dialog" disabled={loading}
    onClick={openVideoEditor} className="my-2 block text-sm font-medium text-primary hover:underline focus-visible:outline-2 focus-visible:outline-primary">
    Edit video · Chỉnh sửa {videoDrafts.length} video
  </button>;

  const promptComposer = <CampaignPromptBox prompt={prompt} setPrompt={setPrompt} uploadedDocName={uploadedDocName} uploadedImageBase64={uploadedImageBase64} loadingDoc={loadingDoc} isDragging={isDragging} handleDragOver={handleDragOver} handleDragLeave={handleDragLeave} handleDrop={handleDrop} handleDocumentUpload={handleDocumentUpload} handleRemoveDocument={handleRemoveDocument} onClearAll={() => { setPrompt(''); setUploadedDocName(''); setUploadedDocText(''); setUploadedImageBase64(''); }} onSend={() => void sendChat()} sending={loading} allowAttachments variant={chatMessages.length === 0 ? 'landing' : 'conversation'} />;

  return (
    <div className="relative flex h-full min-h-0 flex-1 gap-2 overflow-hidden bg-surface font-sans text-on-surface">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-surface-container-lowest bg-surface-container-lowest">
        <section className={cn('relative flex min-h-0 min-w-0 flex-1 flex-col px-4 pb-4 pt-5 sm:px-8 sm:pb-5 sm:pt-6', chatMessages.length === 0 ? 'campaign-chat-home-canvas' : 'bg-surface-container-lowest')}>
          <button
            ref={historyToggleRef}
            type="button"
            onClick={() => setShowHistoryDrawer((prev) => !prev)}
            aria-expanded={showHistoryDrawer}
            aria-controls="campaign-history-panel"
            aria-label="Lịch sử chiến dịch"
            title="Lịch sử chiến dịch"
            className={cn(
              'absolute right-4 top-3 z-20 inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium shadow-xs focus-visible:outline-2 focus-visible:outline-primary sm:right-6 sm:top-4',
              showHistoryDrawer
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
          <div className={cn('relative mx-auto min-h-0 w-full max-w-4xl flex-1 overflow-y-auto overscroll-contain', chatMessages.length === 0 ? 'flex flex-col' : 'space-y-4 pb-5 pt-9')} aria-live="polite">
            {chatMessages.length === 0 && (
              <div className="relative mx-auto flex min-h-full w-full max-w-[840px] flex-1 flex-col items-center justify-center gap-[18px] py-12 text-center">
                <h2 className="campaign-welcome-title relative text-balance text-on-surface">Bạn muốn tạo chiến dịch gì?</h2>
                <p className="sr-only">Mô tả sản phẩm, khách hàng và mục tiêu. Bạn có thể gửi tài liệu hoặc ảnh kèm theo.</p>
                {chatCampaign && <p className="text-xs text-on-surface-variant">{chatCampaign.status === 'draft' ? 'Nhập một ý tưởng mới để bắt đầu chiến dịch khác.' : 'Mở chi tiết để theo dõi hoặc chỉnh sửa bài đang xử lý.'}</p>}
                <div className="w-full max-w-[780px] text-left">{promptComposer}</div>
              </div>
            )}
            {chatMessages.map((message, index) => (
              <div key={`${index}-${message.role}`} className={`flex w-full items-start gap-2.5 ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                {message.role === 'user' ? (
                  <div className="min-w-0 max-w-full overflow-hidden rounded-2xl bg-primary/10 px-3.5 py-2.5 text-sm leading-relaxed text-on-surface sm:max-w-3xl">
                    <p className="whitespace-pre-wrap break-words text-pretty">{message.text}</p>
                  </div>
                ) : (
                  <div className="min-w-0 w-full max-w-4xl">
                    <p aria-hidden="true" className="campaign-message-author text-xs font-normal">iGen AI</p>
                    <div className="mt-1.5 min-w-0 text-sm leading-relaxed text-on-surface">
                      <p className="whitespace-pre-wrap break-words text-pretty">{message.text}</p>
                      {message.campaignId && chatCampaign?._id === message.campaignId && (
                        <button type="button" onClick={() => setSelectedCampaignId(message.campaignId || null)} className="mt-3 flex w-full cursor-pointer items-center justify-between gap-4 rounded-xl border border-outline-variant bg-surface-container-lowest p-3 text-left text-on-surface transition hover:bg-surface-container-low">
                          <span><b className="block text-sm font-semibold">{chatCampaign.title}</b><span className="mt-1 block text-xs text-on-surface-variant">{chatCampaign.statistics.totalSlots} bài dự kiến · {chatCampaign.waitingForIgenCut ? "Chờ iGenCut" : statusLabel[chatCampaign.status]} · Xem chi tiết</span></span>
                          <CalendarClock size={18} className="shrink-0 text-primary" />
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
          {chatMessages.length > 0 && <div className="relative mx-auto w-full max-w-4xl shrink-0 pt-2">
            {chatCampaign && <p className="mb-2 text-xs text-on-surface-variant">{chatCampaign.status === 'draft' ? 'Nhập một ý tưởng mới để bắt đầu chiến dịch khác.' : 'Mở chi tiết để theo dõi hoặc chỉnh sửa bài đang xử lý.'}</p>}
            {promptComposer}
            <p className="sr-only">Enter để gửi · Shift + Enter để xuống dòng</p>
          </div>}
        </section>

        {chatCampaign && <section className="w-full shrink-0 border-t border-outline-variant bg-surface-container-low p-4 sm:px-8">
          <div className="flex items-center gap-2 text-primary"><CalendarClock size={18} /><h3 className="text-sm font-semibold">Tóm tắt chiến dịch</h3></div>
          <div className="mt-3 grid gap-3 text-sm text-on-surface-variant sm:grid-cols-3">
            <div className="rounded-xl bg-surface-container-lowest p-3"><b className="block font-semibold text-on-surface">Hình thức</b>{chatCampaign.campaignType === 'single' ? 'Một bài đăng' : 'Chiến dịch nhiều bài'}</div>
            <div className="rounded-xl bg-surface-container-lowest p-3"><b className="block font-semibold text-on-surface">Lịch</b>{chatCampaign.campaignType === 'single' ? (chatCampaign.platforms.includes('TikTok') ? 'Chuẩn bị ngay · duyệt video trước khi đăng' : 'Đăng ngay sau khi chuẩn bị xong') : `${chatCampaign.startDate} → ${chatCampaign.endDate}`}</div>
            <div className="rounded-xl bg-surface-container-lowest p-3"><b className="block font-semibold text-on-surface">Sản lượng và nền tảng</b>{chatCampaign.statistics.totalSlots} bài · {chatCampaign.platforms.join(' + ')}</div>
          </div>
        </section>}
      </div>

      {editingVideos && <ErpModal native title="Edit video bằng iGenCut" className="flex flex-col overflow-hidden rounded-xl" maxWidth="max-w-2xl" onClose={() => setEditingVideos(null)}>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-1 py-1">
          <RenderForm labels={postLabels} rows={editingVideos} change={rows => { setEditingVideos(rows); setVideoError(''); }} count={totalPosts} busy={loading}/>
        </div>
        <div className="shrink-0 space-y-2 border-t border-outline-variant bg-surface-container-lowest pt-4">
          {videoError && <p role="alert" className="text-pretty text-sm text-error">{videoError}</p>}
          <div className="flex justify-end gap-3">
            <button type="button" className="rounded-lg border border-outline-variant px-4 py-2 text-sm hover:bg-surface-container-low" onClick={() => setEditingVideos(null)}>Hủy</button>
            <button type="button" className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-on-primary hover:bg-primary/90" onClick={saveVideoEditor}>{editingVideos.length ? 'Lưu thiết lập' : 'Bỏ dựng video'}</button>
          </div>
        </div>
      </ErpModal>}
      {showSetup && <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-on-surface/45 p-3 md:p-6"><div className={`my-auto w-full rounded-2xl border border-outline-variant bg-surface-container-lowest p-5 font-sans text-on-surface shadow-xl md:p-6 ${showAdvancedSetup ? 'max-w-5xl' : 'max-w-xl'}`}>
        {!showAdvancedSetup && (
          <div className="flex flex-col">
            <div className="flex items-start justify-between gap-4">
              <h3 className="text-balance text-lg font-semibold text-on-surface">{setupQuestions[setupStep - 1]}</h3>
              <button type="button" onClick={closeSetup} aria-label="Đóng thiết lập" className="rounded-lg p-1.5 text-on-surface-variant hover:bg-surface-container-low"><X size={18} aria-hidden="true" /></button>
            </div>
            <div className="mt-4 space-y-2">
              <p className="text-xs font-medium tabular-nums text-on-surface-variant">Bước {displayedSetupStep}/{setupStepCount}</p>
              <div className="flex gap-1.5" aria-hidden="true">{activeSetupSteps.map((step, index) => <span key={step} className={`h-1 flex-1 rounded-full transition-colors ${index < displayedSetupStep ? 'bg-primary' : 'bg-outline-variant'}`} />)}</div>
            </div>

            <div className="mt-6 h-96 overflow-y-auto pr-1">
              {setupStep === 1 && <div className="space-y-5">
              <div className="grid grid-cols-3 gap-3">
                {(['Facebook', 'TikTok'] as const).map((platform) => <button key={platform} type="button" onClick={() => togglePlatform(platform)} className={`flex min-h-24 flex-col items-center justify-center gap-2 rounded-xl border p-3 text-sm font-medium transition-colors ${selectedPlatforms.includes(platform) ? 'border-primary bg-primary/5 text-on-surface' : 'border-outline-variant text-on-surface hover:bg-surface-container-low'}`}>
                  <img src={platform === 'Facebook' ? '/marketing-suite/facebook-logo.svg' : '/marketing-suite/tiktok-logo.svg'} alt="" aria-hidden="true" className="h-7 w-7 object-contain" />{platform}
                </button>)}
                <div aria-disabled="true" className="flex min-h-24 flex-col items-center justify-center gap-2 rounded-xl border border-outline-variant bg-surface-container-low p-3 text-sm font-medium text-on-surface-variant opacity-50"><img src="/marketing-suite/zalo-logo.svg" alt="" aria-hidden="true" className="h-7 w-7 object-contain grayscale opacity-50" />Zalo</div>
              </div>
              <p className="text-xs text-on-surface-variant">Có thể chọn cả Facebook và TikTok cho chiến dịch nhiều bài.</p>
              <div className="space-y-3">
                {selectedPlatforms.map((platform) => {
                  const accountSelect = getPlatformAccountSelect(platform);
                  const fieldLabel = platform === 'Facebook' ? 'Facebook Page' : 'Kênh TikTok';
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
              <div>
                <span className="mb-2 block text-sm font-medium text-on-surface">Hình thức đăng</span>
                <div className="grid grid-cols-2 gap-3">
                  <button type="button" onClick={() => { setCreationMode('single'); setSelectedPlatforms([selectedPlatform]); selectMedia(selectedPlatform === 'TikTok' ? 'order' : 'ai'); setStartDate(today); setEndDate(today); changePostsPerDay(1); }} className={`flex min-h-24 flex-col items-center justify-center gap-1.5 rounded-xl border p-3 text-center transition-colors ${creationMode === 'single' ? 'border-primary bg-primary/5 text-on-surface' : 'border-outline-variant text-on-surface hover:bg-surface-container-low'}`}><Zap size={22} aria-hidden="true" /><b className="text-sm font-medium">Một bài đăng</b><span className="text-xs font-normal text-on-surface-variant">Chuẩn bị nội dung và đăng ngay</span></button>
                  <button type="button" onClick={() => { setCreationMode('campaign'); setImageMode('order'); if (startDate === endDate) setEndDate(nextWeek); }} className={`flex min-h-24 flex-col items-center justify-center gap-1.5 rounded-xl border p-3 text-center transition-colors ${creationMode === 'campaign' ? 'border-primary bg-primary/5 text-on-surface' : 'border-outline-variant text-on-surface hover:bg-surface-container-low'}`}><CalendarClock size={22} aria-hidden="true" /><b className="text-sm font-medium">Chiến dịch nhiều bài</b><span className="text-xs font-normal text-on-surface-variant">Tạo kế hoạch và lịch đăng</span></button>
                </div>
              </div>
            </div>}

              {setupStep === 2 && <div className="flex min-h-full items-center">
                {mediaPicker}
              </div>}

              {setupStep === 3 && <div className="space-y-4">
              {isSinglePost ? (isTikTokCampaign ? <p className="rounded-xl bg-primary/5 px-4 py-3 text-sm text-on-surface">Một bài sẽ bắt đầu chuẩn bị sau khi xác nhận lượt AI. Cần có video và duyệt trước khi đăng TikTok.</p> : null) : <>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <span className="mb-1.5 block text-sm font-medium text-on-surface">Bắt đầu</span>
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
                    <span className="mb-1.5 block text-sm font-medium text-on-surface">Kết thúc</span>
                    <DateInput24
                      ariaLabel="Ngày kết thúc"
                      required
                      min={startDate || today}
                      value={endDate}
                      onChange={setEndDate}
                    />
                  </div>
                </div>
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
                  <p className="mb-1.5 text-sm font-medium text-on-surface">Giờ đăng</p>
                  <div className="grid grid-cols-2 gap-2">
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
                <label className="flex items-center gap-2 text-sm font-medium text-on-surface"><input type="checkbox" checked={publishMode === 'auto'} onChange={(event) => setPublishMode(event.target.checked ? 'auto' : 'manual')} className="accent-primary" /> Tự động đăng sau khi nội dung sẵn sàng</label>
              </>}
              {!mediaCount && !editingMode && isSinglePost && isTikTokCampaign && <div className="rounded-xl border border-outline-variant p-3"><input ref={tiktokVideoInputRef} type="file" accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm" className="hidden" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void handleTikTokVideoUpload(file); }} /><button type="button" onClick={() => tiktokVideoInputRef.current?.click()} disabled={uploadingTikTokVideo} className="inline-flex items-center gap-2 text-sm font-medium text-primary"><Upload size={16} />{uploadingTikTokVideo ? `Đang tải video ${tiktokUploadProgress}%` : uploadedTikTokVideo ? uploadedTikTokVideo.name : 'Tải video TikTok từ thiết bị'}</button></div>}
              <button type="button" onClick={() => { setWizardStep(4); setShowAdvancedSetup(true); }} className="text-sm font-medium text-primary hover:underline">Tùy chọn lịch chi tiết</button>
            </div>}
            </div>

            {setupStep === 3 && mediaCount > 0 && <p role="status" className="text-pretty text-sm text-on-surface-variant">
              {mediaCount} tệp cho các bài số {Object.keys(postFiles).join(', ')}. Quay lại bước chọn media để thay đổi.
            </p>}
            {setupStep === 3 && videoSummary}
            {renderError && <p role="alert" className="text-pretty text-error">{renderError}</p>}
            <div className="mt-6 flex items-center justify-between border-t border-outline-variant pt-4">
              <button type="button" onClick={() => currentSetupStepIndex === 0 ? closeSetup() : setSetupStep(activeSetupSteps[currentSetupStepIndex - 1])} className="rounded-lg border border-outline-variant px-4 py-2 text-sm font-medium text-on-surface hover:bg-surface-container-low">Quay lại</button>
              {!isFinalSetupStep ? <button type="button" onClick={() => { if (setupStep === 1 && !creationMode) return toast.warning('Vui lòng chọn một bài đăng hoặc chiến dịch nhiều bài.'); setSetupStep(activeSetupSteps[currentSetupStepIndex + 1]); }} className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-primary/90">Tiếp tục</button> : <button type="button" onClick={() => void handleCreateCampaign()} disabled={loading || uploadingTikTokVideo || !dayCount || totalPosts > 450} className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-40">{loading && <Loader2 size={14} className="animate-spin" />}{isSinglePost ? (isTikTokCampaign ? 'Tạo nội dung & yêu cầu video' : 'Tạo và đăng ngay 1 bài') : 'Tạo kế hoạch'}</button>}
            </div>
          </div>
        )}
        {showAdvancedSetup && <>
        <div className="mb-4 flex items-center justify-between"><h3 className="text-base font-semibold text-on-surface">Tùy chọn lịch chi tiết</h3><div className="flex items-center gap-2"><button type="button" onClick={() => setShowAdvancedSetup(false)} className="text-sm font-medium text-primary hover:underline">Quay lại</button><button type="button" onClick={closeSetup} aria-label="Đóng thiết lập" className="rounded-lg p-2 text-on-surface-variant hover:bg-surface-container-low"><X size={18} /></button></div></div>
      <section className="rounded-2xl border border-outline-variant bg-surface-container-lowest p-4 md:p-6">
        <div>
          {/* BƯỚC 1: Ý TƯỞNG & PROMPT */}
          {wizardStep === 1 && (
            <div className="space-y-4 animate-fadeIn">
              <div className="flex items-center justify-between">
                <label className="block text-sm font-medium text-on-surface">
                  Nhập ý tưởng bài viết
                </label>
              </div>
              <CampaignPromptBox
                prompt={prompt}
                setPrompt={setPrompt}
                uploadedDocName={uploadedDocName}
                uploadedImageBase64={uploadedImageBase64}
                loadingDoc={loadingDoc}
                isDragging={isDragging}
                handleDragOver={handleDragOver}
                handleDragLeave={handleDragLeave}
                handleDrop={handleDrop}
                handleDocumentUpload={handleDocumentUpload}
                handleRemoveDocument={handleRemoveDocument}
                onClearAll={() => {
                  setPrompt('');
                  setUploadedDocName('');
                  setUploadedDocText('');
                  setUploadedImageBase64('');
                }}
              />
            </div>
          )}

          {/* BƯỚC 2: NỀN TẢNG & HÌNH THỨC */}
          {wizardStep === 2 && (
            <div className="space-y-6 animate-fadeIn">
              <div>
                <h3 className="mb-2 text-sm font-medium text-on-surface">
                  Chọn nền tảng truyền thông:
                </h3>
                <div className="flex flex-wrap items-center gap-2.5">
                  {/* Facebook */}
                  <button
                    type="button"
                    onClick={() => togglePlatform('Facebook')}
                    className={`flex cursor-pointer items-center gap-2 rounded-full border px-4 py-1.5 text-sm font-medium transition-colors ${selectedPlatforms.includes('Facebook')
                        ? 'border-primary bg-primary/5 text-on-surface'
                       : 'border-outline-variant bg-surface-container-lowest text-on-surface-variant hover:border-primary hover:text-primary'
                      }`}
                  >
                    <img src="/marketing-suite/facebook-logo.svg" alt="" aria-hidden="true" className="h-4 w-4 object-contain" />
                    <span>Facebook</span>
                  </button>

                  {/* Zalo - Disabled */}
                  <button
                    type="button"
                    disabled
                    className="flex cursor-not-allowed items-center gap-2 rounded-full border border-outline-variant bg-surface-container-low px-4 py-1.5 text-sm text-on-surface-variant opacity-60"
                  >
                    <img src="/marketing-suite/zalo-logo.svg" alt="" aria-hidden="true" className="h-4 w-4 object-contain grayscale opacity-60" />
                    <span>Zalo</span>
                  </button>

                  {/* TikTok */}
                  <button
                    type="button"
                    onClick={() => { togglePlatform('TikTok'); setImageMode('order'); }}
                    className={`flex cursor-pointer items-center gap-2 rounded-full border px-4 py-1.5 text-sm font-medium transition-colors ${selectedPlatforms.includes('TikTok')
                        ? 'border-primary bg-primary/5 text-on-surface'
                       : 'border-outline-variant bg-surface-container-lowest text-on-surface-variant hover:border-primary hover:text-primary'
                      }`}
                  >
                    <img src="/marketing-suite/tiktok-logo.svg" alt="" aria-hidden="true" className="h-4 w-4 object-contain" />
                    <span>TikTok</span>
                  </button>
                </div>
              </div>

              <div>
                <div className="mb-3 flex items-center justify-between">
                  <h3 className="flex items-center gap-2 text-sm font-medium text-on-surface">
                    <span className="size-2 rounded-full bg-primary" />
                    Chọn loại hình nội dung:
                  </h3>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <button
                    type="button"
                    onClick={() => {
                      setCreationMode('single');
                      setSelectedPlatforms([selectedPlatform]);
                      selectMedia(isTikTokCampaign ? 'order' : 'ai');
                      setStartDate(today);
                      setEndDate(today);
                      changePostsPerDay(1);
                    }}
                    className={`group relative flex cursor-pointer items-center gap-3.5 rounded-2xl border p-3.5 text-left transition-colors ${creationMode === 'single'
                      ? 'border-primary bg-primary/5'
                      : 'border-outline-variant bg-surface-container-lowest hover:bg-surface-container-low'
                      }`}
                  >
                    <div className={`shrink-0 rounded-xl p-2.5 ${creationMode === 'single' ? 'bg-primary/10 text-primary' : 'bg-surface-container-low text-on-surface-variant group-hover:text-primary'}`}>
                      <Zap size={20} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="block text-sm font-medium text-on-surface">Một bài đăng</span>
                        <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-1.5 py-0.5 text-xs text-primary"><Zap size={10} />Đăng sau khi xác nhận</span>
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setCreationMode('campaign');
                      setImageMode('order');
                      if (startDate === endDate) setEndDate(nextWeek);
                    }}
                    className={`group relative flex cursor-pointer items-center gap-3.5 rounded-2xl border p-3.5 text-left transition-colors ${creationMode === 'campaign'
                      ? 'border-primary bg-primary/5'
                      : 'border-outline-variant bg-surface-container-lowest hover:bg-surface-container-low'
                      }`}
                  >
                    <div className={`shrink-0 rounded-xl p-2.5 ${creationMode === 'campaign' ? 'bg-primary/10 text-primary' : 'bg-surface-container-low text-on-surface-variant group-hover:text-primary'}`}>
                      <CalendarClock size={20} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="block text-sm font-medium text-on-surface">Chiến dịch nhiều bài</span>
                        <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-1.5 py-0.5 text-xs text-primary"><Rocket size={10} />Lịch tự động</span>
                      </div>
                    </div>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* BƯỚC 3: NGUỒN TÀI LIỆU & HÌNH ẢNH */}
          {wizardStep === 3 && (
            <div className="space-y-5 animate-fadeIn">
              {/* Nguồn tư liệu & Hình ảnh */}
              <div>
                <label className="mb-2 block text-sm font-medium text-on-surface">
                  {isTikTokCampaign ? 'Chọn nguồn video cho bài viết' : 'Chọn nguồn ảnh cho bài viết'}
                </label>
                <div className="space-y-3">
                  {mediaPicker}
                  {!mediaCount && !editingMode && isTikTokCampaign && isSinglePost && (
                    <div className={`rounded-xl border p-3.5 ${uploadedTikTokVideo ? 'border-emerald-400 bg-emerald-50/60' : 'border-outline-variant bg-surface-container-lowest'}`}>
                      <input
                        ref={tiktokVideoInputRef}
                        type="file"
                        accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm"
                        className="hidden"
                        onChange={(event) => {
                          const file = event.target.files?.[0];
                          event.target.value = '';
                          if (file) void handleTikTokVideoUpload(file);
                        }}
                      />
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-3">
                          <div className={`rounded-lg p-2 ${uploadedTikTokVideo ? 'bg-emerald-600 text-white' : 'bg-surface-container-low text-on-surface-variant'}`}>
                            {uploadingTikTokVideo ? <Loader2 size={16} className="animate-spin" /> : <Upload size={16} />}
                          </div>
                          <div className="min-w-0">
                            <span className="block text-xs font-bold text-on-surface">Tải video trực tiếp cho bài này</span>
                            <span className="mt-0.5 block text-[10px] text-on-surface-variant">MP4, MOV hoặc WebM · tối đa 100MB</span>
                            {uploadedTikTokVideo && <span className="mt-1 block truncate text-[10px] font-bold text-emerald-700">Đã chọn: {uploadedTikTokVideo.name}</span>}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          {uploadedTikTokVideo && (
                            <button
                              type="button"
                              disabled={uploadingTikTokVideo}
                              onClick={() => setUploadedTikTokVideo(null)}
                              className="text-[10px] font-bold text-on-surface-variant hover:text-red-600 disabled:opacity-50"
                            >
                              Bỏ video
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={uploadingTikTokVideo}
                            onClick={() => tiktokVideoInputRef.current?.click()}
                            className="rounded-lg bg-emerald-600 px-3 py-1.5 text-[10px] font-extrabold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            {uploadingTikTokVideo ? 'Đang tải video lên...' : uploadedTikTokVideo ? 'Thay video' : 'Chọn video'}
                          </button>
                        </div>
                      </div>
                      {uploadingTikTokVideo && (
                        <div className="mt-3">
                          <div className="mb-1 flex items-center justify-between text-[10px] font-semibold text-on-surface-variant">
                            <span>Đang tải trực tiếp lên bộ nhớ video...</span>
                            <span>{tiktokUploadProgress}%</span>
                          </div>
                          <div className="h-1.5 overflow-hidden rounded-full bg-surface-container-high">
                            <div
                              className="h-full rounded-full bg-emerald-500 transition-[width] duration-150"
                              style={{ width: `${tiktokUploadProgress}%` }}
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>

            </div>
          )}

          {/* BƯỚC 4: CẤU HÌNH LỊCH CHẠY */}
          {wizardStep === 4 && (
            <div className="space-y-5 animate-fadeIn">
              <div className="flex items-center gap-3 rounded-xl border border-primary/30 bg-primary/5 p-3.5 text-on-surface">
                <div className="rounded-lg bg-primary p-2 text-white shadow-2xs">
                  {isSinglePost ? <Zap size={16} /> : <CalendarClock size={16} />}
                </div>
                <div>
                  <p className="text-sm font-semibold">{isSinglePost ? 'Một bài đăng mạng xã hội' : 'Chiến dịch mạng xã hội nhiều bài'}</p>
                </div>
              </div>

              {isSinglePost ? (
                <div className="space-y-4 animate-fadeIn">
                  <div className="rounded-xl border border-primary/30 bg-primary/5 p-3.5 text-xs text-on-surface flex items-center gap-3">
                    <div className="rounded-lg bg-primary text-white p-1.5 shrink-0 shadow-2xs">
                      <Zap size={14} />
                    </div>
                    <p className="font-bold text-on-surface text-xs">
                      {isTikTokCampaign
                        ? (uploadedTikTokVideo || mediaCount > 0
                          ? 'Video đã tải sẽ được gắn vào bài này. Hệ thống tạo nội dung, kiểm tra video, sau đó chờ bạn xác nhận xuất bản TikTok.'
                          : 'Hệ thống sẽ tạo nội dung TikTok. Bạn cần bổ sung video và xác nhận trước khi đăng.')
                        : 'Sau khi bạn xác nhận, hệ thống sẽ tạo bài viết và đăng lên Facebook Page.'}
                    </p>
                  </div>

                  <div>
                    <span className="mb-1.5 block text-sm font-medium text-on-surface">
                      {selectedAccountLabel}
                    </span>
                    {(() => {
                      const accountSelect = getPlatformAccountSelect(selectedPlatform);
                      return (
                        <SocialAccountMultiSelect
                          ariaLabel={selectedAccountLabel}
                          selectedValues={accountSelect.selectedValues}
                          options={accountSelect.options}
                          placeholder={accountSelect.placeholder}
                          disabled={accountSelect.disabled}
                          onChange={accountSelect.onChange}
                        />
                      );
                    })()}
                  </div>
                </div>
              ) : (
                <div className="space-y-5 animate-fadeIn">
                  <div className="grid grid-cols-1 gap-x-5 gap-y-4 md:grid-cols-2">
                    {/* Row 1 Left: Dates */}
                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <span className="mb-1.5 block text-sm font-medium text-on-surface-variant">Ngày bắt đầu</span>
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
                        <span className="mb-1.5 block text-sm font-medium text-on-surface-variant">Ngày kết thúc</span>
                        <DateInput24
                          ariaLabel="Ngày kết thúc"
                          required
                          min={startDate || today}
                          value={endDate}
                          onChange={setEndDate}
                        />
                      </div>
                    </div>

                    {/* Row 1 Right: Auto-Publish (aligned with Date inputs) */}
                    <div>
                      <span className="mb-1.5 block text-sm font-medium text-on-surface-variant">Chế độ xuất bản</span>
                      <div className="flex min-h-10 items-center justify-between gap-3 rounded-xl border border-outline-variant bg-surface-container-low px-3.5">
                        <span className="text-sm font-medium text-on-surface">Tự động xuất bản</span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={publishMode === 'auto'}
                          aria-label="Tự động xuất bản"
                          onClick={() => setPublishMode(publishMode === 'auto' ? 'manual' : 'auto')}
                          className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${publishMode === 'auto' ? 'bg-primary' : 'bg-surface-container-high'
                            }`}
                        >
                          <span
                            className={`pointer-events-none inline-block size-4 transform rounded-full bg-surface-container-lowest shadow-xs ring-0 transition duration-200 ease-in-out ${publishMode === 'auto' ? 'translate-x-4' : 'translate-x-0'
                              }`}
                          />
                        </button>
                      </div>
                    </div>

                    {/* Row 2 Left: Posts per day */}
                    <div>
                      <span className="mb-1.5 block text-sm font-medium text-on-surface-variant">Số bài mỗi ngày</span>
                      <div className="flex gap-1.5">
                        {[1, 2, 3, 4, 5].map((value) => (
                          <button
                            type="button"
                            key={value}
                            onClick={() => changePostsPerDay(value)}
                            className={`size-9 cursor-pointer rounded-lg border text-xs font-bold tabular-nums transition-colors ${postsPerDay === value
                              ? 'border-primary bg-primary text-on-primary'
                              : 'border-outline-variant bg-surface-container-lowest text-on-surface-variant hover:bg-surface-container-low'
                              }`}
                          >
                            {value}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Row 2 Right: Posting Times (aligned with Số bài mỗi ngày) */}
                    <div>
                      <span className="mb-1.5 block text-sm font-medium text-on-surface-variant">Khung giờ bài đăng</span>
                      <div className="grid grid-cols-3 gap-2">
                        {postingTimes.map((time, index) => (
                          <div key={index} className="flex flex-col">
                            {postingTimes.length > 1 && (
                              <span className="mb-1 text-xs font-medium text-on-surface-variant">Giờ {index + 1}</span>
                            )}
                            <TimeInput24
                              value={time}
                              variant="compact"
                              ariaLabel={`Giờ đăng ${index + 1}`}
                              className="w-full"
                              onChange={(newTime) =>
                                setPostingTimes((current) =>
                                  current.map((item, itemIndex) => (itemIndex === index ? newTime : item))
                                )
                              }
                            />
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Row 3 Left: Social Accounts */}
                    <div className="space-y-3">
                      <div>
                        <span className="mb-1.5 block text-sm font-medium text-on-surface-variant">Tài khoản mạng xã hội nhận lịch đăng</span>
                        {(() => {
                          const accountSelect = getPlatformAccountSelect(selectedPlatform);
                          const fieldLabel = 'Tài khoản mạng xã hội nhận lịch đăng';
                          return (
                            <SocialAccountMultiSelect
                              ariaLabel={fieldLabel}
                              selectedValues={accountSelect.selectedValues}
                              options={accountSelect.options}
                              placeholder={accountSelect.placeholder}
                              disabled={accountSelect.disabled}
                              onChange={accountSelect.onChange}
                            />
                          );
                        })()}
                      </div>
                      {selectedPlatforms.slice(1).map((platform) => {
                        const accountSelect = getPlatformAccountSelect(platform);
                        const fieldLabel = `Tài khoản mạng xã hội nhận lịch đăng (${platform})`;
                        return (
                          <div key={platform}>
                            <span className="mb-1.5 block text-sm font-medium text-on-surface-variant">
                              {fieldLabel}
                            </span>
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
                  </div>

                  {/* Detailed custom schedule editor */}
                  <div className="mt-5 border-t border-outline-variant pt-5">
                    <div className="flex items-center justify-between">
                      <div>
                        <h4 className="text-sm font-semibold text-on-surface">Tùy chỉnh lịch chi tiết từng ngày</h4>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowCustomSchedule(!showCustomSchedule)}
                        className="rounded-lg border border-outline-variant bg-surface-container-lowest px-3 py-1.5 text-xs font-semibold text-on-surface hover:bg-surface-container-low transition cursor-pointer"
                      >
                        {showCustomSchedule ? 'Thu gọn' : 'Cấu hình chi tiết'}
                      </button>
                    </div>

                    {showCustomSchedule && allDatesInRange.length > 0 && (
                      <div className="mt-4 rounded-xl border border-outline-variant bg-surface-container-low p-4">
                        {/* Pagination controls for days */}
                        <div className="mb-4 flex items-center justify-between border-b border-outline-variant pb-3">
                          <span className="text-xs font-medium text-on-surface-variant">
                            Hiển thị ngày {Math.min(allDatesInRange.length, (customSchedulePage - 1) * 7 + 1)} - {Math.min(allDatesInRange.length, customSchedulePage * 7)} trong tổng số {allDatesInRange.length} ngày
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={customSchedulePage === 1}
                              onClick={() => setCustomSchedulePage(customSchedulePage - 1)}
                              className="rounded-md border border-outline-variant bg-surface-container-lowest px-2.5 py-1.5 text-xs font-medium text-on-surface-variant hover:bg-surface-container-low disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                            >
                              Tuần trước
                            </button>
                            <button
                              type="button"
                              disabled={customSchedulePage >= Math.ceil(allDatesInRange.length / 7)}
                              onClick={() => setCustomSchedulePage(customSchedulePage + 1)}
                              className="rounded-md border border-outline-variant bg-surface-container-lowest px-2.5 py-1.5 text-xs font-medium text-on-surface-variant hover:bg-surface-container-low disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                            >
                              Tuần sau
                            </button>
                          </div>
                        </div>

                        {/* Days List */}
                        <div className="space-y-4">
                          {allDatesInRange
                            .slice((customSchedulePage - 1) * 7, customSchedulePage * 7)
                            .map((date) => {
                              const isCustomized = !!customSchedule[date];
                              const times = customSchedule[date] || postingTimes;

                              const formattedDate = new Intl.DateTimeFormat('vi-VN', {
                                timeZone: CAMPAIGN_TIMEZONE,
                                weekday: 'long',
                                day: '2-digit',
                                month: '2-digit',
                                year: 'numeric'
                              }).format(parseDateKey(date) || new Date());

                              return (
                                <div key={date} className="flex flex-col gap-3 rounded-lg border border-outline-variant bg-surface-container-lowest p-3.5 shadow-2xs">
                                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dashed border-outline-variant pb-2">
                                    <span className="text-sm font-semibold text-on-surface capitalize">{formattedDate}</span>
                                    <div className="flex items-center gap-2.5">
                                      <span className={`rounded-md px-2 py-0.5 text-xs font-medium ${isCustomized ? 'bg-amber-50 text-amber-700 border border-amber-100' : 'bg-surface-container-low text-on-surface-variant'}`}>
                                        {isCustomized ? 'Đã tùy chỉnh' : 'Mặc định'}
                                      </span>
                                      {isCustomized ? (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            const updated = { ...customSchedule };
                                            delete updated[date];
                                            setCustomSchedule(updated);
                                          }}
                                          className="text-xs font-semibold text-red-550 hover:underline cursor-pointer"
                                        >
                                          Reset về mặc định
                                        </button>
                                      ) : (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setCustomSchedule({
                                              ...customSchedule,
                                              [date]: [...postingTimes]
                                            });
                                          }}
                                          className="text-xs font-semibold text-primary hover:underline cursor-pointer"
                                        >
                                          Tùy chỉnh ngày này
                                        </button>
                                      )}
                                    </div>
                                  </div>

                                  {/* Times listing */}
                                  <div className="flex flex-wrap items-end gap-3.5">
                                    {times.map((time, idx) => (
                                      <div key={idx} className="flex flex-col w-32 relative">
                                        <div className="flex items-center justify-between select-none">
                                          <span className="text-xs font-medium text-on-surface-variant">Giờ bài {idx + 1}</span>
                                          {isCustomized && times.length > 1 && (
                                            <button
                                              type="button"
                                              onClick={() => {
                                                const updatedTimes = times.filter((_, tIdx) => tIdx !== idx);
                                                setCustomSchedule({
                                                  ...customSchedule,
                                                  [date]: updatedTimes
                                                });
                                              }}
                                              className="text-xs font-semibold text-red-500 hover:text-red-700 cursor-pointer"
                                            >
                                              Xóa
                                            </button>
                                          )}
                                        </div>
                                        <TimeInput24
                                          value={time}
                                          disabled={!isCustomized}
                                          variant="compact"
                                          ariaLabel={`Giờ đăng bài ${idx + 1} ngày ${date}`}
                                          className="mt-1 w-full"
                                          onChange={(newTime) => {
                                            const updatedTimes = times.map((t, tIdx) => tIdx === idx ? newTime : t);
                                            setCustomSchedule({
                                              ...customSchedule,
                                              [date]: updatedTimes
                                            });
                                          }}
                                        />
                                      </div>
                                    ))}

                                    {isCustomized && times.length < 5 && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          const nextHour = times.length > 0
                                            ? String(parseInt(times[times.length - 1].split(':')[0]) + 2).padStart(2, '0') + ':00'
                                            : '09:00';
                                          const validatedHour = parseInt(nextHour.split(':')[0]) >= 24 ? '23:00' : nextHour;
                                          setCustomSchedule({
                                            ...customSchedule,
                                            [date]: [...times, validatedHour]
                                          });
                                        }}
                                        className="h-9 rounded-xl border border-dashed border-primary/30 bg-primary/5 px-3 text-xs font-semibold text-primary hover:bg-primary/5 hover:border-primary/40 transition cursor-pointer"
                                      >
                                        + Thêm khung giờ
                                      </button>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                        </div>

                        {/* Reset All Button */}
                        {Object.keys(customSchedule).length > 0 && (
                          <div className="mt-4 flex justify-end">
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmConfig({
                                  isOpen: true,
                                  title: 'Đặt lại lịch đăng',
                                  message: 'Bạn có chắc muốn đặt lại tất cả các ngày về giờ đăng mặc định không?',
                                  isDangerous: true,
                                  confirmText: 'Xác nhận xóa',
                                  cancelText: 'Quay lại',
                                  onConfirm: () => {
                                    setCustomSchedule({});
                                    setConfirmConfig(prev => ({ ...prev, isOpen: false }));
                                  }
                                });
                              }}
                              className="text-[11px] font-bold text-red-655 hover:text-red-800 flex items-center gap-1 cursor-pointer"
                            >
                              Xóa tất cả tùy chỉnh
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {wizardStep === 4 && <div>{videoSummary}{renderError && <p role="alert" className="text-pretty text-error">{renderError}</p>}</div>}
        {/* Wizard Footer Controls */}
        <div className="mt-6 pt-4 border-t border-outline-variant flex items-center justify-between gap-3">
          {wizardStep > 1 ? (
            <button
              type="button"
              onClick={() => wizardStep === 2 ? setShowAdvancedSetup(false) : setWizardStep((prev) => (prev - 1) as 1 | 2 | 3 | 4)}
              className="flex cursor-pointer items-center gap-1.5 rounded-xl border border-outline-variant bg-surface-container-lowest px-5 py-2.5 text-sm font-medium text-on-surface transition-colors hover:bg-surface-container-low"
            >
              <span>◀ Quay lại</span>
            </button>
          ) : (
            <div />
          )}

          {wizardStep < 4 ? (
            <button
              type="button"
              onClick={() => {
                if (wizardStep === 2 && !creationMode) {
                  toast.warning('Vui lòng chọn một bài đăng hoặc chiến dịch nhiều bài.');
                  return;
                }
                setWizardStep((prev) => (prev + 1) as 1 | 2 | 3 | 4);
              }}
              className="ml-auto flex cursor-pointer items-center gap-1.5 rounded-xl bg-primary px-6 py-2.5 text-sm font-medium text-white transition-colors hover:bg-primary/90"
            >
              <span className="inline-flex items-center gap-1 tabular-nums">Tiếp tục (Bước {Math.max(1, wizardStep)}/3) <ArrowRight size={14} /></span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleCreateCampaign()}
              disabled={loading || !creationMode || !initialBrief.trim() || !dayCount || (!isSinglePost && totalPosts > 450) || (isTikTokCampaign && !(integrationIds.TikTok?.length) && !canUseLocalMockTikTokAccount)}
              className="ml-auto flex cursor-pointer items-center gap-2 rounded-xl bg-primary px-6 py-2.5 text-sm font-medium text-white transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {loading ? <Loader2 size={16} className="animate-spin text-white" /> : <Sparkles size={16} />}
              <span>{loading
                ? (isSinglePost ? (isTikTokCampaign ? 'AI đang tạo nội dung TikTok...' : 'AI đang tạo bài viết...') : 'AI đang lập chiến lược và danh sách bài...')
                : (isSinglePost ? (isTikTokCampaign ? '⚡ Tạo nội dung & yêu cầu video' : '⚡ Tạo và đăng ngay 1 bài') : `Tạo kế hoạch chi tiết ${totalPosts || 0} bài`)}</span>
            </button>
          )}
        </div>
      </section>
      </>}
      </div></div>}

      {showHistoryDrawer && (
        <>
          <div
            aria-hidden="true"
            onClick={closeHistoryDrawer}
            className="absolute inset-0 z-30 rounded-xl bg-on-surface/35 lg:hidden"
          />
          <aside
            id="campaign-history-panel"
            aria-label="Lịch sử chiến dịch"
            className="absolute inset-y-0 right-0 z-40 flex w-80 max-w-full min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border border-outline-variant bg-surface-container-lowest p-3 shadow-lg lg:static lg:z-auto lg:h-full lg:w-72 lg:shrink-0 lg:shadow-none"
          >
            <div className="flex items-center justify-between gap-2 pb-2">
              <div className="flex min-w-0 items-center gap-2">
                <h3 className="truncate text-balance text-sm font-semibold text-on-surface">Lịch sử chiến dịch</h3>
                {loadingCampaigns ? (
                  <Loader2 size={14} aria-hidden="true" className="shrink-0 animate-spin text-primary" />
                ) : (
                  <span className="rounded-full bg-surface-container-low px-2 py-0.5 text-xs tabular-nums text-on-surface-variant">
                    {totalCampaigns}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={closeHistoryDrawer}
                aria-label="Đóng lịch sử chiến dịch"
                className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface focus-visible:outline-2 focus-visible:outline-primary"
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>

            <button
              type="button"
              onClick={startNewConversation}
              aria-pressed={newConversationSelected}
              className={cn('campaign-side-item cursor-pointer', newConversationSelected && 'is-active')}
            >
              <Plus size={18} aria-hidden="true" className="shrink-0" />
              <span className="campaign-side-label">Chiến dịch mới</span>
            </button>

            {/* Filter Status Tabs */}
            {campaigns.length > 0 && (
              <div className="mt-2.5">
                <StyledSelect
                  ariaLabel="Lọc chiến dịch"
                  value={filterStatus}
                  options={statusFilterOptions}
                  onChange={(value) => setFilterStatus(value as 'all' | CampaignStatus)}
                  className="h-9"
                />
              </div>
            )}

            {!loadingCampaigns && campaigns.length === 0 ? (
              <p className="px-3 py-8 text-center text-pretty text-xs leading-relaxed text-on-surface-variant">
                Chưa có chiến dịch nào. Nhập ý tưởng ở khung tạo chiến dịch để bắt đầu.
              </p>
            ) : !loadingCampaigns && filteredCampaigns.length === 0 ? (
              <div className="px-3 py-6 text-center text-pretty text-xs leading-relaxed text-on-surface-variant">
                Không tìm thấy chiến dịch nào với trạng thái này.
              </div>
            ) : (
              <div className="mt-3 min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain">
                {filteredCampaigns.map((campaign) => (
                  <CampaignItem
                    key={campaign._id}
                    campaign={campaign}
                    statusLabel={statusLabel}
                    onOpenDetail={(campaignId) => setSelectedCampaignId(campaignId)}
                    onLifecycle={handleLifecycle}
                    compact
                    selected={chatCampaign?._id === campaign._id}
                  />
                ))}

                {/* Pagination Controls */}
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
              </div>
            )}
          </aside>
        </>
      )}

      <CampaignDetailModal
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
          pending_approval: 'bg-amber-50 text-amber-700 border-amber-200 animate-pulse',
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
          verifying: 'AI đang kiểm tra chất lượng...',
          pending_approval: 'Chờ duyệt',
          ready_to_publish: 'Sẵn sàng đăng',
          publishing: 'Đang kết nối nền tảng để đăng...',
          published: 'Đã đăng thành công',
          failed: 'Thất bại',
          cancelled: 'Đã hủy',
          skipped: 'Đã bỏ qua',
          retrying: 'AI đang thử lại tác vụ...',
          needs_attention: 'Cần chú ý',
        }}
        onActivate={async (campaignId) => {
          const result = await marketingCampaignService.activate(campaignId);
          setCampaigns((current) => current.map((item) => item._id === result.campaign._id ? result.campaign : item));
          setChatCampaign((current) => current?._id === result.campaign._id ? result.campaign : current);
          setChatMessages((current) => chatCampaign?._id === result.campaign._id
            ? [...current, { role: 'assistant', text: 'Đã xác nhận. Hệ thống bắt đầu chuẩn bị và đăng bài theo thiết lập.', campaignId }]
            : current);
          const detail = await marketingCampaignService.detail(campaignId);
          setCampaignDetail({ campaign: detail.campaign, slots: detail.slots as CampaignSlot[] });
          const preparationMessage = result.preparation.enqueued > 0
            ? ` ${result.preparation.enqueued} bài đã được đưa vào hàng đợi chuẩn bị.`
            : ' Worker sẽ tự nhận bài theo lịch đã xác nhận.';
          toast.success(`Đã khởi chạy chiến dịch.${preparationMessage}`);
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
        <div className="fixed inset-0 z-50 flex select-none items-center justify-center bg-on-surface/45 p-4">
          <div className="w-full max-w-sm rounded-2xl border border-outline-variant bg-surface-container-lowest p-5 font-sans text-on-surface shadow-xl">
            <h3 className="text-base font-semibold text-on-surface">{confirmConfig.title || 'Xác nhận'}</h3>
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
                className={`cursor-pointer rounded-xl px-4 py-2 text-sm font-medium transition-colors ${confirmConfig.isDangerous ? 'bg-red-600 text-white hover:bg-red-700' : 'bg-primary text-white hover:bg-primary/90'
                  }`}
              >
                {confirmConfig.confirmText || 'Xác nhận'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
