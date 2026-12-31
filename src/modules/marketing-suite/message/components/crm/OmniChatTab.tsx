/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unused-vars, react-hooks/exhaustive-deps */
import React, { useRef, useEffect, useLayoutEffect, useState } from "react";
import { Search, Send, Sliders, Zap, FileText, DollarSign, MessageSquare, ChevronDown, Facebook, Clock3, Plus, Bot, Image as ImageIcon, SquarePlay, Paperclip, X, Loader2, Quote, MoreHorizontal, Copy, RotateCcw } from "lucide-react";
import { CustomerInbox, ChatMessage, AIChatConfig, ChatPagination } from "../../../shared/types/index";
import { toast } from "../../../../../pages/Toast";
import { geminiApi } from "../../../shared/api/gemini";
import type { ConversationLead } from "../../services/crmService";
import { AiAssistantConfigPanel } from "./AiAssistantConfigPanel";
import { resolveAiReplyScope } from "../../../shared/utils/aiReplyScope";
import { SocialPlatformIcon } from "./SocialPlatformIcon";
import { HrEmptyIllustration } from "../../../../../components/hr/HrEmptyIllustration";
import { leadCustomerDestinationLabels } from "../../../../../../shared/marketing-suite/lead-customer-transfer";

export interface PendingChatAttachment {
  id: string;
  file: File;
  kind: "image" | "video" | "file";
  previewUrl?: string;
}

export interface ReplyTarget {
  id: string;
  messageId?: string;
  senderLabel: string;
  text: string;
}

function formatAttachmentBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

type OmniChatTabProps = {
  inboxCustomers: CustomerInbox[];
  activeCustomer: CustomerInbox | null;
  chatHistory: ChatMessage[];
  chatPagination: ChatPagination;
  typeMessage: string;
  setTypeMessage: (val: string) => void;
  aiWaiting: boolean;
  aiConfig: AIChatConfig;
  setAIConfig: (config: AIChatConfig) => void;
  handleSelectCustomer: (cust: CustomerInbox) => void;
  handleSendChatMessage: (e: React.FormEvent) => void;
  handleLoadOlderMessages: () => void;
  linkedLead: ConversationLead | null;
  onCreateLeadFromChat?: (customer: CustomerInbox) => void;
  facebookPages: Array<{ _id: string; displayName: string; username: string; isMock?: boolean }>;
  selectedFacebookPageId: string;
  selectedZaloAccountId: string;
  selectedTiktokAccountId: string;
  setSelectedFacebookPageId: (val: string) => void;
  handleApplyToAllPages?: () => void;
  copyingConfig?: boolean;
  onLoadMoreConversations?: () => void;
  hasMoreConversations?: boolean;
  activeChannel: "all" | "facebook" | "zalo" | "tiktok";
  setActiveChannel: (val: "all" | "facebook" | "zalo" | "tiktok") => void;
  isFbConnected: boolean;
  isZaloConnected: boolean;
  isTiktokConnected?: boolean;
  isInboxLoading: boolean;
  onResumeAI?: (conversationId: string, channel: "facebook" | "zalo" | "tiktok") => Promise<void>;
  onOpenAiCareSettings?: () => void;
  pendingAttachments?: PendingChatAttachment[];
  onAddAttachments?: (files: FileList | File[], kind: "image" | "video" | "file") => void;
  onRemoveAttachment?: (id: string) => void;
  sendingAttachments?: boolean;
  replyingTo?: ReplyTarget | null;
  onReplyToMessage?: (target: ReplyTarget) => void;
  onCancelReply?: () => void;
  onRecallMessage?: (message: ChatMessage) => Promise<void> | void;
  directChat?: {
    scopeKey: string;
    configScopeLabel?: string;
    composer?: React.ReactNode;
    hasAttachment?: boolean;
    onPaste?: React.ClipboardEventHandler<HTMLDivElement>;
    onDragEnter?: React.DragEventHandler<HTMLDivElement>;
    onDragOver?: React.DragEventHandler<HTMLDivElement>;
    onDragLeave?: React.DragEventHandler<HTMLDivElement>;
    onDrop?: React.DragEventHandler<HTMLDivElement>;
    dropOverlay?: React.ReactNode;
    headerActions?: React.ReactNode;
    sidebarActions?: React.ReactNode;
    status?: React.ReactNode;
    onPreview: (message: string, images: string[]) => Promise<{ text: string; mode: string; contextMatches: number }>;
  };
};

export const OmniChatTab: React.FC<OmniChatTabProps> = ({
  inboxCustomers,
  activeCustomer,
  chatHistory,
  chatPagination,
  typeMessage,
  setTypeMessage,
  aiWaiting,
  aiConfig,
  setAIConfig,
  handleSelectCustomer,
  handleSendChatMessage,
  handleLoadOlderMessages,
  linkedLead,
  onCreateLeadFromChat,
  facebookPages,
  selectedFacebookPageId,
  selectedZaloAccountId,
  selectedTiktokAccountId,
  setSelectedFacebookPageId,
  handleApplyToAllPages,
  copyingConfig,
  onLoadMoreConversations,
  hasMoreConversations,
  activeChannel,
  setActiveChannel,
  isFbConnected,
  isZaloConnected,
  isTiktokConnected,
  isInboxLoading,
  onResumeAI,
  onOpenAiCareSettings,
  pendingAttachments = [],
  onAddAttachments,
  onRemoveAttachment,
  sendingAttachments = false,
  replyingTo = null,
  onReplyToMessage,
  onCancelReply,
  onRecallMessage,
  directChat,
}) => {
  const [filterInbox, setFilterInbox] = useState("");
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);
  const [openMenuMsgId, setOpenMenuMsgId] = useState<string | null>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!openMenuMsgId) return;
    const close = () => setOpenMenuMsgId(null);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpenMenuMsgId(null);
    };
    document.addEventListener("click", close);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("click", close);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [openMenuMsgId]);
  const latestInboundMessage = [...chatHistory].reverse().find((message) => message.sender === "user");
  const isFacebookReplyWindowExpired = !directChat && activeCustomer?.channel === "facebook" && !!latestInboundMessage &&
    // eslint-disable-next-line react-hooks/purity -- Legacy reply-window eligibility must use current wall-clock time on each render.
    Date.now() - latestInboundMessage.timestamp.getTime() > 24 * 60 * 60 * 1000;

  // Drag to scroll refs & state for the channel selector
  const scrollRef = useRef<HTMLDivElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [startX, setStartX] = useState(0);
  const [scrollLeft, setScrollLeft] = useState(0);

  const handleMouseDown = (e: React.MouseEvent) => {
    if (!scrollRef.current) return;
    setIsDragging(true);
    setStartX(e.pageX - scrollRef.current.offsetLeft);
    setScrollLeft(scrollRef.current.scrollLeft);
  };

  const handleMouseLeave = () => {
    setIsDragging(false);
  };

  const handleMouseUp = () => {
    setIsDragging(false);
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isDragging || !scrollRef.current) return;
    e.preventDefault();
    const x = e.pageX - scrollRef.current.offsetLeft;
    const walk = (x - startX) * 1.5;
    scrollRef.current.scrollLeft = scrollLeft - walk;
  };

  // State to hold sliding indicator position and width
  const [indicatorStyle, setIndicatorStyle] = useState({ left: 0, width: 0 });

  // Update sliding indicator position based on active tab measurements
  useEffect(() => {
    const updateIndicator = () => {
      if (scrollRef.current) {
        const activeBtn = scrollRef.current.querySelector(
          `[data-tab-key="${activeChannel}"]`
        ) as HTMLElement;
        if (activeBtn) {
          setIndicatorStyle({
            left: activeBtn.offsetLeft,
            width: activeBtn.offsetWidth,
          });
        }
      }
    };

    // Run initially and set up ResizeObserver to handle dynamically sized buttons
    updateIndicator();
    
    // We observe the container for size changes
    const resizeObserver = new ResizeObserver(updateIndicator);
    if (scrollRef.current) {
      resizeObserver.observe(scrollRef.current);
    }

    window.addEventListener("resize", updateIndicator);
    return () => {
      resizeObserver.disconnect();
      window.removeEventListener("resize", updateIndicator);
    };
  }, [activeChannel, inboxCustomers, isFbConnected, isZaloConnected, isTiktokConnected]);

  // Scroll active tab into view when activeChannel changes
  useEffect(() => {
    if (scrollRef.current) {
      const activeTabElement = scrollRef.current.querySelector(
        `[data-tab-key="${activeChannel}"]`
      ) as HTMLElement;
      if (activeTabElement) {
        const container = scrollRef.current;
        const containerWidth = container.clientWidth;
        const tabLeft = activeTabElement.offsetLeft;
        const tabWidth = activeTabElement.clientWidth;

        container.scrollTo({
          left: tabLeft - containerWidth / 2 + tabWidth / 2,
          behavior: "smooth",
        });
      }
    }
  }, [activeChannel]);

  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [aiCountdownText, setAICountdownText] = useState("");

  useEffect(() => {
    if (!activeCustomer?.aiPausedUntil) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- Initialize/reset the legacy timer display before subscribing to its one-second updates.
      setAICountdownText("");
      return;
    }

    const interval = setInterval(() => {
      const pausedUntil = new Date(activeCustomer.aiPausedUntil!);
      const now = new Date();
      const diffMs = pausedUntil.getTime() - now.getTime();

      if (diffMs <= 0) {
        setAICountdownText("");
        clearInterval(interval);
        activeCustomer.aiPausedUntil = null;
      } else {
        const totalSecs = Math.ceil(diffMs / 1000);
        const mins = Math.floor(totalSecs / 60);
        const secs = totalSecs % 60;
        setAICountdownText(`${mins}:${secs < 10 ? "0" : ""}${secs}`);
      }
    }, 1000);

    const pausedUntil = new Date(activeCustomer.aiPausedUntil!);
    const now = new Date();
    const diffMs = pausedUntil.getTime() - now.getTime();
    if (diffMs > 0) {
      const totalSecs = Math.ceil(diffMs / 1000);
      const mins = Math.floor(totalSecs / 60);
      const secs = totalSecs % 60;
      setAICountdownText(`${mins}:${secs < 10 ? "0" : ""}${secs}`);
    } else {
      setAICountdownText("");
    }

    return () => clearInterval(interval);
  }, [activeCustomer?.id, activeCustomer?.channel, activeCustomer?.accountId, activeCustomer?.aiPausedUntil]);

  const handleSidebarScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const target = e.currentTarget;
    if (target.scrollHeight - target.scrollTop - target.clientHeight < 50) {
      if (hasMoreConversations && onLoadMoreConversations) {
        onLoadMoreConversations();
      }
    }
  };

  const [localConfig, setLocalConfig] = useState<AIChatConfig>(aiConfig);
  const [showConfig, setShowConfig] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [localConfigDraftDirty, setLocalConfigDraftDirty] = useState(false);
  const configScopeKey = directChat?.scopeKey || resolveAiReplyScope({
    customer: activeCustomer, activeChannel, facebookId: selectedFacebookPageId,
    zaloId: selectedZaloAccountId, tiktokId: selectedTiktokAccountId,
  }).key;
  const previousConfigScopeRef = useRef(configScopeKey);
  const currentConfigScopeRef = useRef(configScopeKey);
  useLayoutEffect(() => { currentConfigScopeRef.current = configScopeKey; }, [configScopeKey]);
  const localConfigRef = useRef(localConfig);
  const draftRevisionRef = useRef(0);

  useEffect(() => {
    if (previousConfigScopeRef.current !== configScopeKey) {
      previousConfigScopeRef.current = configScopeKey;
      draftRevisionRef.current += 1;
      localConfigRef.current = aiConfig;
      setLocalConfigDraftDirty(false);
      setLocalConfig(aiConfig);
      return;
    }

    if (!localConfigDraftDirty) {
      localConfigRef.current = aiConfig;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- Keep the legacy clean-draft synchronization and its revision/scope guards intact.
      setLocalConfig(aiConfig);
    }
  }, [aiConfig, configScopeKey, localConfigDraftDirty]);

  const updateLocalConfig = (config: AIChatConfig) => {
    draftRevisionRef.current += 1;
    localConfigRef.current = config;
    setLocalConfig(config);
    setLocalConfigDraftDirty(true);
  };

  const persistLocalConfig = async (config: AIChatConfig) => {
    const submittedRevision = draftRevisionRef.current;
    const submittedScope = configScopeKey;
    await setAIConfig(config);
    if (submittedRevision === draftRevisionRef.current && submittedScope === currentConfigScopeRef.current) {
      setLocalConfigDraftDirty(false);
    }
  };

  const handleSaveConfig = async () => {
    setSavingConfig(true);
    try {
      await persistLocalConfig(localConfigRef.current);
      toast.success("Đã lưu thiết lập rule, kịch bản và cấu hình chatbot thành công!");
    } catch (err: any) {
      console.error(err);
      toast.error(err.message || "Không thể lưu thiết lập rule, kịch bản và cấu hình chatbot.");
    } finally {
      setSavingConfig(false);
    }
  };

  // Google Drive integrations for Omni-Inbox
  const [driveLink, setDriveLink] = useState("");
  const [syncingDrive, setSyncingDrive] = useState(false);
  const [clearingKnowledge, setClearingKnowledge] = useState(false);
  const [knowledgeHealth, setKnowledgeHealth] = useState<any | null>(null);
  const [loadingAIHealth, setLoadingAIHealth] = useState(false);
  const [testQuestion, setTestQuestion] = useState("Phí ship và chính sách bảo hành bên mình như thế nào?");
  const [testReply, setTestReply] = useState<any | null>(null);
  const [testImages, setTestImages] = useState<Array<{ name: string; dataUrl: string }>>([]);
  const [readingTestImages, setReadingTestImages] = useState(false);
  const testRequestIdRef = useRef(0);
  const testScopeRef = useRef("");
  const testScope = configScopeKey + ":" + (activeCustomer?.id || "");
  useLayoutEffect(() => { testScopeRef.current = testScope; }, [testScope]);
  const [testingAI, setTestingAI] = useState(false);
  useEffect(() => {
    testRequestIdRef.current += 1;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Clear test data immediately on account/customer changes while invalidating in-flight results.
    setTestReply(null);
    setTestImages([]);
    setReadingTestImages(false);
    setTestingAI(false);
  }, [testScope]);
  const [aiReplyLogs, setAIReplyLogs] = useState<any[]>([]);
  const knowledgeDocuments = Array.isArray(knowledgeHealth?.documents) ? knowledgeHealth.documents : [];
  const detectedTopics = Array.isArray(knowledgeHealth?.detectedTopics) ? knowledgeHealth.detectedTopics : [];
  const knowledgeWarnings = Array.isArray(knowledgeHealth?.warnings) ? knowledgeHealth.warnings : [];

  const refreshAIHealth = async () => {
    setLoadingAIHealth(true);
    try {
      const [health, logs] = await Promise.all([
        geminiApi.getKnowledgeHealth(),
        geminiApi.fetchAIReplyLogs(6),
      ]);
      setKnowledgeHealth(health);
      setAIReplyLogs(logs);
    } catch (err: any) {
      console.error(err);
      toast.error(err.message || "Không thể tải trạng thái kiểm định AI.");
    } finally {
      setLoadingAIHealth(false);
    }
  };

  const handleAddTestImages = async (files: File[]) => {
    if (!files.length) return;
    if (files.length + testImages.length > 3 || files.some(file =>
      !["image/jpeg", "image/png", "image/webp", "image/gif"].includes(file.type) || file.size > 8 * 1024 * 1024)) {
      toast.error("Chọn tối đa 3 ảnh JPG, PNG, WebP hoặc GIF, mỗi ảnh không quá 8 MB.");
      return;
    }
    const submittedScope = testScopeRef.current;
    const submittedGeneration = testRequestIdRef.current;
    setReadingTestImages(true);
    try {
      const loaded = await Promise.all(files.map(file => new Promise<{ name: string; dataUrl: string }>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve({ name: file.name, dataUrl: String(reader.result) });
        reader.onerror = () => reject(new Error("Không đọc được ảnh đã chọn."));
        reader.readAsDataURL(file);
      })));
      if (submittedScope === testScopeRef.current && submittedGeneration === testRequestIdRef.current) {
        setTestImages(previous => [...previous, ...loaded].slice(0, 3));
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Không đọc được ảnh.");
    } finally {
      if (submittedScope === testScopeRef.current && submittedGeneration === testRequestIdRef.current) setReadingTestImages(false);
    }
  };

  const handleTestAIReply = async () => {
    if (!testQuestion.trim() && !testImages.length) {
      toast.error("Vui lòng nhập câu hỏi mẫu hoặc chọn ảnh để test AI.");
      return;
    }
    const requestId = ++testRequestIdRef.current;
    setTestingAI(true);
    try {
      const channel = activeCustomer?.channel || (activeChannel === "all" ? "facebook" : activeChannel);
      const result = directChat ? await directChat.onPreview(testQuestion, testImages.map(image => image.dataUrl)) : await geminiApi.testReply(testQuestion, {
        channel,
        conversationId: activeCustomer?.id && /^[0-9a-fA-F]{24}$/.test(activeCustomer.id) ? activeCustomer.id : undefined,
        platformId: (channel === "facebook"
          ? activeCustomer?.pageId || selectedFacebookPageId
          : channel === "zalo" ? selectedZaloAccountId : selectedTiktokAccountId) || undefined,
        images: testImages.map(image => image.dataUrl),
      });
      if (requestId !== testRequestIdRef.current) return;
      setTestReply(result);
      await refreshAIHealth();
    } catch (err: any) {
      console.error(err);
      if (requestId === testRequestIdRef.current) toast.error(err.message || "Không thể tạo câu trả lời thử.");
    } finally {
      if (requestId === testRequestIdRef.current) setTestingAI(false);
    }
  };

  const handleFeedback = async (logId: string, feedback: "good" | "bad" | "needs_fix") => {
    try {
      await geminiApi.sendAIReplyFeedback(logId, feedback);
      await refreshAIHealth();
      toast.success("Đã lưu feedback cho phản hồi AI.");
    } catch (err: any) {
      console.error(err);
      toast.error(err.message || "Không thể lưu feedback AI.");
    }
  };

  const handleSyncDrive = async () => {
    if (!driveLink.trim()) {
      toast.error("Vui lòng nhập đường dẫn tài liệu Google Drive / Doc.");
      return;
    }
    setSyncingDrive(true);
    try {
      const token = localStorage.getItem("accessToken");
      const res = await fetch("/api/v1/gemini/sync-drive", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${token}`
        },
        body: JSON.stringify({ docLink: driveLink, clearExisting: true })
      });
      const data = await res.json();
      if (currentConfigScopeRef.current !== configScopeKey) return;
      if (res.ok && data.status === "success") {
        const nextConfig = {
          ...localConfigRef.current,
          trainingKnowledge: data.text
        };
        updateLocalConfig(nextConfig);
        await persistLocalConfig(nextConfig);
        toast.success(`Đồng bộ thành công từ ${data.title}!`);
        refreshAIHealth();
      } else {
        toast.error(data.message || "Lỗi đồng bộ từ Google Drive.");
      }
    } catch (err) {
      console.error(err);
      toast.error("Không thể kết nối tới máy chủ.");
    } finally {
      setSyncingDrive(false);
    }
  };

  const [uploadingDoc, setUploadingDoc] = useState(false);
  const [uploadingScenarioFile, setUploadingScenarioFile] = useState(false);

  const handleUploadLocalDoc = async (file: File) => {
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      toast.error("Tệp tin vượt quá dung lượng tối đa cho phép (10MB).");
      return;
    }

    setUploadingDoc(true);
    try {
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onload = async () => {
        try {
          const base64String = reader.result as string;
          const base64Data = base64String.split(",")[1];

          const data = await geminiApi.uploadLocalDocument(file.name, base64Data, file.type);
          if (currentConfigScopeRef.current !== configScopeKey) return;

          const nextConfig = {
            ...localConfigRef.current,
            trainingKnowledge: data.text
          };
          updateLocalConfig(nextConfig);
          await persistLocalConfig(nextConfig);
          toast.success(`Đã trích xuất & nạp tài liệu: ${file.name} thành công!`);
          refreshAIHealth();
        } catch (err: any) {
          console.error(err);
          toast.error(err.message || "Lỗi trích xuất và nạp tài liệu.");
        } finally {
          setUploadingDoc(false);
        }
      };
      reader.onerror = () => {
        toast.error("Không thể đọc tệp tin.");
        setUploadingDoc(false);
      };
    } catch (err: any) {
      console.error(err);
      toast.error("Lỗi khi tải tài liệu lên.");
      setUploadingDoc(false);
    }
  };

  const handleUploadCustomerServiceScript = async (file: File) => {
    if (file.size > 10 * 1024 * 1024) {
      toast.error("Tệp kịch bản vượt quá dung lượng tối đa 10MB.");
      return;
    }

    setUploadingScenarioFile(true);
    try {
      const base64Data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const result = typeof reader.result === "string" ? reader.result.split(",")[1] : "";
          if (result) resolve(result);
          else reject(new Error("Không thể đọc tệp kịch bản."));
        };
        reader.onerror = () => reject(new Error("Không thể đọc tệp kịch bản."));
        reader.readAsDataURL(file);
      });
      const data = await geminiApi.uploadLocalDocument(file.name, base64Data, file.type || "application/octet-stream", { documentType: "scenario", extractOnly: true });
      if (currentConfigScopeRef.current !== configScopeKey) return;
      updateLocalConfig({
        ...localConfigRef.current,
        customerServiceScript: data.text,
        customerServiceScriptFileName: file.name,
      });
      await refreshAIHealth();
      if (data.truncated) toast.info("Đã đọc kịch bản, giới hạn 20.000 ký tự. Nhấn Lưu để áp dụng cho tài khoản đang chọn.");
      else toast.success(`Đã đọc kịch bản từ ${file.name}. Nhấn Lưu để áp dụng cho tài khoản đang chọn.`);
    } catch (error: any) {
      console.error(error);
      toast.error(error.message || "Không thể nạp tệp kịch bản vào RAG.");
    } finally {
      setUploadingScenarioFile(false);
    }
  };

  const handleClearCustomerServiceScenario = async () => {
    setUploadingScenarioFile(true);
    try {
      updateLocalConfig({
        ...localConfigRef.current,
        customerServiceScript: "",
        customerServiceScriptFileName: "",
      });
      await refreshAIHealth();
      toast.success("Đã bỏ kịch bản riêng. Nhấn Lưu để áp dụng cho tài khoản đang chọn.");
    } catch (error: any) {
      console.error(error);
      toast.error(error.message || "Không thể xóa kịch bản.");
    } finally {
      setUploadingScenarioFile(false);
    }
  };
  const handleClearKnowledge = async () => {
    if (clearingKnowledge) return;

    const confirmed = window.confirm("Xóa toàn bộ tài liệu AI đã feed và reset dữ liệu huấn luyện hiện tại?");
    if (!confirmed) return;

    setClearingKnowledge(true);
    try {
      await geminiApi.clearKnowledge();
      if (currentConfigScopeRef.current !== configScopeKey) return;
      const nextConfig = { ...localConfigRef.current, trainingKnowledge: "" };
      updateLocalConfig(nextConfig);
      await persistLocalConfig(nextConfig);
      setTestReply(null);
      await refreshAIHealth();
      toast.success("Đã xóa toàn bộ tài liệu AI đã feed.");
    } catch (err: any) {
      console.error(err);
      toast.error(err.message || "Không thể xóa tài liệu AI.");
    } finally {
      setClearingKnowledge(false);
    }
  };

  const chatStreamRef = useRef<HTMLDivElement>(null);
  const chatBottomRef = useRef<HTMLDivElement>(null);
  const previousMessageCountRef = useRef(0);
  const previousFirstMessageIdRef = useRef<string | null>(null);

  // Monitor scroll position to show/hide Scroll to Bottom button
  const handleScroll = () => {
    const container = chatStreamRef.current;
    if (!container) return;
    const isFarFromBottom = container.scrollHeight - container.scrollTop - container.clientHeight > 400;
    setShowScrollBottom(isFarFromBottom);
  };

  // Close lightbox on Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setLightboxImage(null);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  // Reset refs when active customer changes to ensure correct scroll logic on load
  useEffect(() => {
    previousMessageCountRef.current = 0;
    previousFirstMessageIdRef.current = null;
  }, [activeCustomer?.id, activeCustomer?.channel, activeCustomer?.accountId]);

  // Auto-scroll when new messages arrive or conversation loaded
  useEffect(() => {
    const container = chatStreamRef.current;
    if (!container) return;

    const previousCount = previousMessageCountRef.current;
    const currentCount = chatHistory.length;
    const previousFirstId = previousFirstMessageIdRef.current;
    const currentFirstId = chatHistory[0]?.id || null;
    const prependedOlderMessages = previousFirstId !== null && currentFirstId !== null && previousFirstId !== currentFirstId;

    // Increased bottom threshold to 300px for a better scroll trigger
    const isNearBottom = container.scrollHeight - container.scrollTop - container.clientHeight < 300;

    const lastMessage = chatHistory[chatHistory.length - 1];
    const isAgentMessage = lastMessage?.sender === "agent";

    if (prependedOlderMessages) {
      previousMessageCountRef.current = currentCount;
      previousFirstMessageIdRef.current = currentFirstId;
      return;
    }

    if (currentCount > previousCount) {
      if (previousCount === 0) {
        // First load scroll to bottom immediately
        setTimeout(() => {
          chatBottomRef.current?.scrollIntoView({ behavior: "auto" });
        }, 50);
      } else if (isAgentMessage || isNearBottom) {
        // Send by agent or near bottom, scroll smoothly
        setTimeout(() => {
          chatBottomRef.current?.scrollIntoView({ behavior: "smooth" });
        }, 50);
      }
    }

    previousMessageCountRef.current = currentCount;
    previousFirstMessageIdRef.current = currentFirstId;
  }, [chatHistory]);

  useEffect(() => {
    if (!aiWaiting) return;
    setTimeout(() => {
      chatBottomRef.current?.scrollIntoView({ behavior: "smooth" });
    }, 50);
  }, [aiWaiting]);

  useEffect(() => {
    if (directChat && showConfig) refreshAIHealth();
  }, [directChat, showConfig]);

  const renderCustomerAvatar = (customer: CustomerInbox, sizeClass: string) => {
    const hasImage = typeof customer.avatarUrl === "string" && customer.avatarUrl.startsWith("http");
    const initials = customer.name
      .split(" ")
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() || "")
      .join("") || "FB";

    if (hasImage) {
      return (
        <img
          src={customer.avatarUrl}
          alt={customer.name}
          className={`${sizeClass} rounded-full object-cover`}
          loading="lazy"
          referrerPolicy="no-referrer"
        />
      );
    }

    return (
      <span className={`${sizeClass} rounded-full bg-gradient-to-br from-sky-100 to-blue-200 text-sky-800 flex items-center justify-center font-extrabold text-[11px]`}>
        {initials}
      </span>
    );
  };

  return (
    <div className="flex h-full min-h-0 overflow-hidden bg-white" id="omni_inbox_layout">

      {/* L-Col: Inbox Customers list */}
      {!directChat && <div className="flex h-full w-80 shrink-0 flex-col justify-between border-r border-[#e5e7eb] bg-white" id="inbox_sidebar">

        {/* Search & Channel Filters Group */}
        <div className="flex flex-col border-b border-[#e5e7eb] shrink-0 bg-white">
          <div className="flex flex-col gap-2 px-3 pt-2.5 pb-2">
            {directChat?.sidebarActions}
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-2.5 flex items-center pointer-events-none">
                <Search className="h-3.5 w-3.5 text-[#9ca3af]" />
              </div>
              <input
                type="text"
                aria-label="Tìm tên khách hàng"
                placeholder="Tìm tên khách hàng..."
                value={filterInbox}
                onChange={(e) => setFilterInbox(e.target.value)}
                className="h-8.5 w-full rounded-md border border-[#e5e7eb] bg-[#f8f9fb] pl-8 pr-3 text-[13px] text-[#111827] placeholder:text-[#9ca3af] outline-none transition-colors focus:border-[#93c5fd] focus:bg-white focus:ring-0"
                id="inbox_sidebar_search"
              />
            </div>
          </div>

          {/* Platform Filter Tabs with flat underline indicator */}
          <div className="relative w-full overflow-hidden px-2">
            {/* Embedded styles to hide scrollbar */}
            <style>{`
              .no-scrollbar::-webkit-scrollbar {
                display: none;
              }
            `}</style>
            
            <div
              ref={scrollRef}
              onMouseDown={handleMouseDown}
              onMouseLeave={handleMouseLeave}
              onMouseUp={handleMouseUp}
              onMouseMove={handleMouseMove}
              className="relative flex w-full gap-1 overflow-x-auto bg-white no-scrollbar select-none cursor-grab active:cursor-grabbing"
              id="inbox_sidebar_channel_tabs"
              style={{ scrollbarWidth: "none", msOverflowStyle: "none" }}
            >
              {/* Sliding Bottom Underline Indicator */}
              <div
                className="absolute bottom-0 h-[2px] rounded-full bg-[#0068ff] transition-[left,width] duration-150"
                style={{
                  width: `${indicatorStyle.width}px`,
                  left: `${indicatorStyle.left}px`,
                }}
              />

              {([
                { key: "all", label: "Tất cả", icon: <Sliders className="h-3 w-3 shrink-0" /> },
                ...(isFbConnected ? [{ key: "facebook" as const, label: "Facebook", icon: <SocialPlatformIcon platform="facebook" className="h-3.5 w-3.5" /> }] : []),
                ...(isZaloConnected ? [{ key: "zalo" as const, label: "Zalo", icon: <SocialPlatformIcon platform="zalo" className="h-3.5 w-3.5" /> }] : []),
                ...(isTiktokConnected ? [{ key: "tiktok" as const, label: "TikTok", icon: <SocialPlatformIcon platform="tiktok" className="h-3.5 w-3.5" /> }] : []),
              ] as const).map((tab) => {
                const isTabActive = activeChannel === tab.key;
                const count = tab.key === "all"
                  ? inboxCustomers.length
                  : inboxCustomers.filter(c => c.channel === tab.key).length;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    data-tab-key={tab.key}
                    aria-pressed={isTabActive}
                    onClick={() => setActiveChannel(tab.key)}
                    className={`relative z-10 shrink-0 flex items-center gap-1.5 py-2 px-2.5 transition-colors duration-150 cursor-pointer whitespace-nowrap ${
                      isTabActive
                        ? "text-[#0068ff] font-semibold"
                        : "text-[#4b5563] hover:text-[#111827] font-normal"
                    }`}
                  >
                    {tab.icon}
                    <span className="text-[12.5px] leading-none">{tab.label}</span>
                    <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-medium transition-colors duration-150 leading-none ${
                      isTabActive ? "bg-[#e8f2fe] text-[#0068ff]" : "bg-[#f3f4f6] text-[#6b7280]"
                    }`}>
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

        </div>

        {/* Thread list scroll content */}
        <div
          className="flex-1 overflow-y-auto"
          id="inbox_thread_list"
          onScroll={handleSidebarScroll}
        >
          {isInboxLoading ? (
            Array.from({ length: 6 }).map((_, idx) => (
              <div key={idx} className="px-3 py-2.5 flex items-center gap-2.5 animate-pulse border-b border-[#f0f2f5]">
                <div className="w-10 h-10 bg-slate-100 rounded-full shrink-0" />
                <div className="flex-1 flex flex-col gap-2 py-0.5">
                  <div className="flex justify-between items-center">
                    <div className="h-3 bg-slate-100 rounded w-24" />
                    <div className="h-2 bg-slate-50 rounded w-8" />
                  </div>
                  <div className="h-2.5 bg-slate-100 rounded w-40" />
                </div>
              </div>
            ))
          ) : (() => {
            const filteredCustomers = inboxCustomers.filter((c) => {
              const matchesSearch = c.name.toLowerCase().includes(filterInbox.toLowerCase());
              const matchesChannel = (activeChannel as string) === "all" || c.channel === activeChannel;
              return matchesSearch && matchesChannel;
            });
            return (
            <>
              {filteredCustomers.map((cust) => {
                  const isActive = activeCustomer?.id === cust.id && activeCustomer.channel === cust.channel && activeCustomer.accountId === cust.accountId;
                  return (
                    <div
                      key={`${cust.channel || ""}:${cust.accountId || ""}:${cust.id}`}
                      onClick={() => handleSelectCustomer(cust)}
                      className={`px-3 py-2.5 flex items-start gap-2.5 cursor-pointer transition-colors duration-150 text-left relative group border-b border-[#f0f2f5] ${isActive
                        ? "bg-[#e8f2fe]"
                        : "bg-white hover:bg-[#f5f7fa]"
                        }`}
                      id={`inbox_thread_${cust.id}`}
                    >
                      {/* Avatar with dynamic channel source badge */}
                      <div className="select-none relative shrink-0 mt-0.5">
                        {renderCustomerAvatar(cust, "h-10 w-10")}
                        {/* Channel source badge in bottom-right */}
                        {cust.channel === "facebook" ? (
                          <span className="absolute -bottom-0.5 -right-0.5 rounded-full border border-white bg-white">
                            <SocialPlatformIcon platform="facebook" className="h-3.5 w-3.5" />
                          </span>
                        ) : cust.channel === "zalo" ? (
                          <span className="absolute -bottom-0.5 -right-0.5 rounded-full border border-white bg-white">
                            <SocialPlatformIcon platform="zalo" className="h-3.5 w-3.5" />
                          </span>
                        ) : cust.channel === "tiktok" ? (
                          <span className="absolute -bottom-0.5 -right-0.5 rounded-full border border-white bg-white">
                            <SocialPlatformIcon platform="tiktok" className="h-3.5 w-3.5" />
                          </span>
                        ) : null}
                      </div>

                      <div className="flex-1 min-w-0">
                        <div className="flex justify-between items-baseline gap-2">
                          <span className={`text-[13.5px] leading-5 text-[#111827] truncate ${isActive ? "font-semibold" : "font-medium"}`}>{cust.name}</span>
                          <span className="text-[11px] text-[#8c96a6] shrink-0 tabular-nums">{cust.time}</span>
                        </div>

                        <p className="text-[12.5px] text-[#6b7280] truncate mt-0.5 leading-[1.35] select-none">{cust.lastMessage}</p>

                        <div className="flex flex-wrap items-center gap-1.5 mt-1">
                          <span className="text-[11px] leading-none text-[#8c96a6]">
                            {cust.channel === "zalo" ? "Zalo" : cust.channel === "tiktok" ? "TikTok" : "Facebook"}
                          </span>
                          {cust.tags.filter(tag => !["Khách Lạnh", "Khách Ấm", "Khách Nóng", "Đã Chốt Đơn", "Khách Up-sell", "Khách bán thêm", "Sắp chốt HD", "Đã gửi báo giá", "Mới tiếp cận"].includes(tag)).map((tag, tIdx) => {
                            return (
                              <span key={tIdx} className={`px-1.5 py-0.5 text-[11px] leading-none border rounded-[4px] ${tag === "Khách Ấm"
                                ? "bg-orange-50 text-orange-700 border-orange-200"
                                : tag === "Khách VIP"
                                  ? "bg-purple-50 text-purple-700 border-purple-200"
                                  : "bg-white text-[#4b5563] border-[#e5e7eb]"
                                }`}>
                                {tag}
                              </span>
                            );
                          })}
                        </div>
                      </div>

                      {cust.unreadCount > 0 && (
                        <span className="absolute right-3 bottom-2.5 min-w-[18px] h-[18px] px-1 bg-[#ef4444] text-white text-[10px] font-semibold rounded-full flex items-center justify-center">
                          {cust.unreadCount}
                        </span>
                      )}
                    </div>
                  );
                })}

              {filteredCustomers.length === 0 && (
                <div className="flex flex-col items-center gap-1 p-6 text-center text-xs text-[#6b7280]">
                  <HrEmptyIllustration kind={inboxCustomers.length > 0 && filterInbox.trim() ? "search" : "chat"} className="h-16 w-28" />
                  {inboxCustomers.length > 0 && filterInbox.trim()
                    ? "Không tìm thấy cuộc hội thoại phù hợp."
                    : "Chưa có cuộc hội thoại nào."}
                </div>
              )}
            </>
            );
          })()}
        </div>
      </div>}

      {/* M-Col: Active Conversation details */}
      <div className="relative flex h-full min-w-0 flex-1 flex-col justify-between overflow-hidden bg-[#f3f5f8]" id="chat_conversation_area"
        onPaste={directChat?.onPaste} onDragEnter={directChat?.onDragEnter} onDragOver={directChat?.onDragOver}
        onDragLeave={directChat?.onDragLeave} onDrop={directChat?.onDrop}>
        {directChat?.dropOverlay}
        {isInboxLoading ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-slate-400 bg-[#f3f5f8]">
            <div className="animate-spin rounded-full h-8 w-8 border-2 border-slate-200 border-t-[#0068ff] mb-3" />
            <h4 className="font-semibold text-[#4b5563] text-xs font-sans mb-1">Đang tải cuộc hội thoại...</h4>
            <p className="text-[11px] text-[#8c96a6] max-w-xs font-sans">Hệ thống đang đồng bộ dữ liệu tin nhắn từ trang của bạn.</p>
          </div>
        ) : !activeCustomer ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-slate-400 bg-[#f3f5f8]">
            <HrEmptyIllustration kind="chat" className="mb-2 h-24 w-40" />
            <h4 className="mb-1 text-sm font-medium text-[#111827]">Chưa chọn cuộc hội thoại</h4>
            <p className="max-w-xs text-pretty text-xs leading-normal text-[#6b7280]">Vui lòng chọn một cuộc trò chuyện từ danh sách bên trái để bắt đầu.</p>
          </div>
        ) : (
          <>
            {/* Active Customer Info Top Header */}
            <div className="px-4 py-2.5 border-b border-[#e5e7eb] bg-white flex items-center justify-between shrink-0" id="chat_header">
              <div className="flex items-center gap-3 text-left min-w-0">
                <span className="shrink-0 select-none">
                  {renderCustomerAvatar(activeCustomer, "h-10 w-10")}
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h4 className="font-semibold text-[#111827] text-[15px] leading-snug font-sans truncate">
                      {activeCustomer.name}
                    </h4>
                    {activeCustomer.isVip && (
                      <span className="px-1.5 py-0.5 bg-amber-500 text-white text-[10px] font-semibold rounded-[4px]">VIP</span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap mt-1">
                    {/* Lead status reflects data collection, not a sales stage. */}
                    {linkedLead ? (
                      <>
                        <span className="rounded-[5px] bg-[#eef0f3] px-2 py-0.5 text-[12px] leading-4 text-[#374151]">
                          Lead · {linkedLead.collectionStatus === "complete" ? "Đủ thông tin" : linkedLead.collectionStatus === "needs_human" ? "Chờ nhân viên" : "Đang thu thập"}
                        </span>
                        {linkedLead.customerTransfer?.completedAt ? <span className="rounded-[5px] bg-[#e8f2fe] px-2 py-0.5 text-[12px] leading-4 text-[#0068ff]">
                          Đã chuyển · {leadCustomerDestinationLabels[linkedLead.customerTransfer.destination]}
                        </span> : linkedLead.moduleSync && <span className="rounded-[5px] bg-[#e8f2fe] px-2 py-0.5 text-[12px] leading-4 text-[#0068ff]">
                          Đã chuyển vào {linkedLead.moduleSync.targetModule === "students" ? "Học viên" : linkedLead.moduleSync.targetModule === "healthcare" ? "Y tế" : "Lao động"}
                        </span>}
                      </>
                    ) : onCreateLeadFromChat && (
                      <button type="button" onClick={() => onCreateLeadFromChat(activeCustomer)}
                        className="rounded-[5px] bg-[#eef0f3] px-2 py-0.5 text-[12px] leading-4 font-normal text-[#374151] hover:bg-[#e5e7eb] focus-visible:outline-1 focus-visible:outline-primary">
                        <Plus aria-hidden="true" className="mr-1 inline size-3" />Tạo Lead
                      </button>
                    )}
                    <span className="rounded-[5px] bg-[#eef0f3] px-2 py-0.5 text-[12px] leading-4 text-[#4b5563] inline-flex items-center gap-1.5">
                      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${activeCustomer.channel === "zalo" ? "bg-[#0068ff]" : activeCustomer.channel === "tiktok" ? "bg-[#111827]" : "bg-[#1877f2]"}`} />
                      {directChat ? "Chat trực tiếp trong ERP" : activeCustomer.channel === "zalo" ? "Zalo" : activeCustomer.channel === "tiktok" ? "TikTok" : "Facebook"}
                    </span>
                  </div>
                </div>
              </div>

              {/* Header Actions: Collapsible config and channel badge */}
              <div className="flex items-center gap-2 shrink-0">
                {directChat?.headerActions}
                {/* Collapsible toggle button */}
                {(onOpenAiCareSettings || directChat) && <button type="button" onClick={() => {
                  if (onOpenAiCareSettings) onOpenAiCareSettings();
                  else if (directChat) setShowConfig((open) => !open);
                }}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-outline-variant bg-surface-container-lowest px-3 text-xs font-medium text-on-surface hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-primary">
                  <Sliders aria-hidden="true" className="size-4 text-primary" />
                  <span>{onOpenAiCareSettings ? "Cấu hình chatbot" : directChat && showConfig ? "Ẩn cấu hình chatbot" : "Cấu hình chatbot"}</span>
                </button>}

                {directChat && <span className="flex items-center gap-1.5 rounded-md border border-[#bfdbfe] bg-[#e8f2fe] px-2.5 py-1 font-sans text-[12px] font-medium text-[#0068ff]">Hội thoại nội bộ</span>}
              </div>
            </div>

            {/* Messages dialogue stream feed container */}
            <div className="flex-1 relative overflow-hidden flex flex-col justify-between bg-[#f3f5f8]">
              <div
                ref={chatStreamRef}
                onScroll={handleScroll}
                className="flex-1 overflow-y-auto px-5 py-4 space-y-3"
                id="chat_messages_stream"
                style={{ maxHeight: "calc(85vh - 200px)" }}
              >
                <div className="flex justify-center pb-1">
                  {chatPagination.hasMore ? (
                    <button
                      type="button"
                      onClick={handleLoadOlderMessages}
                      disabled={chatPagination.loadingMore}
                      className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1 text-[11.5px] font-medium transition-colors ${chatPagination.loadingMore
                        ? "cursor-wait bg-[#e5e7eb] text-[#9ca3af]"
                        : "bg-white border border-[#e5e7eb] text-[#374151] hover:bg-[#f9fafb]"
                        }`}
                    >
                      {chatPagination.loadingMore ? <Clock3 className="h-3.5 w-3.5 animate-spin" /> : <ChevronDown className="h-3.5 w-3.5 rotate-180" />}
                      <span>{chatPagination.loadingMore ? "Đang tải cuộc trò chuyện cũ..." : "Tải cuộc trò chuyện cũ hơn"}</span>
                    </button>
                  ) : (
                    <span className="py-0.5 text-[11px] font-normal text-[#9ca3af]">
                      Đang xem đoạn chat mới nhất
                    </span>
                  )}
                </div>

                {chatHistory.map((h, index) => {
                  const isMe = directChat ? h.sender === "user" : h.sender === "agent";
                  const isAI = h.sender === "ai";
                  const isRightAligned = isMe || (!directChat && isAI);
                  const isSystem = h.text.includes("[AI AUTOMATION]");
                  const attachments = h.attachments || [];
                  const primaryAttachment = attachments[0];
                  const visibleImages = attachments.filter((attachment) => attachment.url && ["image", "sticker"].includes(attachment.type));
                  const visibleVideos = attachments.filter((attachment) => attachment.url && attachment.type === "video");
                  const visibleFiles = attachments.filter((attachment) => attachment.url && attachment.type === "file");
                  const displayText = h.text || (attachments.length > 0 && visibleImages.length === 0 && visibleVideos.length === 0 && visibleFiles.length === 0
                    ? (primaryAttachment?.type === "sticker" ? "[Biểu tượng]" : "[Đính kèm]")
                    : "");

                  // Kiểm tra hiển thị phân cách ngày
                  const prevMsg = index > 0 ? chatHistory[index - 1] : null;
                  const showDateDivider = !prevMsg || new Date(h.timestamp).toDateString() !== new Date(prevMsg.timestamp).toDateString();

                  // Định dạng ngày hiển thị
                  let dateStr = "";
                  if (showDateDivider) {
                    const messageDate = new Date(h.timestamp);
                    const today = new Date();
                    const yesterday = new Date();
                    yesterday.setDate(today.getDate() - 1);

                    if (messageDate.toDateString() === today.toDateString()) {
                      dateStr = "Hôm nay";
                    } else if (messageDate.toDateString() === yesterday.toDateString()) {
                      dateStr = "Hôm qua";
                    } else {
                      dateStr = messageDate.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" });
                    }
                  }

                  return (
                    <React.Fragment key={h.id}>
                      {showDateDivider && (
                        <div className="flex items-center gap-3 my-4 px-2">
                          <div className="h-px flex-1 bg-[#e2e5ec]" />
                          <span className="bg-[#9ca5b4] text-white text-[11.5px] font-normal font-sans px-3.5 py-0.5 rounded-full shrink-0">
                            {dateStr}
                          </span>
                          <div className="h-px flex-1 bg-[#e2e5ec]" />
                        </div>
                      )}
                      <div
                        className={`group flex flex-col ${isRightAligned ? "items-end" : "items-start"} animate-fade-in-up`}
                      >
                        <div className={`flex items-center gap-2 max-w-[78%] relative ${isRightAligned ? "flex-row-reverse" : ""}`}>
                          {(!isRightAligned || isAI) && (
                            <div className="shrink-0 self-start select-none mt-0.5">
                              {isAI ? (
                                <span
                                  className="flex size-8 items-center justify-center rounded-full border border-primary/25 bg-primary/8 text-primary shadow-2xs"
                                  title="Chatbot"
                                >
                                  <Bot className="size-4.5" aria-hidden="true" />
                                </span>
                              ) : (
                                renderCustomerAvatar(activeCustomer, "h-8 w-8")
                              )}
                            </div>
                          )}

                          <div className={`px-3.5 py-2 rounded-[8px] relative transition-colors duration-150 ${h.isRecalled
                            ? "bg-surface border border-outline-variant text-on-surface-variant italic text-left font-sans text-[13px]"
                            : isMe
                              ? "bg-[#d6e8ff] text-[#111827] text-left font-sans text-[13.5px]"
                              : isSystem
                                ? "bg-[#ecfdf5] border border-[#bbf7d0] text-[#065f46] text-left font-sans text-[12.5px]"
                                : isAI
                                  ? "bg-surface-container-lowest border border-primary/40 text-on-surface text-left font-sans text-[13.5px] shadow-2xs"
                                  : "bg-white border border-[#eaedf2] text-[#111827] text-left font-sans text-[13.5px] shadow-[0_1px_1px_rgba(15,23,42,0.04)]"
                            }`}>
                            {isAI && isSystem && !h.isRecalled && (
                              <span className={`mb-1 flex items-center gap-1 font-sans text-[11px] font-medium ${isSystem ? "text-emerald-700" : "text-primary"
                                }`}>
                                Hệ thống AI tự động chốt sales
                              </span>
                            )}
                            {!h.isRecalled && h.replyTo && (
                              <div className="mb-1.5 rounded border-l-2 border-primary bg-white/70 px-2.5 py-1 text-xs">
                                <p className="font-semibold text-on-surface">{h.replyTo.senderLabel || "Tin nhắn"}</p>
                                <p className="line-clamp-2 text-on-surface-variant">{h.replyTo.text || "[Đính kèm]"}</p>
                              </div>
                            )}
                            {!h.isRecalled && visibleImages.map((attachment, imageIndex) => <button key={`${attachment.url}:${imageIndex}`} type="button"
                              aria-label={`Xem ảnh đính kèm ${imageIndex + 1}`} className="mb-1.5 block max-w-full rounded-lg focus-visible:outline-2 focus-visible:outline-primary"
                              onClick={() => setLightboxImage(attachment.url)}>
                              <img
                                src={attachment.url}
                                alt={attachment.type === "sticker" ? "Biểu tượng đính kèm" : `Ảnh đính kèm ${imageIndex + 1}`}
                                className="max-w-[220px] max-h-[220px] rounded-lg object-contain bg-white cursor-zoom-in hover:brightness-95 transition-all duration-150 border border-[#e5e7eb]"
                                loading="lazy"
                                referrerPolicy="no-referrer"
                              />
                            </button>)}
                            {!h.isRecalled && visibleVideos.map((attachment, videoIndex) => (
                              <video
                                key={`${attachment.url}:video:${videoIndex}`}
                                src={attachment.url}
                                controls
                                className="mb-1.5 max-h-56 max-w-60 rounded-lg border border-outline-variant bg-black"
                              />
                            ))}
                            {!h.isRecalled && visibleFiles.map((attachment, fileIndex) => (
                              <a
                                key={`${attachment.url}:file:${fileIndex}`}
                                href={attachment.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="mb-1.5 inline-flex max-w-full items-center gap-2 rounded-lg border border-outline-variant bg-surface-container-lowest px-3 py-1.5 text-xs font-medium text-on-surface hover:border-primary"
                              >
                                <Paperclip className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                                <span className="truncate">Tệp đính kèm {visibleFiles.length > 1 ? fileIndex + 1 : ""}</span>
                              </a>
                            ))}
                            {h.isRecalled ? (
                              <p className="leading-[1.45]">Tin nhắn đã được thu hồi</p>
                            ) : displayText ? (
                              <p className="leading-[1.45] whitespace-pre-wrap select-text">{displayText}</p>
                            ) : null}
                          </div>

                          {!directChat && !h.isRecalled && (
                            <div
                              className={`relative flex shrink-0 items-center gap-0.5 rounded-lg border border-outline-variant bg-surface-container-lowest px-1 py-0.5 shadow-sm transition-opacity ${
                                openMenuMsgId === h.id ? "opacity-100" : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"
                              }`}
                              onClick={(event) => event.stopPropagation()}
                            >
                              {onReplyToMessage && (
                                <button
                                  type="button"
                                  aria-label="Trả lời tin nhắn"
                                  title="Trả lời"
                                  onClick={() => {
                                    onReplyToMessage({
                                      id: h.id,
                                      messageId: h.providerMessageId || h.id,
                                      senderLabel: isMe ? "Bạn" : isAI ? "Chatbot" : activeCustomer.name,
                                      text: displayText || "[Đính kèm]",
                                    });
                                    setOpenMenuMsgId(null);
                                  }}
                                  className="flex size-7 cursor-pointer items-center justify-center rounded-md text-on-surface-variant hover:bg-surface hover:text-on-surface focus-visible:outline-2 focus-visible:outline-primary"
                                >
                                  <Quote className="size-3.5" aria-hidden="true" />
                                </button>
                              )}
                              <button
                                type="button"
                                aria-label="Tùy chọn tin nhắn"
                                aria-expanded={openMenuMsgId === h.id}
                                title="Thêm"
                                onClick={() => setOpenMenuMsgId((current) => (current === h.id ? null : h.id))}
                                className="flex size-7 cursor-pointer items-center justify-center rounded-md text-on-surface-variant hover:bg-surface hover:text-on-surface focus-visible:outline-2 focus-visible:outline-primary"
                              >
                                <MoreHorizontal className="size-3.5" aria-hidden="true" />
                              </button>

                              {openMenuMsgId === h.id && (
                                <div
                                  role="menu"
                                  className={`absolute top-full z-30 mt-1 min-w-44 rounded-lg border border-outline-variant bg-surface-container-lowest py-1 shadow-md ${isMe ? "right-0" : "left-0"}`}
                                >
                                  <button
                                    type="button"
                                    role="menuitem"
                                    onClick={async () => {
                                      try {
                                        await navigator.clipboard.writeText(displayText || "");
                                        toast.success("Đã sao chép tin nhắn.");
                                      } catch {
                                        toast.error("Không thể sao chép tin nhắn.");
                                      }
                                      setOpenMenuMsgId(null);
                                    }}
                                    className="flex w-full cursor-pointer items-center gap-2.5 px-3 py-2 text-left text-xs font-medium text-on-surface hover:bg-surface"
                                  >
                                    <Copy className="size-3.5 text-on-surface-variant" aria-hidden="true" />
                                    Copy tin nhắn
                                  </button>
                                  {(isMe || isAI) && onRecallMessage && (
                                    <button
                                      type="button"
                                      role="menuitem"
                                      onClick={() => {
                                        setOpenMenuMsgId(null);
                                        void onRecallMessage(h);
                                      }}
                                      className="flex w-full cursor-pointer items-center gap-2.5 px-3 py-2 text-left text-xs font-medium text-rose-600 hover:bg-rose-50"
                                    >
                                      <RotateCcw className="size-3.5" aria-hidden="true" />
                                      Thu hồi tin nhắn
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          )}
                        </div>

                        <span className={`text-[11px] text-[#8c96a6] mt-1 select-none font-sans tabular-nums ${isRightAligned ? (isAI ? "pr-10" : "pr-0.5") : "pl-10"}`}>
                          {isMe ? (directChat ? "Bạn • " : "Nhân viên • ") : isAI ? "Chatbot • " : ""}
                          {new Date(h.timestamp).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}
                        </span>
                      </div>
                    </React.Fragment>
                  );
                })}

                {/* Pulsing Loading active thinking response from AI */}
                {aiWaiting && (
                  <div className="flex items-start gap-2 animate-pulse" id="ai_thinking_marker">
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-full border border-primary/25 bg-primary/8 text-primary shadow-2xs">
                      <Bot className="size-4.5" aria-hidden="true" />
                    </span>
                    <div className="px-3.5 py-2.5 bg-white border border-[#e5e7eb] rounded-[10px] text-left">
                      <span className="text-[11px] font-sans block text-[#6b7280] font-medium mb-1">Chatbot Page đang soạn câu trả lời...</span>
                      <div className="flex gap-1.5 justify-center py-1">
                        <span className="w-1.5 h-1.5 bg-[#0068ff] rounded-full animate-bounce" style={{ animationDelay: "0s" }} />
                        <span className="w-1.5 h-1.5 bg-[#60a5fa] rounded-full animate-bounce" style={{ animationDelay: "0.2s" }} />
                        <span className="w-1.5 h-1.5 bg-[#93c5fd] rounded-full animate-bounce" style={{ animationDelay: "0.4s" }} />
                      </div>
                    </div>
                  </div>
                )}

                <div ref={chatBottomRef} />
              </div>

              {/* Floating scroll to bottom button */}
              {showScrollBottom && (
                <button
                  type="button"
                  onClick={() => chatBottomRef.current?.scrollIntoView({ behavior: "smooth" })}
                  className="absolute bottom-4 right-5 bg-white border border-[#e5e7eb] text-[#374151] hover:text-[#0068ff] hover:border-[#bfdbfe] px-3 py-1.5 rounded-full shadow-md transition-colors z-20 flex items-center gap-1.5 text-[12px] font-medium"
                >
                  <ChevronDown className="h-3.5 w-3.5 text-[#0068ff]" />
                  <span>Cuộn xuống dưới</span>
                </button>
              )}
            </div>

            {/* Inline warning banner if AI auto-reply is paused */}
            {onResumeAI && aiConfig.enabled && aiCountdownText && (
              <div className="mx-4 mb-2 px-3.5 py-2 bg-[#e8f2fe] border border-[#bfdbfe] rounded-lg flex items-center justify-between shrink-0">
                <div className="flex items-center gap-2 text-[#1e3a8a]">
                  <span className="relative flex h-2 w-2">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#0068ff] opacity-75"></span>
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-[#0068ff]"></span>
                  </span>
                  <span className="flex items-center gap-1.5 text-[12px] font-normal font-sans">
                    <Bot className="size-3.5 shrink-0" aria-hidden="true" />Chatbot đang tạm dừng phản hồi để bạn chat (tự động bật lại sau <strong>{aiCountdownText}</strong>)
                  </span>
                </div>
                {onResumeAI && (
                  <button
                    type="button"
                    onClick={() => onResumeAI(activeCustomer.id, activeCustomer.channel || "facebook")}
                    className="text-[12px] font-medium text-[#0068ff] hover:underline transition-colors cursor-pointer"
                  >
                    Bật lại AI ngay
                  </button>
                )}
              </div>
            )}

            {/* Chat Send Input Box area */}
            <form onSubmit={handleSendChatMessage} className="border-t border-[#e5e7eb] bg-white shrink-0" id="chat_input_section">
              {!directChat && onAddAttachments && (
                <div className="flex items-center gap-1 border-b border-[#e5e7eb] px-3 py-1.5">
                  <input
                    ref={imageInputRef}
                    type="file"
                    accept="image/*"
                    multiple
                    className="hidden"
                    onChange={(event) => {
                      if (event.target.files?.length) onAddAttachments(event.target.files, "image");
                      event.target.value = "";
                    }}
                  />
                  <input
                    ref={videoInputRef}
                    type="file"
                    accept="video/*"
                    multiple
                    className="hidden"
                    onChange={(event) => {
                      if (event.target.files?.length) onAddAttachments(event.target.files, "video");
                      event.target.value = "";
                    }}
                  />
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    className="hidden"
                    onChange={(event) => {
                      if (event.target.files?.length) onAddAttachments(event.target.files, "file");
                      event.target.value = "";
                    }}
                  />
                  <button
                    type="button"
                    aria-label="Gửi ảnh"
                    title="Gửi ảnh (có thể chọn nhiều)"
                    disabled={aiWaiting || sendingAttachments}
                    onClick={() => imageInputRef.current?.click()}
                    className="flex size-8 cursor-pointer items-center justify-center rounded-md text-[#475569] transition-colors hover:bg-[#f1f5f9] hover:text-[#111827] focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <ImageIcon className="size-[18px]" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label="Gửi video"
                    title="Gửi video (có thể chọn nhiều)"
                    disabled={aiWaiting || sendingAttachments}
                    onClick={() => videoInputRef.current?.click()}
                    className="flex size-8 cursor-pointer items-center justify-center rounded-md text-[#475569] transition-colors hover:bg-[#f1f5f9] hover:text-[#111827] focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <SquarePlay className="size-[18px]" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label="Gửi tệp"
                    title="Gửi tệp (có thể chọn nhiều)"
                    disabled={aiWaiting || sendingAttachments}
                    onClick={() => fileInputRef.current?.click()}
                    className="flex size-8 cursor-pointer items-center justify-center rounded-md text-[#475569] transition-colors hover:bg-[#f1f5f9] hover:text-[#111827] focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <Paperclip className="size-[18px]" aria-hidden="true" />
                  </button>
                </div>
              )}

              <div className="px-4 pt-2.5 pb-3.5">
                {directChat?.status}
                {directChat?.composer}
                {!directChat && replyingTo && (
                  <div className="mb-2.5 flex items-start justify-between gap-2 rounded-lg border-l-2 border-primary bg-surface px-3 py-2 text-xs">
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-1.5 font-semibold text-on-surface">
                        <Quote className="size-3 shrink-0 text-primary" aria-hidden="true" />
                        <span>Trả lời {replyingTo.senderLabel}</span>
                      </p>
                      <p className="mt-0.5 truncate text-on-surface-variant">{replyingTo.text}</p>
                    </div>
                    {onCancelReply && (
                      <button
                        type="button"
                        aria-label="Hủy trả lời"
                        onClick={onCancelReply}
                        className="flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-full text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface"
                      >
                        <X className="size-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                )}
                {!directChat && pendingAttachments.length > 0 && (
                  <div className="mb-2.5 flex flex-wrap gap-2">
                    {pendingAttachments.map((item) => (
                      item.kind === "image" && item.previewUrl ? (
                        <div key={item.id} className="relative size-14 shrink-0 overflow-hidden rounded-lg border border-outline-variant bg-surface">
                          <img src={item.previewUrl} alt={item.file.name} className="size-full object-cover" />
                          {onRemoveAttachment && (
                            <button
                              type="button"
                              aria-label={`Xóa ${item.file.name}`}
                              disabled={sendingAttachments}
                              onClick={() => onRemoveAttachment(item.id)}
                              className="absolute top-0.5 right-0.5 flex size-5 cursor-pointer items-center justify-center rounded-full bg-on-surface/75 text-white hover:bg-on-surface disabled:opacity-50"
                            >
                              <X className="size-3" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      ) : (
                        <div key={item.id} className="flex max-w-56 items-center gap-2 rounded-lg border border-outline-variant bg-surface px-2.5 py-1.5 text-xs text-on-surface">
                          {item.kind === "video"
                            ? <SquarePlay className="size-4 shrink-0 text-primary" aria-hidden="true" />
                            : <Paperclip className="size-4 shrink-0 text-primary" aria-hidden="true" />}
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-medium">{item.file.name}</p>
                            <p className="tabular-nums text-on-surface-variant">{formatAttachmentBytes(item.file.size)}</p>
                          </div>
                          {onRemoveAttachment && (
                            <button
                              type="button"
                              aria-label={`Xóa ${item.file.name}`}
                              disabled={sendingAttachments}
                              onClick={() => onRemoveAttachment(item.id)}
                              className="flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-full text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface disabled:opacity-50"
                            >
                              <X className="size-3.5" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      )
                    ))}
                  </div>
                )}
                {isFacebookReplyWindowExpired && (
                  <div className="mb-2.5 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] font-normal text-amber-900">
                    <Clock3 className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>
                      Theo lịch sử hiện có, đã quá 24 giờ kể từ tin nhắn gần nhất của khách. Facebook có thể từ chối phản hồi; hệ thống sẽ kiểm tra lại khi gửi và hướng dẫn bạn nếu cần khách nhắn lại.
                    </span>
                  </div>
                )}
                <div className="flex items-center gap-2 min-h-[44px]">
                  <input
                    type="text"
                    aria-label={directChat ? "Tin nhắn của khách" : "Nội dung phản hồi"}
                    placeholder={directChat ? "Nhắn với chatbot như khách hàng…" : `Gửi phản hồi cho ${activeCustomer.name}...`}
                    className="flex-1 text-left px-1 py-2 border-0 bg-transparent text-[14px] text-[#111827] placeholder:text-[#9ca3af] outline-none font-sans"
                    value={typeMessage}
                    onChange={(e) => setTypeMessage(e.target.value)}
                    disabled={aiWaiting || sendingAttachments}
                  />
                  <button
                    type="submit"
                    aria-label="Gửi tin nhắn"
                    disabled={aiWaiting || sendingAttachments || (!typeMessage.trim() && !directChat?.hasAttachment && pendingAttachments.length === 0)}
                    className={`size-9 rounded-lg transition-colors flex items-center justify-center shrink-0 ${aiWaiting || sendingAttachments || (!typeMessage.trim() && !directChat?.hasAttachment && pendingAttachments.length === 0)
                      ? "bg-transparent text-[#cbd5e1] cursor-not-allowed"
                      : "bg-[#0068ff] hover:bg-[#0057d9] text-white cursor-pointer"
                      }`}
                  >
                    {sendingAttachments ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Send className="size-4" aria-hidden="true" />}
                  </button>
                </div>
              </div>
            </form>
          </>
        )}
      </div>

      {directChat && showConfig && !onOpenAiCareSettings && <AiAssistantConfigPanel
        scopeLabel={directChat.configScopeLabel}
        onClose={() => setShowConfig(false)}
        localConfig={localConfig}
        setLocalConfig={updateLocalConfig}
        savingConfig={savingConfig}
        handleSaveConfig={handleSaveConfig}
        driveLink={driveLink}
        setDriveLink={setDriveLink}
        syncingDrive={syncingDrive}
        handleSyncDrive={handleSyncDrive}
        clearingKnowledge={clearingKnowledge}
        handleClearKnowledge={handleClearKnowledge}
        knowledgeHealth={knowledgeHealth}
        loadingAIHealth={loadingAIHealth}
        refreshAIHealth={refreshAIHealth}
        testQuestion={testQuestion}
        setTestQuestion={setTestQuestion}
        testImages={testImages}
        readingTestImages={readingTestImages}
        handleAddTestImages={handleAddTestImages}
        handleRemoveTestImage={index => setTestImages(images => images.filter((_, imageIndex) => imageIndex !== index))}
        testReply={testReply}
        testingAI={testingAI}
        handleTestAIReply={handleTestAIReply}
        aiReplyLogs={aiReplyLogs}
        handleFeedback={handleFeedback}
        handleApplyToAll={handleApplyToAllPages}
        uploadingDoc={uploadingDoc}
        handleUploadLocalDoc={handleUploadLocalDoc}
        uploadingScenarioFile={uploadingScenarioFile}
        handleUploadCustomerServiceScript={handleUploadCustomerServiceScript}
        handleClearCustomerServiceScenario={handleClearCustomerServiceScenario}
      />}

      {/* Premium Lightbox Modal */}
      {lightboxImage && (
        <div
          className="fixed inset-0 bg-slate-950/85 backdrop-blur-md flex items-center justify-center z-[9999] animate-fade-in"
          onClick={() => setLightboxImage(null)}
        >
          <button
            type="button"
            className="absolute top-6 right-6 text-white/70 hover:text-white bg-white/10 hover:bg-white/20 px-4 py-2 rounded-full transition-all text-xs font-bold font-sans"
            onClick={() => setLightboxImage(null)}
          >
            Đóng [ESC]
          </button>
          <img
            src={lightboxImage}
            alt="Fullsize attachment"
            className="max-w-[90vw] max-h-[85vh] object-contain rounded-2xl shadow-2xl border border-white/10 animate-scale-in"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}

    </div>
  );
};
