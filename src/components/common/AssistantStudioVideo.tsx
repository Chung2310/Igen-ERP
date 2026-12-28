import { useCampaignToolDraft, useStudioBatch, studioReference } from "./StudioPostContext";
import { campaignVideoModels } from "../../../shared/marketing-suite/campaign-studio";
import { StudioPostContext } from "./StudioPostContext";
import { useCallback, useContext, useEffect, useId, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import {
  ChevronRight,
  Copy,
  Download,
  ImagePlus,
  Info,
  LoaderCircle,
  Mic,
  MicOff,
  Play,
  Plus,
  Redo2,
  Undo2,
  Video,
  WandSparkles,
  X,
} from "lucide-react";
import { cn } from "../../modules/student-management/lib/utils";
import { StyledSelect } from "./StyledSelect";
import { ErpModal } from "./ErpModal";
import { captureStudioVideoLastFrame } from "./studioVideoFrame";
import {
  fetchMergedStudioVideoBlobUrl,
  fetchStudioVideoBlobUrl,
  optimizeStudioVideoPrompt,
  pollStudioVideoStatus,
  studioVideoBackupModelId,
  studioVideoBusyMessage,
  studioVideoAspectRatios,
  studioVideoMaxDuration,
  studioVideoMaxPromptLength,
  studioVideoMaxReferenceImages,
  studioVideoMaxReferenceVideos,
  studioVideoMinDuration,
  studioVideoModelLabel,
  studioVideoResolutions,
  submitStudioVideo,
  type StudioVideoAspectRatio,
  type StudioVideoHistoryPayload,
  type StudioVideoResolution,
  type StudioVideoJobStatus,
  type StudioVideoPollResponse,
} from "./assistantStudioVideoApi";
import { getAssistantSpeechHistoryUserId } from "../../services/assistantSpeechHistory";
import {
  listAssistantStudioCreationHistory,
  saveAssistantStudioCreationHistory,
  updateAssistantStudioCreationHistory,
  type AssistantStudioCreationRecord,
} from "../../services/assistantStudioHistory";
import { AssistantStudioBreadcrumb } from "./AssistantStudioBreadcrumb";
import {
  AssistantStudioHistoryAction,
  AssistantStudioHistoryDrawer,
  AssistantStudioHistoryKindIcon,
} from "./AssistantStudioHistoryDrawer";
import { assistantStudioTitleAccentClass, assistantStudioTitleClass } from "./assistantStudioTitleStyles";

const focusClass = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface";
const maxImageBytes = 4 * 1024 * 1024;
const maxVideoBytes = 15 * 1024 * 1024;
const pollIntervalMs = 30_000;
const maxPollAttempts = 60;
const pollRequestRetryLimit = 3;

class StudioVideoJobError extends Error {
  constructor(message: string, readonly jobStatus?: StudioVideoJobStatus) {
    super(message);
    this.name = "StudioVideoJobError";
  }
}

function waitForStudioVideoDelay(milliseconds: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }
    const cleanup = () => signal.removeEventListener("abort", onAbort);
    const timeout = window.setTimeout(() => {
      cleanup();
      resolve();
    }, milliseconds);
    const onAbort = () => {
      window.clearTimeout(timeout);
      cleanup();
      reject(new DOMException("Aborted", "AbortError"));
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

async function waitForStudioVideoCompletion(jobId: string, signal: AbortSignal): Promise<void> {
  let consecutiveErrors = 0;
  for (let attempt = 0; attempt < maxPollAttempts; attempt += 1) {
    if (signal.aborted) throw new DOMException("Aborted", "AbortError");
    let poll: StudioVideoPollResponse;
    try {
      poll = await pollStudioVideoStatus(jobId, signal);
      consecutiveErrors = 0;
    } catch (error) {
      if ((error as Error)?.name === "AbortError") throw error;
      consecutiveErrors += 1;
      if (consecutiveErrors >= pollRequestRetryLimit) {
        throw new StudioVideoJobError("Chưa kiểm tra được trạng thái tác vụ tạo video.");
      }
      await waitForStudioVideoDelay(3_000 * consecutiveErrors, signal);
      attempt -= 1;
      continue;
    }

    if (poll.status === "completed") return;
    if (poll.status === "failed" || poll.status === "cancelled" || poll.status === "expired") {
      throw new StudioVideoJobError(
        poll.error || "Quá trình tạo video không thành công.",
        poll.status,
      );
    }
    if (attempt < maxPollAttempts - 1) await waitForStudioVideoDelay(pollIntervalMs, signal);
  }
  throw new StudioVideoJobError("Video đang xử lý lâu hơn dự kiến.");
}

async function fetchStudioVideoWithRetry(jobId: string, signal: AbortSignal): Promise<string> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (signal.aborted) throw new DOMException("Aborted", "AbortError");
    try {
      return await fetchStudioVideoBlobUrl(jobId, signal);
    } catch (error) {
      if ((error as Error)?.name === "AbortError") throw error;
      lastError = error;
      if (attempt < 2) await waitForStudioVideoDelay(2_000 * (attempt + 1), signal);
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Không thể tải video kết quả.");
}

function studioVideoHistorySummary(payload: StudioVideoHistoryPayload, status: StudioVideoJobStatus): string {
  const settings = `${payload.resolution} · ${payload.aspectRatio} · ${payload.totalDuration ?? payload.duration}s`;
  const prefix = payload.sourceJobId ? "Mở rộng video · " : "";
  if (status === "completed") return `${prefix}${settings}`;
  if (status === "failed" || status === "cancelled" || status === "expired") return `${prefix}Không tạo được · ${settings}`;
  return `${prefix}Đang xử lý · ${settings}`;
}

function studioVideoLineage(payload: StudioVideoHistoryPayload): string[] {
  return [...(payload.sourceJobIds ?? (payload.sourceJobId ? [payload.sourceJobId] : [])), payload.jobId];
}

function videoErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  return message && /[^\x00-\x7F]/.test(message) ? message : studioVideoBusyMessage;
}

type UploadedReference = {
  id: string;
  name: string;
  dataUrl: string;
};

type VideoTemplateSample = {
  id: string;
  category: string;
  title: string;
  imageUrl: string;
  aspectRatio: StudioVideoAspectRatio;
  duration: number;
  prompt: string;
};

const videoTemplateSamples: VideoTemplateSample[] = [
  {
    id: "brand-office",
    category: "Thương hiệu",
    title: "Giới thiệu đội ngũ văn phòng hiện đại",
    imageUrl: "/video-templates/brand-office.jpg",
    aspectRatio: "16:9",
    duration: 8,
    prompt: "Cảnh quay quảng bá doanh nghiệp trong văn phòng hiện đại có cửa kính lớn tràn ngập nắng sáng nhìn ra thành phố. Bốn nhân sự Việt Nam trẻ mặc trang phục công sở thanh lịch ngồi quanh bàn họp trắng cùng laptop, trao đổi và mỉm cười tự nhiên. Máy quay dolly trượt ngang mượt từ góc toàn cảnh khung cửa sổ tiến dần vào cận cảnh gương mặt tự tin của cả nhóm. Ánh sáng tự nhiên ấm áp, chiều sâu trường ảnh điện ảnh, âm thanh nền nhẹ nhàng hòa cùng tiếng trò chuyện nhỏ. Không hiển thị text trong video.",
  },
  {
    id: "explainer-presenter",
    category: "Minh họa",
    title: "Thuyết trình giải pháp & báo cáo tăng trưởng",
    imageUrl: "/video-templates/explainer-presenter.jpg",
    aspectRatio: "16:9",
    duration: 8,
    prompt: "Một nữ chuyên viên người Việt mặc áo vest xanh navy đứng thuyết trình tự tin trong phòng họp studio hiện đại, phía sau là màn hình lớn hiển thị đồ họa đường cong tăng trưởng màu xanh dương phát sáng trừu tượng. Diễn giả cử chỉ tay linh hoạt, giao tiếp ánh mắt trực diện với ống kính. Máy quay bắt đầu từ trung cảnh rồi zoom chậm ổn định vào biểu cảm chuyên nghiệp. Ánh sáng studio trong trẻo, âm thanh phòng họp êm ái. Không hiển thị text trong video.",
  },
  {
    id: "brand-identity",
    category: "Thương hiệu",
    title: "Intro nhận diện thương hiệu công nghệ",
    imageUrl: "/video-templates/brand-identity.jpg",
    aspectRatio: "16:9",
    duration: 5,
    prompt: "Đoạn intro 3D phong cách tối giản cao cấp với các dải sóng kính trong suốt và luồng ánh sáng xanh cyan uốn lượn mượt mà trên nền chuyển sắc từ xanh navy sâu sang xanh băng sáng. Các hạt bokeh ánh sáng lấp lánh trôi nhẹ theo chuyển động máy quay lia cong điện ảnh, phản chiếu ánh sáng sắc nét. Âm thanh swoosh công nghệ tinh tế kết hợp tiếng vang nhẹ hiện đại. Không hiển thị text trong video.",
  },
  {
    id: "product-fashion",
    category: "Quảng cáo",
    title: "Lookbook & bộ sưu tập thời trang",
    imageUrl: "/video-templates/product-fashion.jpg",
    aspectRatio: "9:16",
    duration: 8,
    prompt: "Video thời trang phong cách editorial quay dọc trong studio kiến trúc bê tông và kính ngập nắng chiều xiên. Người mẫu nữ Việt Nam mặc áo khoác dạ dáng dài màu be tối giản cùng áo sơ mi lụa trắng bước nhẹ và xoay người uyển chuyển làm tà áo bay mềm mại. Máy quay tracking mượt từ toàn thân đến cận cảnh chất liệu vải, màu phim 35mm sang trọng, hậu cảnh xóa phông mịn. Âm thanh nhạc nền thời trang hiện đại nhẹ nhàng. Không hiển thị text trong video.",
  },
  {
    id: "brand-teamwork",
    category: "Thương hiệu",
    title: "Không khí làm việc & sáng tạo nhóm",
    imageUrl: "/video-templates/brand-teamwork.jpg",
    aspectRatio: "16:9",
    duration: 8,
    prompt: "Cảnh quay tự nhiên đầy cảm hứng về nhóm bốn đồng nghiệp Việt Nam đang brainstorm ý tưởng quanh bàn gỗ sồi sáng có laptop, sổ tay và tách cà phê trong không gian studio nhiều cây xanh ngập ánh sáng cửa sổ. Cả nhóm cùng chỉ vào màn hình laptop, gật đầu hào hứng và mỉm cười thân thiện. Máy quay trượt chậm qua vai nhân vật rồi mở rộng góc nhìn ấm áp. Âm thanh tiếng gõ phím nhẹ, tiếng lật giấy và không khí làm việc tích cực. Không hiển thị text trong video.",
  },
  {
    id: "product-ecommerce",
    category: "Quảng cáo",
    title: "Quay cận cảnh sản phẩm công nghệ",
    imageUrl: "/video-templates/product-ecommerce.jpg",
    aspectRatio: "16:9",
    duration: 6,
    prompt: "Cảnh quay quảng cáo sản phẩm thương mại cao cấp: tai nghe chụp tai không dây màu trắng ngà nhám đặt trên bệ đá travertine điêu khắc trước phông nền xám ấm tối giản. Ánh sáng viền sắc nét làm nổi bật đường cong kim loại và đệm tai mềm mại, điểm xuyết ánh phản chiếu xanh cyan tinh tế. Máy quay xoay quỹ đạo 180 độ cực êm rồi đẩy chậm cận cảnh chi tiết bề mặt. Âm thanh điện tử tối giản sang trọng. Không hiển thị text trong video.",
  },
  {
    id: "product-skincare",
    category: "Quảng cáo",
    title: "Quảng cáo mỹ phẩm & chăm sóc da",
    imageUrl: "/video-templates/product-skincare.jpg",
    aspectRatio: "9:16",
    duration: 6,
    prompt: "Cảnh quay quảng cáo mỹ phẩm tinh khiết: chai serum thủy tinh mờ ống nhỏ giọt trắng đặt trên mặt nước nông trong suốt phủ trên nền đá travertine sáng. Một giọt nước rơi nhẹ tạo gợn sóng đồng tâm lan tỏa chậm rãi, ánh nắng sớm vàng dịu xuyên qua tán lá nhiệt đới đổ bóng mềm lên bề mặt. Máy quay đẩy chậm vào thân chai với hiệu ứng xóa phông mượt mà, âm thanh tiếng nước khẽ ngân thư giãn. Không hiển thị text trong video.",
  },
  {
    id: "holiday-vietnam",
    category: "Ngày lễ",
    title: "Lời chúc Tết & ngày lễ truyền thống",
    imageUrl: "/video-templates/holiday-vietnam.jpg",
    aspectRatio: "16:9",
    duration: 8,
    prompt: "Ba nhân sự Việt Nam trẻ mặc áo dài cách tân đỏ thẫm và vàng rực rỡ đứng cạnh nhau trong khoảng sân ngập nắng trang trí đầy hoa mai vàng nở rộ và đèn lồng lụa đỏ lung linh phía sau. Cả ba cùng chắp tay chúc mừng và mỉm cười rạng rỡ hướng về máy quay. Máy quay bắt đầu từ trung cảnh ấm áp rồi kéo lùi nhẹ khoe trọn không gian lễ hội rực rỡ. Âm thanh không khí xuân tươi vui, ấm cúng. Không hiển thị text trong video.",
  },
  {
    id: "event-stage",
    category: "Sự kiện",
    title: "Khai mạc hội nghị & ra mắt sản phẩm",
    imageUrl: "/video-templates/event-stage.jpg",
    aspectRatio: "16:9",
    duration: 10,
    prompt: "Góc quay rộng điện ảnh từ phía khán phòng hướng lên sân khấu hội nghị lớn hiện đại. Diễn giả mặc vest tối màu đứng giữa sân khấu cong nổi bật dưới luồng đèn chiếu xanh cyan và trắng quét nhẹ qua làn khói mỏng, phía sau là phông sáng trừu tượng sang trọng và khán giả ngồi kín hội trường. Máy quay tiến chậm ổn định về phía diễn giả khi diễn giả giơ tay chào khán giả. Âm thanh tiếng vỗ tay vang dội đầy hào hứng. Không hiển thị text trong video.",
  },
];

type VideoTipItem = {
  id: "mention" | "text-note" | "quality";
  text: string;
};

const videoTips: VideoTipItem[] = [
  {
    id: "mention",
    text: "Dùng @ để nhắc tên ảnh hoặc video tham chiếu ngay trong mô tả và mô tả rõ vai trò để AI tạo video chính xác hơn.",
  },
  {
    id: "text-note",
    text: "AI chưa hiển thị tốt văn bản trên video, hãy thêm ghi chú “Không hiển thị text trong video” hoặc sử dụng ảnh tham chiếu để hạn chế lỗi chính tả.",
  },
  {
    id: "quality",
    text: "Chọn 720p để tạo nhanh hoặc 1080p / 4K cho độ sắc nét cao hơn; video dài 11–15 giây hỗ trợ tối đa 1 video tham chiếu.",
  },
];

function VideoTipIcon({ kind }: { kind: VideoTipItem["id"] }) {
  if (kind === "mention") {
    return (
      <span
        aria-hidden="true"
        className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-lg bg-primary/12"
      >
        <svg viewBox="0 0 24 24" className="size-4" fill="none">
          <circle cx="12" cy="12" r="9.5" fill="var(--color-primary)" fillOpacity="0.16" />
          <circle cx="12" cy="12" r="3.4" stroke="var(--color-primary)" strokeWidth="1.9" />
          <path
            d="M15.4 12v1.2a2.2 2.2 0 0 0 4.4 0V12a7.8 7.8 0 1 0-3.1 6.24"
            stroke="var(--color-primary)"
            strokeWidth="1.9"
            strokeLinecap="round"
          />
        </svg>
      </span>
    );
  }
  if (kind === "text-note") {
    return (
      <span
        aria-hidden="true"
        className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-lg bg-amber-500/12"
      >
        <svg viewBox="0 0 24 24" className="size-4" fill="none">
          <path
            d="M12 3.2a6.2 6.2 0 0 0-3.9 11.02c.62.5 1 1.24 1.08 2.04l.06.54h5.52l.06-.54c.08-.8.46-1.54 1.08-2.04A6.2 6.2 0 0 0 12 3.2Z"
            fill="#FBBF24"
            fillOpacity="0.32"
            stroke="#D97706"
            strokeWidth="1.75"
            strokeLinejoin="round"
          />
          <path d="M9.6 19.2h4.8M10.4 21.4h3.2" stroke="#D97706" strokeWidth="1.75" strokeLinecap="round" />
          <path d="M12 6.8v2.4M10.8 8h2.4" stroke="#B45309" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      </span>
    );
  }
  return (
    <span
      aria-hidden="true"
      className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-lg bg-emerald-500/12"
    >
      <svg viewBox="0 0 24 24" className="size-4" fill="none">
        <rect
          x="3"
          y="5.5"
          width="18"
          height="13"
          rx="3"
          fill="#10B981"
          fillOpacity="0.18"
          stroke="#059669"
          strokeWidth="1.75"
        />
        <path
          d="M8.5 9.2v5.6M11.5 9.2v5.6M8.5 12h3M14.2 9.2h1.3a2.3 2.3 0 0 1 0 5.6h-1.3V9.2Z"
          stroke="#047857"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}

function AspectRatioIcon({ ratio }: { ratio: StudioVideoAspectRatio }) {
  const isWide = ratio === "16:9";
  return (
    <svg viewBox="0 0 24 24" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
      {isWide
        ? <rect x="3" y="6" width="18" height="12" rx="2" />
        : <rect x="7" y="3" width="10" height="18" rx="2" />}
    </svg>
  );
}

function ResolutionIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="M7 9h2v2M17 15h-2v-2" />
    </svg>
  );
}

const aspectRatioOptions = studioVideoAspectRatios.map((ratio) => ({
  value: ratio,
  label: ratio,
  icon: <AspectRatioIcon ratio={ratio} />,
}));

const resolutionOptions = studioVideoResolutions.map((resolution) => ({
  value: resolution,
  label: resolution,
  icon: <ResolutionIcon />,
}));

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error(`Không thể đọc tệp ${file.name}.`));
    reader.readAsDataURL(file);
  });
}

function formatDurationLabel(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return mins > 0 ? `${mins}p ${String(secs).padStart(2, "0")}s` : `${secs}s`;
}

const HERO_SLIDE_INTERVAL_MS = 3000;
const HERO_SLIDE_COUNT = 3;

function VideoWorkflowShowcase() {
  const [activeSlide, setActiveSlide] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused) return;
    if (typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }
    const timer = window.setInterval(() => {
      setActiveSlide((prev) => (prev + 1) % HERO_SLIDE_COUNT);
    }, HERO_SLIDE_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [paused]);

  return (
    <div
      className="my-5 flex w-full flex-col items-center"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={() => setPaused(false)}
    >
      <div className="relative h-60 w-full max-w-2xl sm:h-72">
        {/* Slide 1: Quy trình @Ảnh 1, @Video 1 → Mô tả video → Video kết quả */}
        <div
          aria-hidden={activeSlide !== 0}
          className={cn(
            "absolute inset-0 flex items-center justify-center transition-opacity duration-200",
            activeSlide === 0 ? "opacity-100" : "pointer-events-none opacity-0",
          )}
        >
          <img
            src="/ai-studio-video-hero.jpg"
            alt="Minh họa quy trình tạo video bằng AI từ mô tả, ảnh và video tham chiếu"
            width="1536"
            height="1024"
            className="h-full w-full rounded-xl object-contain"
          />
        </div>

        {/* Slide 2: Biến ảnh sản phẩm thành video quảng cáo chuyển động 4K */}
        <div
          aria-hidden={activeSlide !== 1}
          className={cn(
            "absolute inset-0 flex items-center justify-center transition-opacity duration-200",
            activeSlide === 1 ? "opacity-100" : "pointer-events-none opacity-0",
          )}
        >
          <div className="relative flex h-full w-full items-center justify-center overflow-hidden rounded-2xl px-4">
            <div className="pointer-events-none absolute size-56 rounded-full bg-primary/10 blur-2xl sm:size-64" />
            <div className="relative flex w-full max-w-xl items-center justify-center gap-3 sm:gap-5">
              <div className="flex w-36 shrink-0 flex-col gap-2 sm:w-44">
                <div className="overflow-hidden rounded-xl border border-outline-variant bg-surface-container-lowest p-1.5 shadow-sm">
                  <div className="relative aspect-4/3 overflow-hidden rounded-lg">
                    <img
                      src="/video-templates/product-ecommerce.jpg"
                      alt=""
                      className="size-full object-cover"
                    />
                    <span className="absolute left-1.5 top-1.5 rounded-full bg-primary px-2 py-0.5 text-[10px] font-medium text-on-primary">
                      Ảnh sản phẩm
                    </span>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <span className="rounded-full border border-primary/25 bg-surface-container-lowest px-2 py-0.5 text-[11px] font-medium text-primary shadow-xs">
                    Xoay 180°
                  </span>
                  <span className="rounded-full border border-primary/25 bg-surface-container-lowest px-2 py-0.5 text-[11px] font-medium text-primary shadow-xs">
                    Ánh sáng studio
                  </span>
                </div>
              </div>

              <svg viewBox="0 0 48 24" className="w-8 shrink-0 text-primary sm:w-10" fill="none" aria-hidden="true">
                <path d="M4 12h36" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeDasharray="3 3" />
                <path d="m34 6 6 6-6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>

              <div className="min-w-0 flex-1 overflow-hidden rounded-2xl border border-outline-variant bg-surface-container-lowest p-2 shadow-md">
                <div className="relative aspect-video overflow-hidden rounded-xl">
                  <img
                    src="/video-templates/product-skincare.jpg"
                    alt="Minh họa video quảng cáo sản phẩm sắc nét 4K"
                    className="size-full object-cover"
                  />
                  <span className="absolute right-2 top-2 rounded-md bg-primary px-2 py-0.5 text-[10px] font-semibold text-on-primary">
                    4K · 6s
                  </span>
                  <span className="absolute inset-0 flex items-center justify-center">
                    <span className="grid size-10 place-items-center rounded-full bg-surface-container-lowest/90 text-primary shadow-md">
                      <Play className="size-4 translate-x-0.5 fill-current" aria-hidden="true" />
                    </span>
                  </span>
                  <div className="absolute inset-x-2.5 bottom-2 flex items-center gap-2 rounded-full bg-black/55 px-2.5 py-1 text-[10px] font-medium text-white backdrop-blur-xs">
                    <span className="tabular-nums">0:00 / 0:06</span>
                    <span className="h-1 flex-1 overflow-hidden rounded-full bg-white/30">
                      <span className="block h-full w-2/5 rounded-full bg-primary" />
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Slide 3: Đa tỷ lệ 16:9 ngang & 9:16 dọc cho mọi kênh */}
        <div
          aria-hidden={activeSlide !== 2}
          className={cn(
            "absolute inset-0 flex items-center justify-center transition-opacity duration-200",
            activeSlide === 2 ? "opacity-100" : "pointer-events-none opacity-0",
          )}
        >
          <div className="relative flex h-full w-full items-center justify-center overflow-hidden rounded-2xl px-4">
            <div className="pointer-events-none absolute size-56 rounded-full bg-primary/10 blur-2xl sm:size-64" />
            <div className="relative flex w-full max-w-xl items-center justify-center gap-4 sm:gap-6">
              <div className="w-60 overflow-hidden rounded-2xl border border-outline-variant bg-surface-container-lowest p-2 shadow-md sm:w-72">
                <div className="mb-1.5 flex items-center justify-between px-1">
                  <span className="rounded-full bg-primary/12 px-2 py-0.5 text-[11px] font-semibold text-primary tabular-nums">
                    16:9 · 1080p
                  </span>
                  <span className="text-[11px] text-on-surface-variant">YouTube · Hội nghị</span>
                </div>
                <div className="relative aspect-video overflow-hidden rounded-xl">
                  <img
                    src="/video-templates/explainer-presenter.jpg"
                    alt="Minh họa video khung ngang 16:9"
                    className="size-full object-cover"
                  />
                  <span className="absolute inset-0 flex items-center justify-center">
                    <span className="grid size-9 place-items-center rounded-full bg-surface-container-lowest/90 text-primary shadow-sm">
                      <Play className="size-4 translate-x-0.5 fill-current" aria-hidden="true" />
                    </span>
                  </span>
                </div>
              </div>

              <div className="w-32 shrink-0 overflow-hidden rounded-2xl border border-outline-variant bg-surface-container-lowest p-1.5 shadow-md sm:w-36">
                <div className="mb-1 flex items-center justify-between px-1">
                  <span className="rounded-full bg-primary px-2 py-0.5 text-[10px] font-semibold text-on-primary tabular-nums">
                    9:16 · 4K
                  </span>
                  <span className="text-[10px] text-on-surface-variant">Reels</span>
                </div>
                <div className="relative aspect-9/14 overflow-hidden rounded-xl">
                  <img
                    src="/video-templates/product-fashion.jpg"
                    alt="Minh họa video khung dọc 9:16"
                    className="size-full object-cover"
                  />
                  <span className="absolute inset-0 flex items-center justify-center">
                    <span className="grid size-8 place-items-center rounded-full bg-surface-container-lowest/90 text-primary shadow-sm">
                      <Play className="size-3.5 translate-x-0.5 fill-current" aria-hidden="true" />
                    </span>
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function AssistantStudioVideo({
  onBack,
  historyItem,
}: {
  onBack: () => void;
  historyItem?: AssistantStudioCreationRecord | null;
}) {
  const promptInputId = useId();
  const durationInputId = useId();
  const initialHistoryPayload = historyItem?.kind === "create-video"
    ? (historyItem.payload as StudioVideoHistoryPayload)
    : null;

  const campaignPost = useContext(StudioPostContext);
  const batch = useStudioBatch();
  const configured = campaignPost?.plan?.tool === "video" ? campaignPost.plan : undefined;
  const saved = batch?.current?.tool === "video" ? batch.current : undefined;
  const [prompt, setPrompt] = useState(() => saved?.prompt ?? historyItem?.prompt ?? initialHistoryPayload?.prompt ?? (campaignPost?.videoPrompt ?? campaignPost?.prompt)?.slice(0, studioVideoMaxPromptLength) ?? "");
  const [undoStack, setUndoStack] = useState<string[]>([]);
  const [redoStack, setRedoStack] = useState<string[]>([]);
  const [aspectRatio, setAspectRatio] = useState<StudioVideoAspectRatio>(saved?.ratio ?? configured?.ratio ?? initialHistoryPayload?.aspectRatio ?? (campaignPost?.vertical ? "9:16" : "16:9"));
  const [resolution, setResolution] = useState<StudioVideoResolution>(saved?.resolution ?? configured?.resolution ?? initialHistoryPayload?.resolution ?? "720p");
  const [duration, setDuration] = useState<number>(saved?.duration ?? configured?.duration ?? initialHistoryPayload?.duration ?? 8);
  const [model, setModel] = useState(saved?.model ?? configured?.model ?? campaignVideoModels[0]);
  const initialRefs = saved ? saved.refs : batch?.source ? [batch.source] : [];
  const restore = (kind: string) => initialRefs?.filter(ref => ref.kind === kind).map((ref,i) => ({ id: kind+i, name: ref.name, dataUrl: ref.dataUrl! })) ?? [];
  const [referenceImages, setReferenceImages] = useState<UploadedReference[]>(() => restore("image"));
  const [referenceVideos, setReferenceVideos] = useState<UploadedReference[]>(() => restore("video"));
  useCampaignToolDraft(batch ? { post: batch.post, prompt, tool: "video", ratio: aspectRatio, model, resolution, refs: [...referenceImages.map(ref => ({ kind: "image" as const, name: ref.name, mime: "image/*" })), ...referenceVideos.map(ref => ({ kind: "video" as const, name: ref.name, mime: "video/*" }))] } : undefined);

  const [optimizing, setOptimizing] = useState(false);
  const [listening, setListening] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingPhase, setLoadingPhase] = useState("");
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [error, setError] = useState("");
  const [result, setResult] = useState<{
    jobId: string;
    videoUrl: string;
    model: string;
    modelId: string;
    aspectRatio: StudioVideoAspectRatio;
    resolution: StudioVideoResolution;
    duration: number;
    prompt: string;
    sourceJobId?: string;
    sourceJobIds?: string[];
    totalDuration?: number;
  } | null>(null);
  const [extensionOpen, setExtensionOpen] = useState(false);
  const [extensionPrompt, setExtensionPrompt] = useState("");
  const [extensionResolution, setExtensionResolution] = useState<StudioVideoResolution>("720p");
  const [extensionDuration, setExtensionDuration] = useState(8);
  const [extensionPreparing, setExtensionPreparing] = useState(false);
  const [extensionError, setExtensionError] = useState("");
  const [copyStatus, setCopyStatus] = useState("");
  const [historyVideoLoading, setHistoryVideoLoading] = useState(false);

  const [showHistory, setShowHistory] = useState(false);
  const [history, setHistory] = useState<AssistantStudioCreationRecord[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const blobUrlRef = useRef<string | null>(null);
  const speechRecognitionRef = useRef<{ stop: () => void } | null>(null);

  const replaceBlobUrl = useCallback((nextUrl: string | null) => {
    if (blobUrlRef.current && blobUrlRef.current.startsWith("blob:")) {
      URL.revokeObjectURL(blobUrlRef.current);
    }
    blobUrlRef.current = nextUrl;
  }, []);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      speechRecognitionRef.current?.stop();
      replaceBlobUrl(null);
    };
  }, [replaceBlobUrl]);

  useEffect(() => {
    if (!loading) {
      setElapsedSeconds(0);
      return;
    }
    const timer = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [loading]);

  const loadVideoForHistoryPayload = useCallback(async (payload: StudioVideoHistoryPayload, recordId?: string) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setError("");
    setLoadingPhase("Đang kiểm tra trạng thái video...");
    setHistoryVideoLoading(true);
    try {
      let completedPayload = payload;
      if (payload.status !== "completed") {
        await waitForStudioVideoCompletion(payload.jobId, controller.signal);
        completedPayload = { ...payload, status: "completed", error: undefined };
        if (recordId) {
          try {
            await updateAssistantStudioCreationHistory(recordId, {
              payload: completedPayload,
              summary: studioVideoHistorySummary(completedPayload, "completed"),
            });
          } catch { /* Keep downloading if local history storage is unavailable. */ }
        }
        setLoadingPhase("Đang tải video kết quả...");
      }
      const lineage = studioVideoLineage(completedPayload);
      const videoUrl = lineage.length > 1
        ? await fetchMergedStudioVideoBlobUrl(lineage, completedPayload.resolution, completedPayload.aspectRatio, controller.signal)
        : await fetchStudioVideoWithRetry(payload.jobId, controller.signal);
      if (controller.signal.aborted) {
        URL.revokeObjectURL(videoUrl);
        return;
      }
      replaceBlobUrl(videoUrl);
      setCopyStatus("");
      setResult({
        jobId: payload.jobId,
        videoUrl,
        model: payload.model || studioVideoModelLabel,
        modelId: payload.modelId,
        aspectRatio: payload.aspectRatio,
        resolution: payload.resolution,
        duration: payload.duration,
        prompt: payload.prompt,
        sourceJobId: payload.sourceJobId,
        sourceJobIds: payload.sourceJobIds,
        totalDuration: payload.totalDuration,
      });
    } catch (loadError) {
      if ((loadError as Error)?.name === "AbortError") return;
      const jobError = loadError instanceof StudioVideoJobError ? loadError : null;
      if (jobError?.jobStatus && recordId) {
        const failedPayload = { ...payload, status: jobError.jobStatus, error: jobError.message };
        try {
          await updateAssistantStudioCreationHistory(recordId, {
            payload: failedPayload,
            summary: studioVideoHistorySummary(failedPayload, jobError.jobStatus),
          });
        } catch { /* Keep the failure visible when history storage is unavailable. */ }
      }
      setError(jobError?.jobStatus
        ? jobError.message
        : `${videoErrorMessage(loadError)} Hãy mở lại lịch sử để tiếp tục kiểm tra.`);
    } finally {
      if (!controller.signal.aborted) {
        setHistoryVideoLoading(false);
        setLoadingPhase("");
      }
    }
  }, [replaceBlobUrl]);

  useEffect(() => {
    if (!initialHistoryPayload?.jobId) return;
    void loadVideoForHistoryPayload(initialHistoryPayload, historyItem?.id);
  }, [historyItem?.id, initialHistoryPayload?.jobId, loadVideoForHistoryPayload]);

  function commitPromptChange(nextValue: string) {
    if (nextValue === prompt) return;
    setUndoStack((prev) => [...prev.slice(-24), prompt]);
    setRedoStack([]);
    setPrompt(nextValue);
  }

  function handleUndo() {
    if (undoStack.length === 0 || loading) return;
    const previous = undoStack[undoStack.length - 1];
    setUndoStack((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [...prev.slice(-24), prompt]);
    setPrompt(previous);
  }

  function handleRedo() {
    if (redoStack.length === 0 || loading) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((prev) => prev.slice(0, -1));
    setUndoStack((prev) => [...prev.slice(-24), prompt]);
    setPrompt(next);
  }

  function insertTagAtCursor(tag: string) {
    const textarea = textareaRef.current;
    if (!textarea) {
      commitPromptChange(`${prompt}${prompt.endsWith(" ") || !prompt ? "" : " "}${tag} `.slice(0, studioVideoMaxPromptLength));
      return;
    }
    const start = textarea.selectionStart ?? prompt.length;
    const end = textarea.selectionEnd ?? prompt.length;
    const before = prompt.slice(0, start);
    const after = prompt.slice(end);
    const prefix = before && !before.endsWith(" ") && !before.endsWith("(") ? " " : "";
    const suffix = after && !after.startsWith(" ") && !after.startsWith(")") ? " " : "";
    const next = `${before}${prefix}${tag}${suffix}${after}`.slice(0, studioVideoMaxPromptLength);
    commitPromptChange(next);
    window.requestAnimationFrame(() => {
      textarea.focus();
      const cursor = Math.min(next.length, start + prefix.length + tag.length + suffix.length);
      textarea.setSelectionRange(cursor, cursor);
    });
  }

  async function handleOptimizePrompt() {
    if (loading || optimizing) return;
    if (prompt.trim().length < 3) {
      setError("Vui lòng nhập mô tả video trước khi dùng tính năng tối ưu prompt.");
      textareaRef.current?.focus();
      return;
    }
    setError("");
    setOptimizing(true);
    try {
      const optimized = await optimizeStudioVideoPrompt(prompt.trim());
      commitPromptChange(optimized.slice(0, studioVideoMaxPromptLength));
    } catch (optimizeError) {
      setError(videoErrorMessage(optimizeError));
    } finally {
      setOptimizing(false);
    }
  }

  function handleToggleDictation() {
    if (loading) return;
    if (listening) {
      speechRecognitionRef.current?.stop();
      setListening(false);
      return;
    }
    const SpeechRecognitionCtor = (window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        continuous: boolean;
        onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        continuous: boolean;
        onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
    }).SpeechRecognition || (window as unknown as { webkitSpeechRecognition?: never }).webkitSpeechRecognition;

    if (!SpeechRecognitionCtor) {
      setError("Trình duyệt hiện tại chưa hỗ trợ nhập liệu bằng giọng nói.");
      return;
    }

    try {
      const recognition = new SpeechRecognitionCtor();
      recognition.lang = "vi-VN";
      recognition.interimResults = false;
      recognition.continuous = false;
      recognition.onresult = (event) => {
        const transcript = Array.from({ length: event.results.length }, (_, idx) => event.results[idx]?.[0]?.transcript || "")
          .join(" ")
          .trim();
        if (transcript) {
          commitPromptChange(`${prompt}${prompt.trim() ? " " : ""}${transcript}`.slice(0, studioVideoMaxPromptLength));
        }
      };
      recognition.onerror = () => setListening(false);
      recognition.onend = () => setListening(false);
      speechRecognitionRef.current = recognition;
      setError("");
      setListening(true);
      recognition.start();
    } catch {
      setListening(false);
      setError("Không thể bật micro. Vui lòng kiểm tra quyền truy cập micro.");
    }
  }

  async function handleChooseReferenceImages(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = "";
    if (!files.length) return;
    const remaining = studioVideoMaxReferenceImages - referenceImages.length;
    if (remaining <= 0) {
      setError(`Chỉ hỗ trợ tối đa ${studioVideoMaxReferenceImages} hình ảnh tham chiếu.`);
      return;
    }
    const nextItems: UploadedReference[] = [];
    for (const file of files.slice(0, remaining)) {
      if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > maxImageBytes) {
        setError("Hình ảnh tham chiếu phải là PNG, JPG hoặc WebP và không quá 4 MB.");
        continue;
      }
      try {
        const dataUrl = await readFileAsDataUrl(file);
        nextItems.push({ id: `${Date.now()}-${Math.random().toString(36).slice(2)}`, name: file.name, dataUrl });
      } catch (readError) {
        setError((readError as Error).message);
      }
    }
    if (nextItems.length) {
      setReferenceImages((prev) => [...prev, ...nextItems].slice(0, studioVideoMaxReferenceImages));
      setError("");
    }
  }

  async function handleChooseReferenceVideos(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = "";
    if (!files.length) return;
    const maxAllowed = !batch && duration > 10 ? 1 : studioVideoMaxReferenceVideos;
    const remaining = maxAllowed - referenceVideos.length;
    if (remaining <= 0) {
      setError(
        duration > 10
          ? "Video dài 11–15 giây chỉ hỗ trợ tối đa 1 video tham chiếu."
          : `Chỉ hỗ trợ tối đa ${studioVideoMaxReferenceVideos} video tham chiếu.`,
      );
      return;
    }
    const nextItems: UploadedReference[] = [];
    for (const file of files.slice(0, remaining)) {
      if (!["video/mp4", "video/webm", "video/quicktime"].includes(file.type) || file.size > maxVideoBytes) {
        setError("Video tham chiếu phải là MP4, WebM hoặc MOV và không quá 15 MB.");
        continue;
      }
      try {
        const dataUrl = await readFileAsDataUrl(file);
        nextItems.push({ id: `${Date.now()}-${Math.random().toString(36).slice(2)}`, name: file.name, dataUrl });
      } catch (readError) {
        setError((readError as Error).message);
      }
    }
    if (nextItems.length) {
      setReferenceVideos((prev) => [...prev, ...nextItems].slice(0, maxAllowed));
      setError("");
    }
  }

  async function openHistory() {
    if (showHistory) {
      setShowHistory(false);
      return;
    }
    setShowHistory(true);
    setHistoryLoading(true);
    setHistoryError("");
    try {
      const records = await listAssistantStudioCreationHistory(getAssistantSpeechHistoryUserId());
      setHistory(records.filter((record) => record.kind === "create-video"));
    } catch (historyLoadError) {
      setHistoryError((historyLoadError as Error).message || "Không tải được lịch sử tạo video.");
    } finally {
      setHistoryLoading(false);
    }
  }

  function openHistoryVideo(item: AssistantStudioCreationRecord) {
    const payload = item.payload as StudioVideoHistoryPayload;
    if (!campaignPost || batch) setPrompt(item.prompt || payload.prompt || "");
    setAspectRatio(payload.aspectRatio || "16:9");
    setResolution(payload.resolution || "720p");
    setDuration(payload.duration || 8);
    setShowHistory(false);
    if (payload?.jobId) {
      void loadVideoForHistoryPayload(payload, item.id);
    }
  }

  function handleSelectTemplate(template: VideoTemplateSample) {
    if (loading) return;
    commitPromptChange(template.prompt);
    setAspectRatio(template.aspectRatio);
    setDuration(template.duration);
    setError("");
    textareaRef.current?.focus();
  }

  function handleCancelGeneration() {
    abortRef.current?.abort();
    setLoading(false);
    setLoadingPhase("");
  }

  async function generateVideo(extension?: {
    prompt: string;
    firstFrameImage: string;
    sourceJobId: string;
    sourceJobIds: string[];
    totalDuration: number;
    modelId: string;
    aspectRatio: StudioVideoAspectRatio;
    resolution: StudioVideoResolution;
    duration: number;
  }) {
    let acceptedVideoPayload: StudioVideoHistoryPayload | null = null;
    let acceptedVideoHistoryId: string | null = null;
    let generationVideoCompleted = false;
    const trimmedPrompt = (extension?.prompt ?? prompt).trim();
    const requestAspectRatio = extension?.aspectRatio ?? aspectRatio;
    const requestResolution = extension?.resolution ?? resolution;
    const requestDuration = extension?.duration ?? duration;
    if (loading || ((!batch || trimmedPrompt) && trimmedPrompt.length < 3)) return;
    if (!batch && !extension && requestDuration > 10 && referenceVideos.length > 1) {
      setError("Video dài 11–15 giây chỉ hỗ trợ tối đa 1 video tham chiếu. Hãy giảm thời lượng hoặc bớt video tham chiếu.");
      return;
    }

    if (batch) return batch.save({ post: batch.post, tool: "video", prompt: prompt.trim() || undefined, ratio: campaignPost?.vertical ? "9:16" : aspectRatio, model, resolution,
      refs: [...referenceImages.map(ref => studioReference("image",ref.name,ref.dataUrl)), ...referenceVideos.map(ref => studioReference("video",ref.name,ref.dataUrl))] });
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setError("");
    setLoading(true);
    setLoadingPhase("Đang gửi yêu cầu tạo video đến iGenAI…");

    let submittedJobId: string | null = null;
    let firstJobId: string | null = null;
    const historyMetadata = {
      userId: getAssistantSpeechHistoryUserId(),
      kind: "create-video" as const,
      title: trimmedPrompt.slice(0, 100) || "Video",
      prompt: trimmedPrompt,
    };
    try {
      const videoRequest = {
        prompt: trimmedPrompt,
        aspectRatio: requestAspectRatio,
        resolution: requestResolution,
        duration: requestDuration,
        ...(extension ? { firstFrameImage: extension.firstFrameImage } : {}),
        ...(!extension && referenceImages.length ? { referenceImages: referenceImages.map((item) => item.dataUrl) } : {}),
        ...(!extension && referenceVideos.length ? { referenceVideos: referenceVideos.map((item) => item.dataUrl) } : {}),
      };
      let completedPayload: StudioVideoHistoryPayload | null = null;
      const modelIds = extension?.modelId === studioVideoBackupModelId
        ? [studioVideoBackupModelId]
        : [undefined, studioVideoBackupModelId];
      for (const [modelIndex, modelId] of modelIds.entries()) {
        if (controller.signal.aborted) return;
        if (modelIndex > 0) setLoadingPhase("Model chính gặp lỗi. Đang thử model dự phòng…");
        const submitted = await submitStudioVideo({ ...videoRequest, ...(modelId ? { modelId } : {}) });
        submittedJobId = submitted.jobId;
        if (!firstJobId) firstJobId = submitted.jobId;
        const historyPayload: StudioVideoHistoryPayload = {
          jobId: submitted.jobId,
          model: modelId ? "iGenAI" : submitted.model,
          modelId: submitted.modelId,
          status: submitted.status,
          aspectRatio: submitted.aspectRatio,
          resolution: submitted.resolution,
          duration: submitted.duration,
          prompt: trimmedPrompt,
          ...(extension ? { sourceJobId: extension.sourceJobId, sourceJobIds: extension.sourceJobIds, totalDuration: extension.totalDuration } : {}),
          ...(modelIndex > 0 ? { fallbackOfJobId: firstJobId ?? undefined } : {}),
        };
        acceptedVideoPayload = historyPayload;
        acceptedVideoHistoryId = null;
        try {
          const savedRecord = await saveAssistantStudioCreationHistory({
            ...historyMetadata,
            summary: studioVideoHistorySummary(historyPayload, historyPayload.status ?? "pending"),
            payload: historyPayload,
          });
          acceptedVideoHistoryId = savedRecord.id;
        } catch { /* Keep the provider job running if browser storage is unavailable. */ }

        if (controller.signal.aborted) return;
        setLoadingPhase("AI đang dựng video (thường mất 1–3 phút)…");

        let completed = false;
        let tryBackup = false;
        let fallbackErrorMessage = studioVideoBusyMessage;
        try {
          await waitForStudioVideoCompletion(submitted.jobId, controller.signal);
          completed = true;
        } catch (pollError) {
          if ((pollError as Error)?.name === "AbortError") throw pollError;
          if (!modelId && pollError instanceof StudioVideoJobError && pollError.jobStatus === "failed") {
            tryBackup = true;
            fallbackErrorMessage = videoErrorMessage(pollError);
          } else {
            throw pollError;
          }
        }

        if (tryBackup) {
          const failedPayload: StudioVideoHistoryPayload = {
            ...historyPayload,
            status: "failed",
            error: fallbackErrorMessage,
          };
          acceptedVideoPayload = failedPayload;
          if (acceptedVideoHistoryId) {
            try {
              await updateAssistantStudioCreationHistory(acceptedVideoHistoryId, {
                payload: failedPayload,
                summary: studioVideoHistorySummary(failedPayload, "failed"),
              });
            } catch { /* Keep trying the backup model if history storage is unavailable. */ }
          }
          continue;
        }
        if (!completed) {
          throw new Error("Quá trình tạo video mất quá nhiều thời gian. Vui lòng thử lại sau.");

        }
        generationVideoCompleted = true;
        completedPayload = { ...historyPayload, status: "completed", error: undefined };
        acceptedVideoPayload = completedPayload;
        if (acceptedVideoHistoryId) {
          try {
            await updateAssistantStudioCreationHistory(acceptedVideoHistoryId, {
              payload: completedPayload,
              summary: studioVideoHistorySummary(completedPayload, "completed"),
            });
          } catch { /* Keep the accepted job ID in history if the update fails. */ }
        }
        break;
      }

      if (!completedPayload || !submittedJobId) throw new Error(studioVideoBusyMessage);

      setLoadingPhase(extension ? "Đang ghép video…" : "Đang tải video kết quả…");
      const videoUrl = extension && completedPayload.sourceJobIds?.length
        ? await fetchMergedStudioVideoBlobUrl(studioVideoLineage(completedPayload), completedPayload.resolution, completedPayload.aspectRatio, controller.signal)
        : await fetchStudioVideoWithRetry(submittedJobId, controller.signal);

      if (controller.signal.aborted) {
        URL.revokeObjectURL(videoUrl);
        return;
      }

      replaceBlobUrl(videoUrl);
      setCopyStatus("");
      setResult({
        ...completedPayload,
        videoUrl,
      });
      if (!acceptedVideoHistoryId) {
        try {
          await saveAssistantStudioCreationHistory({
            ...historyMetadata,
            summary: studioVideoHistorySummary(completedPayload, "completed"),
            payload: completedPayload,
          });
        } catch { /* Keep the generated video playable if browser history storage is full. */ }
      }
    } catch (requestError) {
      if ((requestError as Error)?.name === "AbortError") return;
      const message = videoErrorMessage(requestError);
      if (acceptedVideoPayload) {
        const jobError = requestError instanceof StudioVideoJobError ? requestError : null;
        const status = jobError?.jobStatus ?? (generationVideoCompleted ? "completed" : acceptedVideoPayload.status ?? "pending");
        const updatedPayload: StudioVideoHistoryPayload = {
          ...acceptedVideoPayload,
          status,
          error: jobError?.jobStatus ? jobError.message : acceptedVideoPayload.error,
        };
        if (acceptedVideoHistoryId) {
          try {
            await updateAssistantStudioCreationHistory(acceptedVideoHistoryId, {
              payload: updatedPayload,
              summary: studioVideoHistorySummary(updatedPayload, status),
            });
          } catch { /* Keep the accepted job available in the current view if history storage fails. */ }
        } else {
          try {
            await saveAssistantStudioCreationHistory({
              ...historyMetadata,
              summary: studioVideoHistorySummary(updatedPayload, status),
              payload: updatedPayload,
            });
          } catch { /* Keep the accepted job visible even when history storage is full. */ }
        }
        const statusNotice = jobError?.jobStatus
          ? `Tác vụ đã được lưu trong Lịch sử tạo video với trạng thái ${jobError.jobStatus === "failed" ? "thất bại" : jobError.jobStatus === "cancelled" ? "đã hủy" : "hết hạn"}. Hãy kiểm tra lịch sử trước khi gửi yêu cầu mới vì OpenRouter có thể đã ghi nhận phí cho tác vụ.`
          : generationVideoCompleted
            ? "OpenRouter đã hoàn tất tác vụ nhưng ứng dụng chưa tải được video. Tác vụ vẫn có trong Lịch sử tạo video để thử tải lại."
            : acceptedVideoPayload.status === "failed"
              ? "Tác vụ OpenRouter đã thất bại và đã được lưu trong Lịch sử tạo video. Hãy kiểm tra lịch sử trước khi thử lại vì nhà cung cấp có thể đã ghi nhận phí."
              : "OpenRouter đã nhận yêu cầu tạo video. Hãy mở lại lịch sử để tiếp tục kiểm tra trạng thái và tránh gửi yêu cầu trùng.";
        setError(`${message} ${statusNotice}`);
      } else {
        setError(message);
      }

    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
        setLoadingPhase("");
      }
    }
  }

  async function handleExtendVideo(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!result || extensionPreparing || extensionPrompt.trim().length < 3) return;
    setExtensionError("");
    const sourceJobIds = [...(result.sourceJobIds ?? (result.sourceJobId ? [result.sourceJobId] : [])), result.jobId];
    if (sourceJobIds.length >= 8) {
      setExtensionError("Chỉ hỗ trợ ghép tối đa 8 đoạn video.");
      return;
    }
    setExtensionPreparing(true);
    try {
      const firstFrameImage = await captureStudioVideoLastFrame(result.videoUrl);
      const source = result;
      const nextPrompt = extensionPrompt.trim();
      setExtensionOpen(false);
      setExtensionPrompt("");
      await generateVideo({
        prompt: nextPrompt,
        firstFrameImage,
        sourceJobId: source.jobId,
        sourceJobIds,
        totalDuration: (source.totalDuration ?? source.duration) + extensionDuration,
        modelId: source.modelId,
        aspectRatio: source.aspectRatio,
        resolution: extensionResolution,
        duration: extensionDuration,
      });
    } catch (captureError) {
      setExtensionError(captureError instanceof Error ? captureError.message : "Không đọc được khung hình cuối của video.");
    } finally {
      setExtensionPreparing(false);
    }
  }

  async function handleCopyResultPrompt() {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.prompt);
      setCopyStatus("Đã sao chép");
    } catch {
      setCopyStatus("Không thể sao chép. Vui lòng thử lại.");
    }
  }

  const sliderPercent = ((duration - studioVideoMinDuration) / (studioVideoMaxDuration - studioVideoMinDuration)) * 100;
  const maxReferenceVideosForCurrentDuration = !batch && duration > 10 ? 1 : studioVideoMaxReferenceVideos;

  return (
    <div className="relative grid h-full min-h-0 min-w-0 overflow-hidden lg:h-[calc(100dvh-4rem)] lg:max-h-[calc(100dvh-4rem)] lg:grid-cols-[20rem_minmax(0,1fr)] xl:grid-cols-[24rem_minmax(0,1fr)]">
      <div className="absolute right-4 top-3 z-10 sm:right-5 lg:right-6">
        <AssistantStudioHistoryAction open={showHistory} onClick={() => void openHistory()} />
      </div>

      <form
        onSubmit={(event) => { event.preventDefault(); void generateVideo(); }}
        className="flex h-full min-h-0 min-w-0 shrink-0 flex-col border-b border-outline-variant bg-surface-container-lowest lg:border-b-0 lg:border-r"
        aria-label="Thiết lập tạo video"
      >
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4 sm:p-5">
          <div className="mb-0.5">
            <AssistantStudioBreadcrumb title="Tạo video" onBack={onBack} />
          </div>

          <div>
            <span className="mb-1.5 block text-sm font-medium text-on-surface">Mô hình</span>
            {batch ? <StyledSelect ariaLabel="Mô hình video" value={model} options={campaignVideoModels.map(value => ({ value, label: value.split("/")[1] }))} onChange={value => setModel(value as typeof model)} /> : <div
              className="flex h-10 items-center gap-1.5 rounded-lg border border-outline-variant bg-surface-container-lowest px-2.5 text-sm text-on-surface"
              aria-label="Mô hình iGenAI"
            >
              <img src="/igenai.png" alt="" aria-hidden="true" className="size-7 shrink-0 object-contain" />
              <span>{studioVideoModelLabel}</span>
            </div>}
          </div>

          {(!campaignPost || batch) && <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <label htmlFor={promptInputId} className="text-sm font-medium text-on-surface">
                Mô tả video {!batch && <span className="text-error" aria-hidden="true">*</span>}
              </label>
              <span id="studio-video-prompt-count" className="text-xs tabular-nums text-on-surface-variant">
                {prompt.length.toLocaleString("vi-VN")} / {studioVideoMaxPromptLength.toLocaleString("vi-VN")}
              </span>
            </div>
            <div className="rounded-md border border-outline-variant bg-surface-container-lowest transition-colors focus-within:border-primary">
              <textarea
                ref={textareaRef}
                id={promptInputId}
                required={!batch}
                minLength={3}
                maxLength={studioVideoMaxPromptLength}
                rows={7}
                value={prompt}
                onChange={(event) => commitPromptChange(event.target.value)}
                disabled={loading}
                aria-invalid={Boolean(error)}
                aria-describedby={error ? "studio-video-prompt-count studio-video-error" : "studio-video-prompt-count"}
                placeholder={batch ? "Để trống để AI viết mô tả video theo nội dung từng bài khi bạn xác nhận tạo. Bạn cũng có thể nhập mô tả riêng." : "Mô tả chi tiết video muốn tạo, nên dùng tag (@) để gắn ảnh hoặc video tham chiếu, giúp AI hiểu chính xác yêu cầu hơn. Ví dụ: Một nhân viên (@Ảnh 1) phát biểu tại phòng họp (@Video 1). Máy quay cận cảnh nhân viên, sau đó chuyển sang góc quay toàn cảnh nhóm đang thảo luận. Nhân viên mỉm cười, âm thanh là tiếng nói chuyện nhỏ và tiếng lật trang giấy."}
                className="min-h-40 w-full resize-none bg-transparent px-3 pt-2.5 pb-1 text-sm text-on-surface placeholder:text-slate-400 dark:placeholder:text-on-surface-variant/55 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
              />
              <div className="flex items-center justify-between gap-2 px-2 pb-2 pt-1">
                <div className="flex min-w-0 flex-wrap items-center gap-1">
                  {referenceImages.map((_, index) => (
                    <button
                      key={`img-tag-${index + 1}`}
                      type="button"
                      disabled={loading}
                      onClick={() => insertTagAtCursor(`@Ảnh ${index + 1}`)}
                      className={cn(
                        "rounded bg-primary/10 px-1.5 py-0.5 text-[11px] font-medium text-primary hover:bg-primary/20 disabled:opacity-50",
                        focusClass,
                      )}
                      title={`Chèn @Ảnh ${index + 1} vào mô tả`}
                    >
                      @Ảnh {index + 1}
                    </button>
                  ))}
                  {referenceVideos.map((_, index) => (
                    <button
                      key={`vid-tag-${index + 1}`}
                      type="button"
                      disabled={loading}
                      onClick={() => insertTagAtCursor(`@Video ${index + 1}`)}
                      className={cn(
                        "rounded bg-primary/10 px-1.5 py-0.5 text-[11px] font-medium text-primary hover:bg-primary/20 disabled:opacity-50",
                        focusClass,
                      )}
                      title={`Chèn @Video ${index + 1} vào mô tả`}
                    >
                      @Video {index + 1}
                    </button>
                  ))}
                </div>
                <div className="flex shrink-0 items-center gap-0.5">
                  <button
                    type="button"
                    onClick={handleUndo}
                    disabled={loading || undoStack.length === 0}
                    aria-label="Hoàn tác mô tả"
                    title="Hoàn tác"
                    className={cn("grid size-8 place-items-center rounded-md text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface disabled:opacity-35", focusClass)}
                  >
                    <Undo2 className="size-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={handleRedo}
                    disabled={loading || redoStack.length === 0}
                    aria-label="Làm lại mô tả"
                    title="Làm lại"
                    className={cn("grid size-8 place-items-center rounded-md text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface disabled:opacity-35", focusClass)}
                  >
                    <Redo2 className="size-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleOptimizePrompt()}
                    disabled={!!batch || loading || optimizing}
                    aria-label="Tối ưu mô tả bằng AI"
                    title={prompt.trim().length < 3 ? "Vui lòng nhập prompt. iGen AI sẽ giúp bạn tối ưu nó." : "Tối ưu mô tả bằng iGen AI"}
                    className={cn("grid size-8 place-items-center rounded-md text-primary hover:bg-primary/10 disabled:opacity-45", focusClass)}
                  >
                    {optimizing
                      ? <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                      : <WandSparkles className="size-4" aria-hidden="true" />}
                  </button>
                  <button
                    type="button"
                    onClick={handleToggleDictation}
                    disabled={loading}
                    aria-label={listening ? "Dừng ghi âm giọng nói" : "Nhập mô tả bằng giọng nói"}
                    aria-pressed={listening}
                    title={listening ? "Đang nghe… nhấn để dừng" : "Nhập mô tả bằng giọng nói"}
                    className={cn(
                      "grid size-8 place-items-center rounded-md hover:bg-surface-container-low disabled:opacity-45",
                      listening ? "bg-primary/10 text-primary" : "text-on-surface-variant hover:text-on-surface",
                      focusClass,
                    )}
                  >
                    {listening ? <MicOff className="size-4" aria-hidden="true" /> : <Mic className="size-4" aria-hidden="true" />}
                  </button>
                </div>
              </div>
            </div>
          </div>}

          <div>
            <div className="mb-1.5 flex items-center gap-1.5">
              <span className="text-sm font-medium text-on-surface">Hình ảnh tham chiếu</span>
              <span
                title={`Tải lên tối đa ${studioVideoMaxReferenceImages} ảnh (PNG, JPG, WebP ≤ 4 MB) và gắn @Ảnh 1, @Ảnh 2… trong mô tả.`}
                className="inline-flex text-on-surface-variant"
              >
                <Info className="size-3.5" aria-hidden="true" />
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {referenceImages.map((item, index) => (
                <div key={item.id} className="group relative size-16 overflow-hidden rounded-lg border border-outline-variant bg-surface-container-low">
                  <img src={item.dataUrl} alt={`Ảnh tham chiếu ${index + 1}`} className="size-full object-cover" />
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => insertTagAtCursor(`@Ảnh ${index + 1}`)}
                    className="absolute inset-x-0 bottom-0 bg-black/65 py-0.5 text-center text-[10px] font-medium text-white hover:bg-primary"
                    title={`Chèn @Ảnh ${index + 1}`}
                  >
                    @Ảnh {index + 1}
                  </button>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => setReferenceImages((prev) => prev.filter((img) => img.id !== item.id))}
                    aria-label={`Xóa ảnh tham chiếu ${index + 1}`}
                    className={cn("absolute right-0.5 top-0.5 grid size-5 place-items-center rounded-full bg-black/65 text-white hover:bg-error", focusClass)}
                  >
                    <X className="size-3" aria-hidden="true" />
                  </button>
                </div>
              ))}
              {referenceImages.length < studioVideoMaxReferenceImages && (
                <label className="inline-flex size-18 shrink-0 cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-outline-variant bg-surface-container-low/70 text-on-surface-variant transition-colors hover:border-primary hover:text-primary focus-within:border-primary">
                  <ImagePlus className="size-5" aria-hidden="true" />
                  <input
                    type="file"
                    multiple
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(event) => void handleChooseReferenceImages(event)}
                    disabled={loading}
                    className="sr-only"
                    aria-label="Thêm hình ảnh tham chiếu"
                  />
                </label>
              )}
            </div>
          </div>

          <div>
            <div className="mb-1.5 flex items-center gap-1.5">
              <span className="text-sm font-medium text-on-surface">Video tham chiếu</span>
              <span
                title={`Tải lên tối đa ${maxReferenceVideosForCurrentDuration} video ngắn (MP4, WebM, MOV ≤ 15 MB) và gắn @Video 1 trong mô tả.`}
                className="inline-flex text-on-surface-variant"
              >
                <Info className="size-3.5" aria-hidden="true" />
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {referenceVideos.map((item, index) => (
                <div key={item.id} className="relative flex h-16 w-28 flex-col justify-between overflow-hidden rounded-lg border border-outline-variant bg-surface-container-low p-1.5">
                  <div className="flex items-start justify-between gap-1">
                    <Video className="size-4 shrink-0 text-primary" aria-hidden="true" />
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => setReferenceVideos((prev) => prev.filter((vid) => vid.id !== item.id))}
                      aria-label={`Xóa video tham chiếu ${index + 1}`}
                      className={cn("grid size-5 place-items-center rounded-full bg-surface-container-lowest text-on-surface-variant hover:bg-error hover:text-white", focusClass)}
                    >
                      <X className="size-3" aria-hidden="true" />
                    </button>
                  </div>
                  <div className="flex items-center justify-between gap-1">
                    <span className="truncate text-[10px] text-on-surface-variant" title={item.name}>{item.name}</span>
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => insertTagAtCursor(`@Video ${index + 1}`)}
                      className="shrink-0 rounded bg-primary/10 px-1 py-0.5 text-[10px] font-medium text-primary hover:bg-primary/20"
                    >
                      @Video {index + 1}
                    </button>
                  </div>
                </div>
              ))}
              {referenceVideos.length < maxReferenceVideosForCurrentDuration && (
                <label className="inline-flex size-18 shrink-0 cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-outline-variant bg-surface-container-low/70 text-on-surface-variant transition-colors hover:border-primary hover:text-primary focus-within:border-primary">
                  <Video className="size-5" aria-hidden="true" />
                  <input
                    type="file"
                    multiple={maxReferenceVideosForCurrentDuration > 1}
                    accept="video/mp4,video/webm,video/quicktime"
                    onChange={(event) => void handleChooseReferenceVideos(event)}
                    disabled={loading}
                    className="sr-only"
                    aria-label="Thêm video tham chiếu"
                  />
                </label>
              )}
            </div>
          </div>

          <div>
            <span className="mb-1.5 block text-sm font-medium text-on-surface">Tỷ lệ khung hình</span>
            <div className="grid grid-cols-2 gap-2.5">
              <StyledSelect
                appearance="erp"
                ariaLabel="Tỷ lệ khung hình"
                value={aspectRatio}
                onChange={(value) => setAspectRatio(batch && campaignPost?.vertical ? "9:16" : value as StudioVideoAspectRatio)}
                disabled={loading}
                options={aspectRatioOptions}
                className="h-10 rounded-lg"
                menuClassName="rounded-lg [&_[role=option]]:rounded-md"
              />
              <StyledSelect
                appearance="erp"
                ariaLabel="Độ phân giải"
                value={resolution}
                onChange={(value) => setResolution(value as StudioVideoResolution)}
                disabled={loading}
                options={resolutionOptions}
                className="h-10 rounded-lg"
                menuClassName="rounded-lg [&_[role=option]]:rounded-md"
              />
            </div>
          </div>

          {batch ? <p className="text-pretty text-sm text-on-surface-variant">Thời lượng theo kịch bản AI. Mỗi đoạn dài tối đa 15 giây. Video dài sẽ tự nối từ khung hình cuối và ghép thành một video, tối đa 8 đoạn.</p> : (
          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <label htmlFor={durationInputId} className="text-sm font-medium text-on-surface">
                Thời lượng video
              </label>
              <span className="text-xs font-medium tabular-nums text-on-surface-variant">
                {duration}s
              </span>
            </div>
            <div className="flex items-center gap-3">
              <span className="shrink-0 text-xs tabular-nums text-on-surface-variant">{studioVideoMinDuration}s</span>
              <input
                id={durationInputId}
                type="range"
                min={studioVideoMinDuration}
                max={studioVideoMaxDuration}
                step={1}
                value={duration}
                disabled={loading}
                onChange={(event) => setDuration(Number(event.target.value))}
                aria-valuetext={`${duration} giây`}
                style={{
                  background: `linear-gradient(to right, var(--color-primary) 0%, var(--color-primary) ${sliderPercent}%, var(--color-outline-variant) ${sliderPercent}%, var(--color-outline-variant) 100%)`,
                }}
                className="h-1.5 flex-1 cursor-pointer appearance-none rounded-full accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:cursor-not-allowed disabled:opacity-50 [&::-moz-range-thumb]:size-4 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border [&::-moz-range-thumb]:border-outline-variant [&::-moz-range-thumb]:bg-surface-container-lowest [&::-moz-range-thumb]:shadow-sm [&::-webkit-slider-thumb]:size-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border [&::-webkit-slider-thumb]:border-outline-variant [&::-webkit-slider-thumb]:bg-surface-container-lowest [&::-webkit-slider-thumb]:shadow-sm"
              />
              <span className="shrink-0 text-xs tabular-nums text-on-surface-variant">{studioVideoMaxDuration}s</span>
            </div>
          </div>
          )}
        </div>

        <div className="shrink-0 border-t border-outline-variant bg-surface-container-lowest p-4 sm:p-5">
          <button
            type="submit"
            disabled={loading || ((!batch || !!prompt.trim()) && prompt.trim().length < 3)}
            title={!batch && !loading && prompt.trim().length < 3 ? "Nhập tối thiểu 3 ký tự mô tả để tạo video" : undefined}
            className={cn(
              "inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-on-primary transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50",
              focusClass,
            )}
          >
            {loading ? (
              <>
                <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                <span>Đang tạo video…</span>
              </>
            ) : (
              <span>{batch ? "Lưu cấu hình" : "Tạo video"}</span>
            )}
          </button>
          {error && (
            <p id="studio-video-error" role="alert" className="mt-2.5 text-pretty rounded-lg border border-error/30 bg-error/5 p-3 text-sm text-error">
              {error}
            </p>
          )}
        </div>
      </form>

      <section
        aria-label="Kết quả tạo video"
        aria-busy={loading || historyVideoLoading}
        className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-y-auto bg-surface-container-lowest p-4 pt-14 sm:p-6 sm:pt-14 lg:p-8"
      >
        {loading || historyVideoLoading ? (
          <div role="status" className="flex flex-1 flex-col items-center justify-center gap-4 py-12 text-center">
            <div
              className="size-10 animate-spin rounded-full border-2 border-outline-variant border-t-primary motion-reduce:animate-none"
              aria-hidden="true"
            />
            <div className="max-w-md space-y-1.5">
              <p className="text-sm font-medium text-on-surface">
                {historyVideoLoading ? loadingPhase || "Đang kiểm tra video..." : loadingPhase || "Đang tạo video…"}
              </p>
              {loading && (
                <p className="text-xs tabular-nums text-on-surface-variant">
                  {studioVideoModelLabel} · {resolution} · {aspectRatio} · {duration}s · Đã chờ {formatDurationLabel(elapsedSeconds)}
                </p>
              )}
            </div>
            {loading && (
              <button
                type="button"
                onClick={handleCancelGeneration}
                className={cn("mt-1 rounded-lg border border-outline-variant px-3 py-1.5 text-xs font-medium text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface", focusClass)}
              >
                Hủy theo dõi
              </button>
            )}
          </div>
        ) : result ? (
          <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-balance text-lg font-semibold text-on-surface">Video đã tạo</h2>
                <p className="text-sm text-on-surface-variant">
                  {result.model} · {result.resolution} · {result.aspectRatio} · {result.totalDuration ?? result.duration}s
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {campaignPost && !batch && <button type="button"
                  className={cn("min-h-10 rounded-lg bg-primary px-3 text-sm font-medium text-on-primary hover:bg-primary/90", focusClass)}
                  onClick={() => campaignPost.select({ kind: "video", url: result.videoUrl })}>Dùng video cho bài viết</button>}
                <a
                  href={result.videoUrl}
                  download={`igen-ai-video-${result.resolution}.mp4`}
                  className={cn("inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-sm font-medium text-on-primary hover:bg-primary/90", focusClass)}
                >
                  <Download className="size-4" aria-hidden="true" />
                  <span>Tải video</span>
                </a>
                <button
                  type="button"
                  onClick={() => {
                    replaceBlobUrl(null);
                    setResult(null);
                  }}
                  className={cn("inline-flex min-h-9 items-center rounded-lg border border-outline-variant bg-surface-container-lowest px-3 py-2 text-sm font-medium text-on-surface hover:bg-surface-container-low", focusClass)}
                >
                  Thư viện mẫu
                </button>
              </div>
            </div>
            <figure className="min-w-0">
              <div className="flex items-center justify-center gap-2 sm:gap-3">
                <div className={cn("min-w-0", result.aspectRatio === "9:16" ? "w-full max-w-sm" : "flex-1")}>
                  <video
                    src={result.videoUrl}
                    controls
                    playsInline
                    className="block max-h-[62dvh] w-full rounded-xl bg-black object-contain"
                  />
                </div>
                {!campaignPost && <button
                  type="button"
                  aria-label="Mở rộng video"
                  aria-haspopup="dialog"
                  onClick={() => { setExtensionError(""); setExtensionPrompt(""); setExtensionResolution(result.resolution); setExtensionDuration(result.duration); setExtensionOpen(true); }}
                  className={cn("group relative grid size-10 shrink-0 place-items-center rounded-full border border-outline-variant bg-surface-container-lowest text-primary shadow-sm hover:bg-primary-container", focusClass)}
                >
                  <Plus className="size-5" aria-hidden="true" />
                  <span className="pointer-events-none absolute bottom-full right-0 mb-2 whitespace-nowrap rounded-md bg-on-surface px-2 py-1 text-xs font-medium text-surface opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">Mở rộng video</span>
                </button>}
              </div>
              {!campaignPost && <figcaption className="mt-3 flex min-w-0 items-start gap-2 text-sm text-on-surface-variant">
                <span className="min-w-0 flex-1 line-clamp-2 break-words text-pretty">{result.prompt}</span>
                <button type="button" aria-label="Sao chép mô tả video" title="Sao chép mô tả video" onClick={() => void handleCopyResultPrompt()} className={cn("grid size-8 shrink-0 place-items-center rounded-md hover:bg-surface-container-low", focusClass)}>
                  <Copy className="size-4" aria-hidden="true" />
                </button>
                <span className="sr-only" role="status">{copyStatus}</span>
              </figcaption>}
            </figure>
          </div>
        ) : (
          <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col">
            <div className="text-center">
              <h2 className={cn("mx-auto max-w-4xl", assistantStudioTitleClass)}>
                <span className={assistantStudioTitleAccentClass}>Tạo video chuyên nghiệp bằng AI</span>{" "}
                <span className="text-on-surface">theo ý tưởng, phong cách riêng</span>
              </h2>
            </div>

            <VideoWorkflowShowcase />

            {!campaignPost && <div className="mx-auto mb-8 w-full max-w-3xl rounded-xl border border-outline-variant bg-surface-container-low/65 px-5 py-4">
              <ul className="space-y-2.5 text-sm text-on-surface-variant">
                {videoTips.map((tip) => (
                  <li key={tip.id} className="flex items-start gap-3 text-pretty leading-5">
                    <VideoTipIcon kind={tip.id} />
                    <span className="pt-0.5">{tip.text}</span>
                  </li>
                ))}
              </ul>
            </div>}

            {!campaignPost && <section aria-labelledby="studio-video-templates-heading" className="w-full pb-4">
              <h3 id="studio-video-templates-heading" className="mb-4 text-balance text-base font-semibold text-on-surface">
                Thư viện mẫu
              </h3>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {videoTemplateSamples.map((template) => {
                  const isSelected = prompt.trim() === template.prompt.trim();
                  return (
                    <button
                      key={template.id}
                      type="button"
                      aria-label={`${template.title} · ${template.category} · ${template.aspectRatio} · ${template.duration}s`}
                      aria-pressed={isSelected}
                      onClick={() => handleSelectTemplate(template)}
                      className={cn(
                        "group relative aspect-video w-full overflow-hidden rounded-xl border bg-surface-container-low text-left transition-colors duration-150",
                        isSelected ? "border-primary ring-2 ring-primary/30" : "border-outline-variant hover:border-primary/70",
                        focusClass,
                      )}
                    >
                      <img
                        src={template.imageUrl}
                        alt=""
                        aria-hidden="true"
                        loading="lazy"
                        decoding="async"
                        className="size-full object-cover"
                      />
                      <span className="absolute right-2.5 top-2.5 rounded-md bg-black/60 px-2.5 py-1 text-xs font-medium text-white backdrop-blur-xs">
                        {template.category}
                      </span>
                      <div
                        className={cn(
                          "pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 via-black/30 to-transparent px-3 pb-2.5 pt-8 transition-opacity duration-150",
                          isSelected ? "opacity-100" : "opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100",
                        )}
                      >
                        <p className="line-clamp-1 text-sm font-medium text-white">{template.title}</p>
                        <p className="mt-0.5 text-[11px] tabular-nums text-white/80">
                          {template.aspectRatio} · {template.duration}s
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>}
          </div>
        )}
      </section>

      <AssistantStudioHistoryDrawer open={showHistory} title="Lịch sử tạo video" onClose={() => setShowHistory(false)}>
        <section aria-label="Danh sách video đã tạo" aria-busy={historyLoading} className="py-3">
          {historyLoading && <p role="status" className="py-3 text-sm text-on-surface-variant">Đang tải lịch sử…</p>}
          {historyError && (
            <p role="alert" className="rounded-lg border border-error bg-error-container p-3 text-pretty text-sm text-on-error-container">
              {historyError}
            </p>
          )}
          {!historyLoading && !historyError && history.length === 0 && (
            <p className="py-3 text-pretty text-sm text-on-surface-variant">Video bạn tạo sẽ xuất hiện ở đây.</p>
          )}
          {!historyLoading && !historyError && history.length > 0 && (
            <ul className="divide-y divide-outline-variant">
              {history.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => openHistoryVideo(item)}
                    className={cn("flex min-h-16 w-full items-center gap-3 py-3 text-left hover:bg-surface-container-low", focusClass)}
                  >
                    <AssistantStudioHistoryKindIcon kind="video" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-on-surface">{campaignPost ? "Video đã tạo" : item.title}</span>
                      <span className="mt-0.5 block truncate text-xs text-on-surface-variant">{item.summary}</span>
                      <time
                        className="mt-0.5 block text-xs tabular-nums text-on-surface-variant"
                        dateTime={item.createdAt}
                      >
                        {new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short" }).format(new Date(item.createdAt))}
                      </time>
                    </span>
                    <ChevronRight className="size-4 shrink-0 text-on-surface-variant" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </AssistantStudioHistoryDrawer>
      <ErpModal isOpen={extensionOpen} native title="Cảnh tiếp theo" titleClassName="text-base sm:text-lg" maxWidth="max-w-lg" closeDisabled={extensionPreparing} onClose={() => setExtensionOpen(false)}>
        <form onSubmit={(event) => void handleExtendVideo(event)} className="space-y-4">
          <div className="space-y-1.5">
            <textarea aria-label="Cảnh tiếp theo" value={extensionPrompt} maxLength={studioVideoMaxPromptLength} rows={5} required minLength={3} aria-invalid={Boolean(extensionError)} aria-describedby={extensionError ? "studio-video-extension-error" : undefined} onChange={(event) => { setExtensionPrompt(event.target.value); setExtensionError(""); }} placeholder="Ví dụ: Nhân vật bước tiếp vào căn phòng và nhìn quanh..." className={cn("w-full resize-y rounded-lg border border-outline-variant bg-surface-container-lowest px-3 py-2 text-sm text-on-surface focus:border-primary focus:outline-none", focusClass)} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <span className="block text-sm font-medium text-on-surface">Độ phân giải</span>
              <StyledSelect appearance="erp" ariaLabel="Độ phân giải video mở rộng" value={extensionResolution} onChange={(value) => setExtensionResolution(value as StudioVideoResolution)} disabled={extensionPreparing} options={resolutionOptions} className="h-10 rounded-lg" />
            </div>
            <div className="space-y-1.5">
              <span className="block text-sm font-medium text-on-surface">Thời lượng</span>
              <StyledSelect appearance="erp" ariaLabel="Thời lượng video mở rộng" value={String(extensionDuration)} onChange={(value) => setExtensionDuration(Number(value))} disabled={extensionPreparing} options={Array.from({ length: studioVideoMaxDuration - studioVideoMinDuration + 1 }, (_, index) => ({ value: String(studioVideoMinDuration + index), label: `${studioVideoMinDuration + index}s` }))} className="h-10 rounded-lg" />
            </div>
          </div>
          {extensionError && <p id="studio-video-extension-error" role="alert" className="text-pretty text-sm text-error">{extensionError}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" disabled={extensionPreparing} onClick={() => setExtensionOpen(false)} className={cn("min-h-10 rounded-lg border border-outline-variant px-4 text-sm font-medium text-on-surface disabled:opacity-50", focusClass)}>Hủy</button>
            <button type="submit" disabled={extensionPreparing || extensionPrompt.trim().length < 3} className={cn("inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-on-primary disabled:opacity-50", focusClass)}>{extensionPreparing ? "Đang lấy khung hình…" : "Tạo video tiếp"}</button>
          </div>
        </form>
      </ErpModal>
    </div>
  );
}
