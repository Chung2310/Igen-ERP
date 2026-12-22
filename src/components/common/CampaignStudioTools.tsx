import { AudioLines, FileAudio, FileText, Image, ImagePlay, Mic, Network, Presentation, Scissors, UserRound, Video, WandSparkles, Youtube } from "lucide-react";
import { cn } from "../../modules/student-management/lib/utils";
import { isAssistantVisualTool } from "../../shared/assistant-visual-tools";

export type StudioCategory = "Hình ảnh" | "Video" | "Âm thanh" | "Nội dung";
export type StudioTool = {
  id: string;
  title: string;
  description: string;
  category: StudioCategory;
  icon: typeof Image;
  artworkImage: string;
  promptLabel: string;
  promptPlaceholder: string;
  comingSoon?: boolean;
  requiresMarketingAccess?: boolean;
};

export const tools: StudioTool[] = [
  { id: "create-image", title: "Tạo hình ảnh", description: "Biến ý tưởng thành hình ảnh theo mô tả của bạn", category: "Hình ảnh", icon: Image, artworkImage: "/ai-studio-image-create.webp", promptLabel: "Mô tả hình ảnh", promptPlaceholder: "Mô tả chủ thể, bối cảnh và các chi tiết bạn muốn xuất hiện…" },
  { id: "edit-image", title: "Chỉnh sửa hình ảnh", description: "Mô tả phần bạn muốn thay đổi trên ảnh", category: "Hình ảnh", icon: WandSparkles, artworkImage: "/ai-studio-image-edit.webp", promptLabel: "Yêu cầu chỉnh sửa", promptPlaceholder: "Ví dụ: Xóa nền và giữ nguyên sản phẩm ở giữa ảnh…" },
  { id: "infographic", title: "Tạo infographic", description: "Trình bày thông tin bằng hình ảnh dễ hiểu", category: "Hình ảnh", icon: FileText, artworkImage: "/ai-studio-infographic.webp", promptLabel: "Nội dung infographic", promptPlaceholder: "Nhập các ý chính, số liệu và đối tượng người xem…" },
  { id: "chart", title: "Tạo biểu đồ", description: "Biến dữ liệu thành biểu đồ trực quan", category: "Hình ảnh", icon: Image, artworkImage: "/ai-studio-chart.webp", promptLabel: "Dữ liệu và mục tiêu", promptPlaceholder: "Mô tả dữ liệu, kiểu biểu đồ và điều bạn muốn làm nổi bật…" },
  { id: "create-video", title: "Tạo video", description: "Tạo video chuyên nghiệp bằng AI từ mô tả, ảnh và video tham chiếu", category: "Video", icon: Video, artworkImage: "/ai-studio-video.webp", promptLabel: "Mô tả video", promptPlaceholder: "Mô tả nội dung, thời lượng và phong cách video…" },
  { id: "ai-presenter", title: "Tạo video người dẫn AI", description: "Tạo video thuyết trình với người dẫn AI", category: "Video", icon: UserRound, artworkImage: "/ai-studio-ai-presenter.webp", promptLabel: "Kịch bản người dẫn", promptPlaceholder: "Nhập nội dung cho người dẫn AI…", requiresMarketingAccess: true },
  { id: "image-motion", title: "Tạo chuyển động từ hình ảnh", description: "Biến hình ảnh thành video có chuyển động", category: "Video", icon: ImagePlay, artworkImage: "/ai-studio-image-motion.webp", promptLabel: "Ảnh và chuyển động", promptPlaceholder: "Mô tả chuyển động mong muốn…", requiresMarketingAccess: true },
  { id: "long-to-short", title: "Cắt video dài thành video ngắn", description: "Tạo các video ngắn từ video dài", category: "Video", icon: Scissors, artworkImage: "/ai-studio-long-to-short.webp", promptLabel: "Video nguồn", promptPlaceholder: "Chọn video dài để cắt thành các video ngắn…", requiresMarketingAccess: true },
  { id: "youtube-summary", title: "Tóm tắt YouTube", description: "Lấy những ý chính từ một video", category: "Video", icon: Youtube, artworkImage: "/ai-studio-youtube-summary.webp", promptLabel: "Đường dẫn YouTube", promptPlaceholder: "Dán đường dẫn video YouTube…", comingSoon: true },
  { id: "clone", title: "Tạo giọng cá nhân", description: "Nhân bản giọng nói từ mẫu ghi âm của bạn", category: "Âm thanh", icon: Mic, artworkImage: "/ai-studio-voice-clone.webp", promptLabel: "Mẫu giọng nói", promptPlaceholder: "", comingSoon: true },
  { id: "speak", title: "Chuyển văn bản thành giọng nói", description: "Tạo audio từ nội dung văn bản", category: "Âm thanh", icon: AudioLines, artworkImage: "/ai-studio-text-to-speech.webp", promptLabel: "Nội dung", promptPlaceholder: "" },
  { id: "voice-generation", title: "Tạo giọng đọc", description: "Tạo giọng đọc và audio từ nội dung văn bản", category: "Âm thanh", icon: AudioLines, artworkImage: "/ai-studio-text-to-speech.webp", promptLabel: "Nội dung cần đọc", promptPlaceholder: "Nhập nội dung cần tạo giọng đọc…", requiresMarketingAccess: true },
  { id: "transcribe", title: "Chuyển giọng nói thành văn bản", description: "Chép lời từ tệp âm thanh", category: "Âm thanh", icon: FileAudio, artworkImage: "/ai-studio-speech-to-text.webp", promptLabel: "Tệp âm thanh", promptPlaceholder: "" },
  { id: "slide", title: "Tạo slide", description: "Biến ý tưởng và tài liệu thành bộ slide thuyết trình", category: "Nội dung", icon: Presentation, artworkImage: "/ai-studio-slides.webp", promptLabel: "Chủ đề và nội dung slide", promptPlaceholder: "Nhập chủ đề, nội dung hoặc các yêu cầu cần thiết khi tạo slide…" },
  { id: "mindmap", title: "Tạo Mindmap", description: "Sắp xếp ý tưởng thành sơ đồ tư duy trực quan", category: "Nội dung", icon: Network, artworkImage: "/ai-studio-mindmap.webp", promptLabel: "Chủ đề và nội dung mindmap", promptPlaceholder: "Nhập chủ đề hoặc nội dung bạn muốn tạo thành sơ đồ tư duy…" },
];

export function CampaignStudioTools({ campaignKind, canUseMarketingTools, canUseVisualTools = false, onSelect, embedded = false }: {
  campaignKind?: "image" | "video";
  canUseMarketingTools: boolean;
  canUseVisualTools?: boolean;
  onSelect: (tool: StudioTool) => void;
  embedded?: boolean;
}) {
  const availableTools = tools.filter(tool => canUseVisualTools || !isAssistantVisualTool(tool.id));
  return <div className={cn("min-h-0 space-y-5", !embedded && "overflow-y-auto p-4 sm:p-6")}>
    {(["Hình ảnh", "Video"] as const).filter(group => !campaignKind || group === (campaignKind === "image" ? "Hình ảnh" : "Video")).map(group => <section key={group} aria-label={group}>
      <h3 className="mb-2 text-balance text-sm font-semibold">{group}</h3>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {availableTools.filter(tool => tool.category === group && !tool.comingSoon).map(tool => {
          const restricted = tool.requiresMarketingAccess && !canUseMarketingTools;
          const Icon = tool.icon;
          return <button key={tool.id} type="button" disabled={restricted} aria-haspopup={embedded ? "dialog" : undefined} onClick={() => onSelect(tool)}
            className="flex min-w-0 items-start gap-3 rounded-xl border border-outline-variant bg-surface-container-lowest p-3 text-left enabled:hover:border-primary enabled:hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60">
            <Icon size={20} aria-hidden="true" className="shrink-0 text-primary" />
            <span className="min-w-0 space-y-1">
              <span className="block text-balance text-sm font-medium">{tool.title}</span>
              <span className="block text-pretty text-xs text-on-surface-variant">{restricted ? "Cần quyền quản lý Marketing" : tool.description}</span>
            </span>
          </button>;
        })}
      </div>
    </section>)}
  </div>;
}
