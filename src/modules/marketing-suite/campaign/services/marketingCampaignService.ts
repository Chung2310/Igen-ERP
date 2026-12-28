import { getAccessToken } from '../../shared/services/authService';
import type { CampaignAiEstimate } from '../../../../../shared/marketing-suite/subscription';

export type CampaignStatus = 'draft' | 'preparing' | 'active' | 'paused' | 'completed' | 'cancelled' | 'failed';

export type CampaignActivationIssue = {
  code: string;
  message: string;
  slotId?: string;
};

export class MarketingCampaignRequestError extends Error {
  readonly issues: CampaignActivationIssue[];

  constructor(message: string, issues?: CampaignActivationIssue[], readonly status = 0) {
    super(message);
    this.name = 'MarketingCampaignRequestError';
    this.issues = issues || [];
  }
}

export type TikTokCampaignPublishOptions = {
  caption: string;
  privacyLevel: 'PUBLIC_TO_EVERYONE' | 'MUTUAL_FOLLOW_FRIENDS' | 'FOLLOWER_OF_CREATOR' | 'SELF_ONLY';
  allowComment: boolean;
  allowDuet: boolean;
  allowStitch: boolean;
  brandContentToggle: boolean;
  brandContent: boolean;
  brandOrganic: boolean;
  isAigc: boolean;
  videoDurationSeconds: number;
  consentAccepted: boolean;
};

export type TikTokBatchPublishOptions = Omit<
  TikTokCampaignPublishOptions,
  'caption' | 'videoDurationSeconds'
>;

export interface MarketingCampaignSummary {
  prepareInDraft?: boolean;
  renderCount?: number;
  waitingForIgenCut?: boolean;
  _id: string;
  title: string;
  sourceBrief: string;
  campaignType?: 'single' | 'campaign';
  status: CampaignStatus;
  timezone: string;
  startDate: string;
  endDate: string;
  postsPerDay: number;
  postingTimes: string[];
  platforms: Array<'Facebook' | 'TikTok' | 'Zalo'>;
  candidateCount: number;
  preparationMode?: 'monthly';
  monthlyPreparationLeadDays?: number;
  preparationScheduleVersion?: number;
  contentPillars: string[];
  publishMode?: 'auto' | 'manual';
  captionMode?: 'none' | 'speech' | 'context' | 'combined';
  researchReport?: string;
  contentMatrix?: Array<{
    pillar: string;
    direction: string;
    targetPercentage: number;
    angles: Array<{
      title: string;
      funnel: 'TOFU' | 'MOFU' | 'BOFU';
    }>;
  }>;
  statistics: {
    totalSlots: number;
    publishedSlots: number;
    failedSlots: number;
    estimatedCost?: number;
    actualCost?: number;
    aiCallsEstimated?: number;
    aiCallsUsed?: number;
  };
  companyCode?: string;
  createdAt: string;
}

export interface CampaignSlot {
  _id: string;
  aiCallsUsed?: number;
  pillar: string;
  objective?: string;
  topicBrief: string;
  funnelStage?: 'TOFU' | 'MOFU' | 'BOFU';
  scheduledAt: string;
  status: string;
  variant?: string;
  errorMessage?: string;
  publishedPostUrl?: string;
  platform?: string;
  integrationId?: string;
  approvedBy?: string;
  approvedAt?: string;
  marketingContentId?: string;
  ingestedMedia?: Array<{ sourceUrl: string; url: string; uploadedAt: string }>;
  researchAnalysis?: {
    fingerprint: string;
    context: string;
    model: string;
    researchedAt: string;
    cost: number;
    evidence: Array<{
      source: 'google' | 'facebook' | 'tiktok';
      sourceUrl: string;
      title?: string;
      text: string;
      author?: string;
      publishedAt?: string;
      collectedAt: string;
      metrics?: { views?: number; likes?: number; comments?: number; shares?: number };
    }>;
    apifyRuns: Array<{
      source: 'google' | 'facebook' | 'tiktok';
      actorId: string;
      runId?: string;
      datasetId?: string;
      status: 'succeeded' | 'failed' | 'skipped';
      itemCount: number;
      estimatedCostUsd: number;
      providerCostUsd: number;
      billingMode: 'shadow' | 'live';
      executedAt: string;
      error?: string;
    }>;
    providerCostUsd: number;
    billingMode: 'shadow' | 'live';
    billedAt?: string;
  };
  visualAnalysis?: {
    fingerprint: string;
    sourceUrls: string[];
    summary: string;
    subjects: string[];
    visibleText: string[];
    setting: string;
    visualStyle: string;
    mood: string;
    factualDetails: string[];
    marketingAngles: string[];
    cautions: string[];
    model: string;
    analyzedAt: string;
    cost: number;
    billedAt?: string;
  };
  lastError?: {
    type: string;
    message: string;
    occurredAt: string;
  };
  content?: MarketingContent | null;
}

export interface MarketingContent {
  _id: string;
  title?: string;
  bodyText?: string;
  outline?: string;
  mediaPrompt?: string;
  mediaUrls?: string[];
  imageUrl?: string;
  videoUrl?: string;
  mediaType?: 'text' | 'image' | 'video';
}

export type CampaignSheetDataType =
  | 'short_text'
  | 'long_text'
  | 'number'
  | 'currency'
  | 'date'
  | 'datetime'
  | 'select'
  | 'multi_select'
  | 'url'
  | 'media_url'
  | 'boolean';

export interface CampaignSheetColumn {
  id: string;
  key: string;
  label: string;
  kind: 'system' | 'custom';
  dataType: CampaignSheetDataType;
  systemField?: string;
  required: boolean;
  archived: boolean;
  options?: string[];
  fieldPolicy: 'input' | 'constraint' | 'approved_override' | 'note';
  ai: {
    enabled: boolean;
    instruction?: string;
    allowedSources: Array<'row' | 'campaign' | 'knowledge'>;
    sensitiveBusinessField: boolean;
    knowledgeDocumentTypes?: string[];
  };
  display: {
    order: number;
    width?: number;
    hidden?: boolean;
    frozen?: boolean;
  };
}

export interface CampaignSheetField {
  key: string;
  value: unknown;
  source: 'system' | 'user' | 'ai' | 'knowledge' | 'import';
  locked: boolean;
  updatedBy: string;
  updatedAt: string;
  generationId?: string;
  references?: Array<{
    kind: 'campaign' | 'slot' | 'knowledge_document' | 'knowledge_chunk';
    id: string;
    title?: string;
    version?: string;
    excerpt?: string;
  }>;
}

export interface CampaignSheetRow {
  slotUpdatedAt?: string;
  mediaUrls?: string[];
  slotId: string;
  revision: number;
  readOnly: boolean;
  system: Record<string, unknown>;
  fields: Record<string, CampaignSheetField>;
  updatedAt: string;
}

export interface CampaignSheetData {
  campaign: {
    id: string;
    title: string;
    timezone: string;
    status: CampaignStatus;
    startDate: string;
    endDate: string;
    platforms: Array<'Facebook' | 'TikTok' | 'Zalo'>;
  };
  config: {
    id: string;
    revision: number;
    columns: CampaignSheetColumn[];
  };
  limits: {
    maxCustomColumns: number;
    maxRows: number;
    maxAiRows: number;
    maxBulkCells: number;
  };
  rows: CampaignSheetRow[];
}

export interface CampaignSheetAIJob {
  _id: string;
  status: string;
  totalItems: number;
  completedItems: number;
  failedItems: number;
  conflictedItems: number;
  progress: number;
  estimatedCost: number;
  actualCost: number;
  usageUnit?: 'ai_calls';
  errorMessage?: string;
  proposals: Array<{
    slotId: string;
    expectedRevision: number;
    fields: Array<{
      key: string;
      value: unknown;
      confidence: number;
      references: CampaignSheetField['references'];
      warning?: string;
    }>;
    warnings: string[];
    status: string;
  }>;
}

export interface CampaignSheetRevision {
  _id: string;
  actorType: 'user' | 'ai';
  actorId: string;
  operation: string;
  baseRevision: number;
  changes: Array<{
    slotId: string;
    fieldKey: string;
    before?: unknown;
    after?: unknown;
  }>;
  createdAt: string;
}

export type CampaignAssetOrderFormat = 'image' | 'video' | 'image_video';
export type CampaignAssetOrderStatus = 'draft' | 'needs_assets' | 'ready' | 'bulk_queued' | 'completed' | 'cancelled';
export type CampaignAssetSource = 'manual' | 'sheet' | 'drive' | 'upload';
export type CampaignAssetRole = 'primary' | 'secondary' | 'logo' | 'video' | 'other';

export interface CampaignAssetOrderAsset {
  role: CampaignAssetRole;
  sourceUrl: string;
  originalName?: string;
  source: CampaignAssetSource;
  order: number;
}

export interface CampaignAssetOrder {
  _id: string;
  campaignId: string;
  slotId?: string;
  title: string;
  contentGroup?: string;
  shootingContent?: string;
  productionRequirements?: string;
  quantitySuggestion?: string;
  usageChannels?: 'Facebook';
  source: CampaignAssetSource;
  format: CampaignAssetOrderFormat;
  aspectRatio: '1:1' | '4:5' | '9:16' | '16:9';
  templateId?: string;
  headline: string;
  subheadline?: string;
  cta?: string;
  visualBrief?: string;
  videoScript?: string;
  assets: CampaignAssetOrderAsset[];
  customFields?: Record<string, string>;
  manualFieldKeys?: string[];
  status: CampaignAssetOrderStatus;
  revision: number;
  bulkJobId?: string;
  outputUrls: string[];
  aiProposal?: {
    idempotencyKey: string;
    generationJobId?: string;
    modelName?: string;
    contentGroup?: string;
    shootingContent?: string;
    productionRequirements?: string;
    quantitySuggestion?: string;
    usageChannels?: 'Facebook';
    format?: CampaignAssetOrderFormat;
    headline: string;
    subheadline?: string;
    cta?: string;
    visualBrief?: string;
    videoScript?: string;
    customFields?: Record<string, string>;
    references: Array<{
      kind: 'campaign' | 'slot' | 'knowledge_document' | 'knowledge_chunk';
      id: string;
      title?: string;
      excerpt?: string;
    }>;
    warnings: string[];
    createdAt: string;
    appliedAt?: string;
  };
  createdAt: string;
  updatedAt: string;
  slot?: {
    _id: string;
    topicBrief: string;
    pillar: string;
    platform: string;
    status: string;
    scheduledAt: string;
    mediaType: string;
  };
}

export interface CampaignAssetOrderAIJob {
  _id: string;
  status: 'queued' | 'processing' | 'completed' | 'partial' | 'failed' | 'cancelled';
  totalItems: number;
  completedItems: number;
  failedItems: number;
  skippedItems: number;
  conflictedItems: number;
  progress: number;
  estimatedCost: number;
  actualCost: number;
  usageUnit?: 'ai_calls';
  errorMessage?: string;
  results: Array<{
    orderId: string;
    expectedRevision: number;
    updatedFields: string[];
    warnings: string[];
    status: 'applied' | 'skipped' | 'conflict' | 'failed';
  }>;
}

export interface CampaignAssetOrderBulkImport {
  sourceName: string;
  campaign: CampaignAssetOrderData['campaign'];
  columns: Array<{
    key: string;
    label: string;
    type: 'text' | 'image';
    samples: string[];
  }>;
  rows: Array<{
    id: string;
    selected: boolean;
    cells: Record<string, string>;
  }>;
  skipped: Array<{ orderId: string; reason: string }>;
  missingPrimaryAssetCount: number;
  maxBulkRows: number;
}

export interface CampaignAssetOrderData {
  campaign: { id: string; title: string; timezone: string; platforms: Array<'Facebook' | 'TikTok' | 'Zalo'> };
  slots: Array<{
    _id: string;
    topicBrief: string;
    pillar: string;
    platform: string;
    status: string;
    scheduledAt: string;
    mediaType: string;
    page: string;
  }>;
  customFieldColumns: Array<{ key: string; label: string }>;
  orders: CampaignAssetOrder[];
}

export interface CampaignDriveImportPreview {
  totalOrders: number;
  totalFiles: number;
  mappedOrders: number;
  missingOrders: Array<{
    orderId: string;
    slotId: string;
    title: string;
    scheduledAt: string;
    position: number;
  }>;
  unmatchedFiles: DriveFileItem[];
  mappings: Array<{
    orderId: string;
    slotId: string;
    title: string;
    scheduledAt: string;
    position: number;
    files: DriveFileItem[];
  }>;
  appliedOrders?: number;
  queuedSlots?: number;
}

export interface CampaignBulkImportJob {
  _id: string;
  templateName: string;
  status: 'queued' | 'processing' | 'completed' | 'partial' | 'failed' | 'cancelled';
  totalItems: number;
  completedItems: number;
  failedItems: number;
  progress: number;
  linkedOutputCount: number;
  linkedItemCount: number;
  createdAt: string;
  completedAt?: string;
}

export interface CampaignBulkImportPreview {
  job: CampaignBulkImportJob;
  mappings: Array<{
    orderId: string;
    slotId: string;
    title: string;
    platform: string;
    slotStatus: string;
    scheduledAt?: string;
    currentUrls: string[];
    outputUrls: string[];
    truncatedCount: number;
    canApply: boolean;
    blockedReason?: string;
  }>;
  applicableOrders: number;
  blockedOrders: number;
  linkedOutputCount: number;
  unlinkedOutputCount: number;
  missingOrderIds: string[];
  maxImagesPerOrder: number;
}

export interface CampaignBulkImportResult {
  updatedCount: number;
  attachedSlots: number;
  queuedSlots: number;
  skippedOrders: number;
  truncatedImages: number;
  unmatchedOrderIds: string[];
  jobStatus: string;
}

export interface CampaignAssetOrderBulkPreview {
  orderId: string;
  template: { _id: string; name: string; canvas: { width: number; height: number } };
  values: Record<string, string>;
  mapping: Array<{ layerId: string; fieldName: string; source: string; value: string }>;
  missing: Array<{ layerId: string; fieldName: string; type: 'text' | 'image' }>;
  ready: boolean;
}

export interface MarketingCampaignCalendarSlot {
  _id: string;
  campaignId: string;
  campaignTitle: string;
  campaignType: 'single' | 'campaign';
  scheduledAt: string;
  platform: 'Facebook' | 'TikTok' | 'Zalo';
  status: string;
  mediaType: 'text' | 'image' | 'video' | 'human-video';
  topicBrief: string;
}

function campaignError(status: number, result: {
  errors?: unknown; message?: string; error?: { details?: unknown; message?: string; requestId?: string };
}) {
  const details = result.errors ?? result.error?.details;
  const fields = details && typeof details === 'object'
    ? Object.values(details).flat().filter((item): item is string => typeof item === 'string') : [];
  if (fields.length) return fields.slice(0, 3).join(' ')
    .replaceAll('sourceBrief', 'Nội dung và tài liệu đính kèm')
    .replaceAll('postingTimes', 'Giờ đăng').replaceAll('postsPerDay', 'Số bài mỗi ngày');
  if (status === 413) return 'Dữ liệu gửi lên quá lớn. Hãy giảm dung lượng tệp đính kèm.';
  if (status === 504 || status === 408) return 'Máy chủ phản hồi quá lâu. Kiểm tra danh sách chiến dịch trước khi thử lại.';
  if (status === 502 || status === 503) return 'Máy chủ tạm thời không phản hồi. Hãy thử lại sau ít phút.';
  const message = result.error?.message || result.message;
  if (typeof message === 'string') return message + (result.error?.requestId ? (message.endsWith('.') ? ' ' : '. ') + 'Mã tra cứu ' + result.error.requestId : '');
  if (status === 429) return 'Có quá nhiều yêu cầu. Hãy đợi ít phút rồi thử lại.';
  if (status === 401) return 'Phiên đăng nhập hết hạn. Vui lòng đăng nhập lại.';
  if (status === 403) return 'Tài khoản chưa có quyền thực hiện thao tác này.';
  return `Không nhận được phản hồi hợp lệ từ máy chủ (HTTP ${status}).`;
}

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${getAccessToken()}`,
        ...options?.headers,
      },
    });
  } catch (error) {
    if ((error instanceof Error || error instanceof DOMException) && ['AbortError', 'TimeoutError'].includes(error.name))
      throw new MarketingCampaignRequestError('Phản hồi quá chậm. Kiểm tra trạng thái chiến dịch trước khi thử lại.');
    if (error instanceof TypeError) throw new MarketingCampaignRequestError('Không kết nối được với máy chủ. Hãy kiểm tra kết nối mạng.');
    throw error;
  }
  const result = (await response.json().catch(() => null)) ?? {};
  if (!response.ok) {
    const issues = Array.isArray(result.issues)
      ? result.issues.filter((issue: unknown): issue is CampaignActivationIssue => (
        Boolean(issue)
        && typeof issue === 'object'
        && typeof (issue as CampaignActivationIssue).code === 'string'
        && typeof (issue as CampaignActivationIssue).message === 'string'
      ))
      : undefined;
    if (url.startsWith('/api/v1/marketing-media/igencut/') && [408, 504].includes(response.status)) {
      throw new Error('Máy chủ phản hồi quá lâu. Kiểm tra lịch sử dựng video trước khi thử lại.');
    }
    throw new MarketingCampaignRequestError(campaignError(response.status, result), issues, response.status);
  }
  return result.data as T;
}

export interface CreateMarketingCampaignInput {
  sourceBrief: string;
  campaignType?: 'single' | 'campaign';
  startDate: string;
  endDate: string;
  postsPerDay: number;
  postingTimes: string[];
  timezone: string;
  platforms: Array<'Facebook' | 'TikTok' | 'Zalo'>;
  integrationIds: Partial<Record<'Facebook' | 'TikTok' | 'Zalo', string | string[]>>;
  candidateCount: number;
  qualityMode?: 'premium' | 'budget';
  publishMode?: 'auto' | 'manual';
  studioFilePosts?: number[];
  studioPlans?: import("../../../../../shared/marketing-suite/campaign-studio").CampaignStudioPlan[];
  studioPrompts?: { post: number; image?: string; video?: string }[];
  aiMediaTypes?: ('image' | 'video')[];
  studioImageRatio?: '1:1' | '9:16' | '16:9';
  imageMode?: 'ai' | 'real' | 'order';
  publishOnLaunch?: boolean;
  renderVideos?: RenderVideoInput[];
  initialVideoUrl?: string;
  initialMediaUrls?: string[];
  postMedia?: { post: number; urls: string[] }[];
  googleDriveFolderUrl?: string;
  mediaPolicy: 'text' | 'image' | 'video' | 'auto';
  captionMode?: 'none' | 'speech' | 'context' | 'combined';
  images?: string[];
  customSchedule?: Record<string, string[]>;
  apifySources?: string[];
}

export type RenderVideoInput = { posts: number[]; sourceId?: string; openingImageId?: string; aspectRatio?: "9:16" | "16:9"; clipId?: string; style: string; notes: string; targetDevice?: string };
export type RenderDeviceOption = import('../../../../../shared/marketing-suite/igencut-render-styles').IGenCutDevice;
export type IGenCutPairing = { pairingToken: string; expiresAt: number };
export type RenderSourceMedia = {
  _id: string;
  url: string;
  prompt?: string;
  createdAt?: string;
  metadata?: { status?: string; title?: string; thumbnailUrl?: string };
};
export type RenderVideoState = {
  notes?: string; slideBrief?: string; styleName?: string; aspectRatio?: string;
  _id: string; posts: number[]; slots?: string[]; skippedPosts?: number[];
  status: string; progress: number; delivering?: boolean; error?: string; result?: string;
  targetDeviceName?: string; workerDeviceName?: string | null;
};
export type StudioRenderTask = Omit<RenderVideoState, 'posts' | 'slots' | 'skippedPosts'> & {style:string; styleName?:string; createdAt:string; generation:number; finalizing?:boolean};
type CreationResult = {
  campaign: MarketingCampaignSummary;
  onlineDevices?: number;
  preparation: { enqueued: number; deferred: number };
};
type CreationStatus = { state: 'running'; message: string } | { state: 'failed'; message: string } | ({ state: 'completed' } & CreationResult);
const campaignUrl = '/api/v1/marketing-campaigns';

// Storage can be disabled. Retain the current attempt in memory in that case.
const pendingPlans = new Map<string, string>();
async function planAttempt(body: string) {
  const digest = crypto.subtle && await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body));
  const key = digest ? 'campaign.pending.' + Array.from(new Uint8Array(digest)).join('.') : body;
  let id = pendingPlans.get(key);
  if (digest) {
    try { id ||= sessionStorage.getItem(key) || undefined; } catch { /* tab storage unavailable */ }
  }
  if (!id) {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    id = Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('')
      .replace(/^(........)(....)(....)(....)(............)$/, '$1-$2-$3-$4-$5');
    if (digest) {
      try { sessionStorage.setItem(key, id); } catch { /* use memory only */ }
    }
  }
  pendingPlans.set(key, id);
  return { id, clear() {
    pendingPlans.delete(key);
    if (digest) {
      try { sessionStorage.removeItem(key); } catch { /* use memory only */ }
    }
  } };
}

async function createPlan(body: string, progress: (message: string) => void): Promise<CreationResult> {
  const { id, clear } = await planAttempt(body);
  let accepted = false;
  let failures = 0;
  for (;;) {
    let job: CreationStatus;
    try {
      if (!accepted) {
        const data = await request<{ jobId: string }>(campaignUrl + '/creation-jobs', {
          method: 'POST', headers: { 'Idempotency-Key': id }, body, signal: AbortSignal.timeout(45_000),
        });
        if (data?.jobId !== id) throw new MarketingCampaignRequestError('Máy chủ chưa xác nhận lượt tạo.');
        accepted = true;
      }
      job = await request<CreationStatus>(campaignUrl + '/creation-jobs/' + id, {
        cache: 'no-store', signal: AbortSignal.timeout(15_000),
      });
      if (!job || !['running', 'completed', 'failed'].includes(job.state))
        throw new MarketingCampaignRequestError('Chưa nhận được trạng thái tạo chiến dịch.');
      failures = 0;
    } catch (error) {
      const status = error instanceof MarketingCampaignRequestError ? error.status : -1;
      if ([0, 408, 429, 502, 503, 504].includes(status) && ++failures <= 3) {
        progress('Kết nối gián đoạn. Đang kiểm tra lại cùng lượt tạo…');
        await new Promise(resolve => setTimeout(resolve, 1500 * failures));
        continue;
      }
      if (!accepted && [400, 409, 413, 422].includes(status)) clear();
      if (accepted || [0, 408, 502, 503, 504].includes(status)) {
        const message = error instanceof Error ? error.message : 'Chưa nhận được kết quả.';
        throw new MarketingCampaignRequestError(message + ' Mã tra cứu ' + id.slice(0, 8) + '. Kiểm tra danh sách chiến dịch trước khi tạo lại.');
      }
      throw error;
    }
    if (job.state !== 'running') {
      clear();
      if (job.state === 'failed') throw new MarketingCampaignRequestError(job.message + ' Mã tra cứu ' + id.slice(0, 8));
      return job;
    }
    progress(job.message);
    await new Promise(resolve => setTimeout(resolve, 2500));
  }
}

export const marketingCampaignService = {
  getPlannerDraft() {
    return request<{ scope: string; revision: number; snapshot: string | null }>('/api/v1/marketing-campaigns/planner-draft');
  },
  savePlannerDraft(revision: number, snapshot: string | null, scope: string) {
    const body = JSON.stringify({ scope, revision, snapshot });
    return request<{ revision: number }>('/api/v1/marketing-campaigns/planner-draft', {
      method: 'PUT', body, keepalive: new Blob([body]).size < 60000,
    });
  },
  uploadStudioReference(file: Blob) {
    return request<{id:string}>(campaignUrl + '/studio-references', { method: 'POST', headers: {'Content-Type':'application/octet-stream'}, body: file });
  },
  optimizeStudioPrompt(kind: 'image' | 'video', prompt: string) {
    return request<{ prompt: string }>(`/api/v1/chatbot/assistant/studio/${kind}s/optimize-prompt`, {
      method: 'POST', body: JSON.stringify({ prompt }),
    });
  },
  renderDevices(signal: AbortSignal) {
    return request<RenderDeviceOption[]>('/api/v1/marketing-media/igencut/render-devices', { signal, cache: 'no-store' });
  },
  pairDevice() {
    return request<IGenCutPairing>('/api/v1/marketing-media/igencut/pair-device', { method:'POST' });
  },
  uploadOpeningImage(file: File) {
    return request<{id:string}>('/api/v1/marketing-media/igencut/render-sources/opening-image', {method:'POST',headers:{'Content-Type':file.type},body:file});
  },
  uploadRenderSource(file: File) {
    return request<{id:string}>('/api/v1/marketing-media/igencut/render-sources', { method:'POST', headers:{'Content-Type':file.type || 'video/mp4'}, body:file });
  },
  importRenderSourceFromMedia(mediaId: string) {
    return request<{id:string}>(`/api/v1/marketing-media/igencut/render-sources/from-media/${encodeURIComponent(mediaId)}`, { method:'POST' });
  },
  renderSourceMediaLibrary() {
    return request<RenderSourceMedia[]>('/api/v1/marketing-media/igencut/render-sources/media-library');
  },
  submitStudioVideo(input: Omit<RenderVideoInput, 'posts'>) {
    return request<{id:string}>('/api/v1/marketing-media/igencut/tasks', {method:'POST', body:JSON.stringify(input)});
  },
  studioVideos(signal: AbortSignal) {
    return request<StudioRenderTask[]>('/api/v1/marketing-media/igencut/tasks', {signal, cache:'no-store'});
  },
  cancelStudioVideo(id: string, generation: number) {
    return request<boolean>('/api/v1/marketing-media/igencut/tasks/' + encodeURIComponent(id) + '/cancel', {method:'POST', body:JSON.stringify({generation})});
  },
  retryStudioVideo(id: string) {
    return request<boolean>('/api/v1/marketing-media/igencut/tasks/' + encodeURIComponent(id) + '/retry', {method:'POST'});
  },
  renderTasks(id: string) { return request<{tasks:RenderVideoState[];online:number;busy:number}>('/api/v1/marketing-campaigns/' + id + '/render-tasks'); },
  approveSlide(id: string, task: string, notes: string) {
    return request<boolean>('/api/v1/marketing-campaigns/' + id + '/render-tasks/' + task + '/approve', {
      method: 'POST', body: JSON.stringify({ notes }),
    });
  },
  retryRender(id: string, task: string) { return request<boolean>('/api/v1/marketing-campaigns/' + id + '/render-tasks/' + task + '/retry', {method:'POST'}); },
  estimateAi(input: CreateMarketingCampaignInput): Promise<CampaignAiEstimate> {
    return request<CampaignAiEstimate>('/api/v1/marketing-campaigns/estimate-ai', { method: 'POST', body: JSON.stringify(input) });
  },
  remove(id: string) {
    return request<boolean>('/api/v1/marketing-campaigns/' + encodeURIComponent(id), { method: 'DELETE' });
  },

  list(page: number = 1, limit: number = 10, search = '', status: CampaignStatus | 'all' = 'all', createdFrom = '', createdTo = '') {
    const query = new URLSearchParams({ page: String(page), limit: String(limit) });
    if (search.trim()) query.set('search', search.trim());
    if (status !== 'all') query.set('status', status);
    if (createdFrom) query.set('createdFrom', createdFrom);
    if (createdTo) query.set('createdTo', createdTo);
    return request<{ campaigns: MarketingCampaignSummary[]; pagination: { page: number; limit: number; total: number; totalPages: number } }>(
      `/api/v1/marketing-campaigns?${query}`
    );
  },

  calendar(startDate: string, endDate: string) {
    const query = new URLSearchParams({ startDate, endDate });
    return request<{ timezone: string; slots: MarketingCampaignCalendarSlot[] }>(
      `/api/v1/marketing-campaigns/calendar?${query.toString()}`
    );
  },

  create(input: CreateMarketingCampaignInput, progress: (message: string) => void = () => {}) {
    const body = JSON.stringify(input);
    return createPlan(body, progress);
  },

  detail(id: string) {
    return request<{ campaign: MarketingCampaignSummary; slots: unknown[] }>(`/api/v1/marketing-campaigns/${id}`);
  },

  activate(id: string) {
    return request<{
      campaign: MarketingCampaignSummary;
      preparation: { enqueued: number; deferred: number };
    }>(`/api/v1/marketing-campaigns/${id}/activate`, { method: 'POST' });
  },

  lifecycle(id: string, action: 'pause' | 'resume' | 'cancel') {
    return request<MarketingCampaignSummary>(`/api/v1/marketing-campaigns/${id}/${action}`, { method: 'POST' });
  },

  retrySlot(campaignId: string, slotId: string) {
    return request<unknown>(`/api/v1/marketing-campaigns/${campaignId}/slots/${slotId}/retry`, { method: 'POST' });
  },

  retryAllSlots(campaignId: string) {
    return request<{ retriedCount: number }>(`/api/v1/marketing-campaigns/${campaignId}/retry-all`, { method: 'POST' });
  },

  approveSlot(campaignId: string, slotId: string, tiktokPublishOptions?: TikTokCampaignPublishOptions) {
    return request<unknown>(`/api/v1/marketing-campaigns/${campaignId}/slots/${slotId}/approve`, {
      method: 'POST',
      body: JSON.stringify(tiktokPublishOptions ? { tiktokPublishOptions } : {}),
    });
  },

  approveTikTokSlots(
    campaignId: string,
    slotIds: string[],
    tiktokPublishOptions: TikTokBatchPublishOptions,
    videoDurations: Record<string, number>,
  ) {
    return request<{ approvedCount: number }>(`/api/v1/marketing-campaigns/${campaignId}/tiktok/batch-approve`, {
      method: 'POST',
      body: JSON.stringify({ slotIds, tiktokPublishOptions, videoDurations }),
    });
  },

  publishNowSlot(campaignId: string, slotId: string, tiktokPublishOptions?: TikTokCampaignPublishOptions) {
    return request<unknown>(`/api/v1/marketing-campaigns/${campaignId}/slots/${slotId}/publish-now`, {
      method: 'POST',
      body: JSON.stringify(tiktokPublishOptions ? { tiktokPublishOptions } : {}),
    });
  },

  updateSlotContent(campaignId: string, slotId: string, updates: { title?: string; bodyText?: string; outline?: string; mediaPrompt?: string }) {
    return request<unknown>(`/api/v1/marketing-campaigns/${campaignId}/slots/${slotId}/content`, {
      method: 'PATCH',
      body: JSON.stringify(updates),
    });
  },

  setPostMedia(campaignId: string, slotId: string, urls: string[], updatedAt: string) {
    return request<boolean>(`/api/v1/marketing-campaigns/${campaignId}/slots/${slotId}/media`, {
      method: 'PUT', body: JSON.stringify({ urls, updatedAt }),
    });
  },

  replaceSlotImage(campaignId: string, slotId: string, imageBase64OrUrl: string) {
    return request<unknown>(`/api/v1/marketing-campaigns/${campaignId}/slots/${slotId}/replace-image`, {
      method: 'POST',
      body: JSON.stringify({ image: imageBase64OrUrl }),
    });
  },

  getShareLink(campaignId: string, slotId: string) {
    return request<{ shareLink: string }>(`/api/v1/marketing-campaigns/${campaignId}/slots/${slotId}/share-link`);
  },

  rejectSlot(campaignId: string, slotId: string, reason: string) {
    return request<unknown>(`/api/v1/marketing-campaigns/${campaignId}/slots/${slotId}/reject`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
  },

  async getPublicSlot(token: string) {
    const response = await fetch(`/api/v1/marketing-campaigns/public/slots/${token}`);
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.message || 'Không thể lấy chi tiết bài viết.');
    return result.data as { slot: CampaignSlot; content: MarketingContent | null; campaign: MarketingCampaignSummary };
  },

  async publicSlotAction(token: string, action: 'approve' | 'reject', reason?: string) {
    const response = await fetch(`/api/v1/marketing-campaigns/public/slots/${token}/${action}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ reason }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.message || 'Không thể xử lý phê duyệt bài viết.');
    return result.data;
  },

  getDailyShareLink(campaignId: string, date: string) {
    return request<{ shareLink: string }>(`/api/v1/marketing-campaigns/${campaignId}/dates/${date}/share-link`);
  },

  async getPublicDailySlots(token: string) {
    const response = await fetch(`/api/v1/marketing-campaigns/public/dates/${token}`);
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.message || 'Không thể lấy danh sách bài viết theo ngày.');
    return result.data as { campaign: MarketingCampaignSummary; slots: (CampaignSlot & { content: MarketingContent | null })[]; date: string };
  },

  async publicDailySlotAction(token: string, slotId: string, action: 'approve' | 'reject', reason?: string) {
    const response = await fetch(`/api/v1/marketing-campaigns/public/dates/${token}/slots/${slotId}/${action}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ reason }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.message || 'Không thể xử lý phê duyệt bài viết.');
    return result.data;
  },

  async updatePublicDailySlotContent(token: string, slotId: string, updates: { title?: string; bodyText?: string }) {
    const response = await fetch(`/api/v1/marketing-campaigns/public/dates/${token}/slots/${slotId}/content`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(updates),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.message || 'Không thể lưu chỉnh sửa bài viết.');
    return result.data as { slot: CampaignSlot; content: MarketingContent | null };
  },

  getMonthlyShareLink(campaignId: string, startDate: string, endDate: string) {
    return request<{ shareLink: string }>(`/api/v1/marketing-campaigns/${campaignId}/monthly/${startDate}/${endDate}/share-link`);
  },

  async getPublicMonthlySlots(token: string) {
    const response = await fetch(`/api/v1/marketing-campaigns/public/monthly/${token}`);
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.message || 'Không thể lấy danh sách bài viết theo tháng.');
    return result.data as { campaign: MarketingCampaignSummary; slots: (CampaignSlot & { content: MarketingContent | null })[]; startDate: string; endDate: string };
  },

  async publicMonthlySlotAction(token: string, slotId: string, action: 'approve' | 'reject', reason?: string) {
    const response = await fetch(`/api/v1/marketing-campaigns/public/monthly/${token}/slots/${slotId}/${action}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ reason }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.message || 'Không thể xử lý phê duyệt bài viết.');
    return result.data;
  },

  async publicMonthlyBulkAction(token: string, slotIds: string[], action: 'approve' | 'reject', reason?: string) {
    const response = await fetch(`/api/v1/marketing-campaigns/public/monthly/${token}/bulk-action`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ slotIds, action, reason }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.message || 'Không thể xử lý phê duyệt hàng loạt bài viết.');
    return result.data;
  },

  batchPrepare(campaignId: string, startDate: string, endDate: string) {
    return request<{ enqueued: number; skipped: number }>(`/api/v1/marketing-campaigns/${campaignId}/batch-prepare`, {
      method: 'POST',
      body: JSON.stringify({ startDate, endDate }),
    });
  },

  previewDrive(googleDriveFolderUrl: string) {
    return request<DriveFileItem[]>('/api/v1/marketing-campaigns/preview-drive', {
      method: 'POST',
      body: JSON.stringify({ googleDriveFolderUrl }),
    });
  },

  getSheet(campaignId: string) {
    return request<CampaignSheetData>(`/api/v1/marketing-campaigns/${campaignId}/sheet`);
  },

  getAssetOrders(campaignId: string) {
    return request<CampaignAssetOrderData>(`/api/v1/marketing-campaigns/${campaignId}/asset-orders`);
  },

  previewAssetOrderDriveImport(campaignId: string, googleDriveFolderUrl: string) {
    return request<CampaignDriveImportPreview>(`/api/v1/marketing-campaigns/${campaignId}/asset-orders/drive-import/preview`, {
      method: 'POST',
      body: JSON.stringify({ googleDriveFolderUrl }),
    });
  },

  applyAssetOrderDriveImport(campaignId: string, googleDriveFolderUrl: string) {
    return request<CampaignDriveImportPreview>(`/api/v1/marketing-campaigns/${campaignId}/asset-orders/drive-import/apply`, {
      method: 'POST',
      body: JSON.stringify({ googleDriveFolderUrl }),
    });
  },

  createAssetOrder(campaignId: string, input: {
    slotId?: string;
    title?: string;
    contentGroup?: string;
    shootingContent?: string;
    productionRequirements?: string;
    quantitySuggestion?: string;
    usageChannels?: 'Facebook';
    source?: CampaignAssetSource;
    format?: CampaignAssetOrderFormat;
    aspectRatio?: CampaignAssetOrder['aspectRatio'];
    templateId?: string;
    headline?: string;
    subheadline?: string;
    cta?: string;
    visualBrief?: string;
    videoScript?: string;
    assets?: CampaignAssetOrderAsset[];
    customFields?: Record<string, string>;
  }) {
    return request<CampaignAssetOrder>(`/api/v1/marketing-campaigns/${campaignId}/asset-orders`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  updateAssetOrder(campaignId: string, orderId: string, input: {
    expectedRevision: number;
    slotId?: string;
    title?: string;
    contentGroup?: string;
    shootingContent?: string;
    productionRequirements?: string;
    quantitySuggestion?: string;
    usageChannels?: 'Facebook';
    source?: CampaignAssetSource;
    format?: CampaignAssetOrderFormat;
    aspectRatio?: CampaignAssetOrder['aspectRatio'];
    templateId?: string;
    headline?: string;
    subheadline?: string;
    cta?: string;
    visualBrief?: string;
    videoScript?: string;
    assets?: CampaignAssetOrderAsset[];
    customFields?: Record<string, string>;
  }) {
    return request<CampaignAssetOrder>(`/api/v1/marketing-campaigns/${campaignId}/asset-orders/${orderId}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
  },

  archiveAssetOrder(campaignId: string, orderId: string) {
    return request<CampaignAssetOrder>(`/api/v1/marketing-campaigns/${campaignId}/asset-orders/${orderId}`, {
      method: 'DELETE',
    });
  },

  previewAssetOrderAI(campaignId: string, orderId: string, input: { idempotencyKey: string; instruction?: string }) {
    return request<CampaignAssetOrder>(`/api/v1/marketing-campaigns/${campaignId}/asset-orders/${orderId}/ai/preview`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  addAssetOrderCustomField(campaignId: string, label: string) {
    return request<{ key: string; label: string }>(`/api/v1/marketing-campaigns/${campaignId}/asset-orders/custom-fields`, {
      method: 'POST',
      body: JSON.stringify({ label }),
    });
  },

  archiveAssetOrderCustomField(campaignId: string, fieldKey: string) {
    return request<{ key: string; archived: boolean }>(`/api/v1/marketing-campaigns/${campaignId}/asset-orders/custom-fields/${fieldKey}`, {
      method: 'DELETE',
    });
  },

  fillAllAssetOrdersAI(campaignId: string, input: { idempotencyKey: string; instruction?: string; overwritePolicy?: 'empty_only' | 'replace_ai'; orderIds?: string[] }) {
    return request<CampaignAssetOrderAIJob>(`/api/v1/marketing-campaigns/${campaignId}/asset-orders/ai/fill-all`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  getFillAllAssetOrdersAIJob(campaignId: string, jobId: string) {
    return request<CampaignAssetOrderAIJob>(`/api/v1/marketing-campaigns/${campaignId}/asset-orders/ai/jobs/${jobId}`);
  },

  cancelFillAllAssetOrdersAIJob(campaignId: string, jobId: string) {
    return request<CampaignAssetOrderAIJob>(`/api/v1/marketing-campaigns/${campaignId}/asset-orders/ai/jobs/${jobId}/cancel`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },

  exportAssetOrdersForBulk(campaignId: string) {
    return request<CampaignAssetOrderBulkImport>(`/api/v1/marketing-campaigns/${campaignId}/asset-orders/bulk-import`);
  },

  listBulkImportJobs(campaignId: string) {
    return request<CampaignBulkImportJob[]>(`/api/v1/marketing-campaigns/${campaignId}/asset-orders/bulk-import/jobs`);
  },

  previewAssetOrdersFromBulkImport(campaignId: string, jobId: string) {
    return request<CampaignBulkImportPreview>(`/api/v1/marketing-campaigns/${campaignId}/asset-orders/bulk-import/preview`, {
      method: 'POST',
      body: JSON.stringify({ jobId }),
    });
  },

  syncAssetOrdersFromBulkImport(campaignId: string, jobId: string, mode: 'replace' | 'append' = 'replace') {
    return request<CampaignBulkImportResult>(`/api/v1/marketing-campaigns/${campaignId}/asset-orders/bulk-import/sync`, {
      method: 'POST',
      body: JSON.stringify({ jobId, mode }),
    });
  },

  applyAssetOrderAI(campaignId: string, orderId: string, input: {
    expectedRevision: number;
    fieldKeys?: Array<
      | 'contentGroup'
      | 'shootingContent'
      | 'productionRequirements'
      | 'quantitySuggestion'
      | 'usageChannels'
      | 'format'
      | 'headline'
      | 'subheadline'
      | 'cta'
      | 'visualBrief'
      | 'videoScript'
      | 'customFields'
    >;
  }) {
    return request<CampaignAssetOrder>(`/api/v1/marketing-campaigns/${campaignId}/asset-orders/${orderId}/ai/apply`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  dismissAssetOrderAI(campaignId: string, orderId: string) {
    return request<CampaignAssetOrder>(`/api/v1/marketing-campaigns/${campaignId}/asset-orders/${orderId}/ai/dismiss`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },

  previewAssetOrderBulk(campaignId: string, orderId: string, templateId: string) {
    return request<CampaignAssetOrderBulkPreview>(`/api/v1/marketing-campaigns/${campaignId}/asset-orders/${orderId}/bulk/preview`, {
      method: 'POST',
      body: JSON.stringify({ templateId }),
    });
  },

  createAssetOrderBulk(campaignId: string, orderId: string, input: { templateId: string; idempotencyKey: string }) {
    return request<{ order: CampaignAssetOrder; job: { _id: string; status: string } }>(`/api/v1/marketing-campaigns/${campaignId}/asset-orders/${orderId}/bulk`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  syncAssetOrderBulk(campaignId: string, orderId: string) {
    return request<CampaignAssetOrder>(`/api/v1/marketing-campaigns/${campaignId}/asset-orders/${orderId}/bulk/sync`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },

  addSheetColumn(campaignId: string, input: {
    label: string;
    key?: string;
    dataType: CampaignSheetDataType;
    required?: boolean;
    options?: string[];
    fieldPolicy?: CampaignSheetColumn['fieldPolicy'];
    ai?: Partial<CampaignSheetColumn['ai']>;
  }) {
    return request<CampaignSheetData['config']>(`/api/v1/marketing-campaigns/${campaignId}/sheet/columns`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  addSheetRow(campaignId: string, input: {
    date: string;
    time: string;
    platform: 'Facebook' | 'TikTok' | 'Zalo';
    pillar?: string;
    objective: string;
    topicBrief: string;
    funnelStage?: 'TOFU' | 'MOFU' | 'BOFU';
    mediaType: 'text' | 'image' | 'video' | 'human-video';
    mediaSource?: 'drive' | 'ai' | 'upload' | 'production_order' | 'none';
  }) {
    return request<CampaignSlot>(`/api/v1/marketing-campaigns/${campaignId}/sheet/rows`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  updateSheetColumn(campaignId: string, columnId: string, input: Partial<CampaignSheetColumn>) {
    return request<CampaignSheetData['config']>(`/api/v1/marketing-campaigns/${campaignId}/sheet/columns/${encodeURIComponent(columnId)}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
  },

  archiveSheetColumn(campaignId: string, columnId: string) {
    return request<CampaignSheetData['config']>(`/api/v1/marketing-campaigns/${campaignId}/sheet/columns/${encodeURIComponent(columnId)}`, {
      method: 'DELETE',
    });
  },

  updateSheetRow(campaignId: string, slotId: string, input: {
    expectedRevision: number;
    changes: Array<{ key: string; value?: unknown; locked?: boolean }>;
  }) {
    return request<{
      slotId: string;
      revision: number;
      system: Record<string, unknown>;
      fields: Record<string, CampaignSheetField>;
    }>(`/api/v1/marketing-campaigns/${campaignId}/sheet/rows/${slotId}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
  },

  updateSheetCells(campaignId: string, input: {
    rows: Array<{
      slotId: string;
      expectedRevision: number;
      changes: Array<{ key: string; value?: unknown; locked?: boolean }>;
    }>;
  }) {
    return request<{
      results: Array<{
        slotId: string;
        revision: number;
        system: Record<string, unknown>;
        fields: Record<string, CampaignSheetField>;
      }>;
      conflicts: Array<{ slotId: string; code?: string; message: string }>;
      updatedCells: number;
    }>(`/api/v1/marketing-campaigns/${campaignId}/sheet/cells`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
  },

  previewSheetAI(campaignId: string, input: {
    postDraft?: { title: string; bodyText: string; scheduledAt: string };
    slotId: string;
    targetFieldKeys: string[];
    expectedRevision: number;
    overwritePolicy?: 'empty_only' | 'suggest_only' | 'replace_selected';
    instruction?: string;
    idempotencyKey: string;
  }) {
    return request<CampaignSheetAIJob>(`/api/v1/marketing-campaigns/${campaignId}/sheet/ai/preview`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  applySheetAI(campaignId: string, jobId: string, fieldKeys?: string[]) {
    return request<{ job: CampaignSheetAIJob; applied: number; conflicted: number; failed: number }>(
      `/api/v1/marketing-campaigns/${campaignId}/sheet/ai/jobs/${jobId}/apply`,
      {
        method: 'POST',
        body: JSON.stringify({ fieldKeys }),
      }
    );
  },

  createSheetAIJob(campaignId: string, input: {
    slotIds: string[];
    targetFieldKeys: string[];
    overwritePolicy?: 'empty_only' | 'suggest_only' | 'replace_selected';
    idempotencyKey: string;
  }) {
    return request<CampaignSheetAIJob>(`/api/v1/marketing-campaigns/${campaignId}/sheet/ai/jobs`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  getSheetAIJob(campaignId: string, jobId: string) {
    return request<CampaignSheetAIJob>(`/api/v1/marketing-campaigns/${campaignId}/sheet/ai/jobs/${jobId}`);
  },

  cancelSheetAIJob(campaignId: string, jobId: string) {
    return request<CampaignSheetAIJob>(`/api/v1/marketing-campaigns/${campaignId}/sheet/ai/jobs/${jobId}/cancel`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },

  retrySheetAIJob(campaignId: string, jobId: string) {
    return request<CampaignSheetAIJob>(`/api/v1/marketing-campaigns/${campaignId}/sheet/ai/jobs/${jobId}/retry`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },

  listSheetRevisions(campaignId: string, limit = 50) {
    return request<CampaignSheetRevision[]>(
      `/api/v1/marketing-campaigns/${campaignId}/sheet/revisions?limit=${limit}`
    );
  },

  revertSheetRevision(campaignId: string, revisionId: string) {
    return request<{ revertedRows: number; conflicts: string[] }>(
      `/api/v1/marketing-campaigns/${campaignId}/sheet/revisions/${revisionId}/revert`,
      { method: 'POST', body: JSON.stringify({}) }
    );
  },
};

export interface DriveFileItem {
  id: string;
  name: string;
  directUrl: string;
  isVideo: boolean;
  isMedia?: boolean;
}
