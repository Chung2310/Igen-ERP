import { uploadPendingAttachments } from "../components/chat/uploadPendingAttachments";
import { getChatUploadErrorMessage } from "../utils/chatUploadError";
import React, { useState, useEffect, useMemo, useRef } from "react";

import {
  Search,
  Plus,
  Volume2,
  VolumeX,
  ChevronDown,
  Send,
  Image as ImageIcon,
  File as FileIcon,
  X,
  Users,
  Settings,
  MoreVertical,
  LogOut,
  Trash2,
  Paperclip,
  Check,
  CheckCheck,
  Loader2,
  ChevronRight,
  ChevronLeft,
  Info,
  Camera,
  Crown,
  ShieldCheck,
  Edit3,
  Save,
  Pin,
  Copy,
  CornerUpLeft,
  Share2,
  Smile,
  Mic,
  StopCircle,
  Video,
  AlertCircle,
  Upload,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useChatUnread } from "../context/ChatUnreadContext";
import { authService } from "../services/authService";
import { socketService } from "../services/socketService";
import {
  internalChatService,
  ChatRoom,
  ChatMessage,
  ChatAttachment,
} from "../services/internalChatService";
import { UserProfile } from "../types";
import { LinkPreviewCard } from "../components/chat/LinkPreviewCard";
import { AppleEmojiImg, isEmojiOnlyText, renderTextWithAppleEmojis } from "../components/chat/AppleEmojiImg";
import { NewConversationModal } from "../components/chat/NewConversationModal";
import { toPreviewResourceItem } from "../components/chat/chatAttachmentPreview";
import {
  ChatAttachIcon,
  ChatCheckIcon,
  ChatDoubleCheckIcon,
  ChatEmojiCategoryIcon,
  ChatEmojiIcon,
  ChatForwardIcon,
  ChatLikeOutlineIcon,
  ChatMicIcon,
  ChatMoreIcon,
  ChatNewRoomIcon,
  ChatPinIcon,
  ChatPlayIcon,
  ChatQuoteIcon,
  ChatSearchIcon,
  ChatSendIcon,
  ChatSidePanelIcon,
  ChatSoundOffIcon,
  ChatSoundOnIcon,
  ChatVideoIcon,
} from "../components/chat/ChatStyleIcons";
import { ErpModal } from "../components/common/ErpModal";
import { FilePreviewModal } from "../components/resource/FilePreviewModal";
import { formatBytes, getFileIcon } from "../components/resource/resourceHelpers";
import { ChatBrandMark, ChatCloudArtwork, ChatEmptyIllustration, ChatWelcomeArtwork } from "../components/chat/ChatIllustrations";
import "./chat-tab.css";
import { EMOJI_CATEGORIES, QUICK_REACTIONS } from "../components/chat/chatData";
import { CHAT_SOUND_MUTED_KEY, playChatNotificationSound } from "../components/chat/chatSound";
import { formatChatLongDate, formatChatShortDate, formatChatTime, isSameChatDay } from "../components/chat/chatDateTime";
import { toast } from "./Toast";
import { getApiErrorMessage } from "../utils/errorMessage";


type OutboxEntry = { message: ChatMessage; error?: string };
const FAILED_OUTBOX_STORAGE_PREFIX = "igen_chat_failed_outbox:";

function readStoredFailedOutbox(storageKey: string): Record<string, OutboxEntry> {
  if (!storageKey) return {};
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const restored: Record<string, OutboxEntry> = {};
    for (const [id, entry] of Object.entries(parsed as Record<string, unknown>)) {
      if (!entry || typeof entry !== "object") continue;
      const candidate = entry as Partial<OutboxEntry>;
      if (!candidate.message || typeof candidate.error !== "string" || !candidate.error) continue;
      const attachments = Array.isArray(candidate.message.attachments)
        ? candidate.message.attachments.map((att) => ({
            ...att,
            url: typeof att.url === "string" && !att.url.startsWith("blob:") ? att.url : "",
          }))
        : [];
      restored[id] = {
        message: { ...candidate.message, attachments },
        error: candidate.error,
      };
    }
    return restored;
  } catch {
    return {};
  }
}

export default function ChatTab() {
  const { userProfile } = useAuth();
  const { markRoomRead } = useChatUnread();
  const currentUserId = userProfile?.uid || "";
  const companyCode = userProfile?.companyCode || "SYSTEM";
  const failedOutboxStorageKey = currentUserId ? `${FAILED_OUTBOX_STORAGE_PREFIX}${currentUserId}` : "";

  // State
  const [rooms, setRooms] = useState<ChatRoom[]>([]);
  const [activeRoom, setActiveRoom] = useState<ChatRoom | null>(null);
  const [serverMessages, setMessages] = useState<ChatMessage[]>([]);
  const [outbox, setOutbox] = useState<Record<string, OutboxEntry>>(() => readStoredFailedOutbox(failedOutboxStorageKey));
  const hydratedOutboxKeyRef = useRef<string>(failedOutboxStorageKey);
  const localFiles = useRef(new Map<string, File>());
  const uploadedFiles = useRef(new Map<string, ChatAttachment>());

  useEffect(() => {
    if (!failedOutboxStorageKey || hydratedOutboxKeyRef.current === failedOutboxStorageKey) return;
    hydratedOutboxKeyRef.current = failedOutboxStorageKey;
    const restored = readStoredFailedOutbox(failedOutboxStorageKey);
    if (Object.keys(restored).length > 0) {
      setOutbox((prev) => ({ ...restored, ...prev }));
    }
  }, [failedOutboxStorageKey]);

  useEffect(() => {
    if (!failedOutboxStorageKey || hydratedOutboxKeyRef.current !== failedOutboxStorageKey) return;
    const failedEntries: Record<string, OutboxEntry> = {};
    for (const [id, entry] of Object.entries(outbox)) {
      if (!entry.error) continue;
      failedEntries[id] = {
        message: {
          ...entry.message,
          attachments: (entry.message.attachments || []).map((att) => ({
            ...att,
            url: att.url.startsWith("blob:") ? "" : att.url,
          })),
        },
        error: entry.error,
      };
    }
    try {
      if (Object.keys(failedEntries).length === 0) {
        localStorage.removeItem(failedOutboxStorageKey);
      } else {
        localStorage.setItem(failedOutboxStorageKey, JSON.stringify(failedEntries));
      }
    } catch {
      // ignore storage quota errors
    }
  }, [outbox, failedOutboxStorageKey]);
  const activeRoomIdRef = useRef(activeRoom?._id);
  activeRoomIdRef.current = activeRoom?._id;
  const messages = useMemo(() => [...serverMessages.filter(message => !outbox[message._id]), ...Object.values(outbox)
    .filter(item => item.message.roomId === activeRoom?._id)
    .map(item => item.message)].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)), [serverMessages, outbox, activeRoom?._id]);
  const [companyUsers, setCompanyUsers] = useState<UserProfile[]>([]);
  const [loadingRooms, setLoadingRooms] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);

  // Pagination State
  const [hasMoreMessages, setHasMoreMessages] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const [isNearBottom, setIsNearBottom] = useState(true);
  const [newMsgCount, setNewMsgCount] = useState(0);
  const isNearBottomRef = useRef(true);
  const [jumpingToMessage, setJumpingToMessage] = useState(false);
  const messagesRef = useRef<ChatMessage[]>([]);
  const hasMoreMessagesRef = useRef(true);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);
  useEffect(() => {
    hasMoreMessagesRef.current = hasMoreMessages;
  }, [hasMoreMessages]);

  // Lightbox Preview State
  const [previewAttachment, setPreviewAttachment] = useState<ChatAttachment | null>(null);

  // Search & Filters
  const [searchQuery, setSearchQuery] = useState("");
  const [showUserResults, setShowUserResults] = useState(false);

  // Message Composer
  const [messageInput, setMessageInput] = useState("");
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const dragDepthRef = useRef(0);


  // Sticker Picker
  const [showStickerPicker, setShowStickerPicker] = useState(false);
  const [activeEmojiCategoryTab, setActiveEmojiCategoryTab] = useState(0);

  // Voice Recording
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [uploadingAudio, setUploadingAudio] = useState(false);
  const [pendingVoiceUploads, setPendingVoiceUploads] = useState<Array<{ id: string; roomId: string; previewUrl: string }>>([]);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const audioMimeTypeRef = useRef<string | undefined>(undefined);
  const recordingTimerRef = useRef<NodeJS.Timeout | null>(null);

  // Video Recording
  const [isVideoRecording, setIsVideoRecording] = useState(false);
  const [videoSeconds, setVideoSeconds] = useState(0);
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const videoRecorderRef = useRef<MediaRecorder | null>(null);
  const videoChunksRef = useRef<Blob[]>([]);
  const videoStreamRef = useRef<MediaStream | null>(null);
  const videoTimerRef = useRef<NodeJS.Timeout | null>(null);

  // Typing status
  const [typingUsers, setTypingUsers] = useState<{ [roomId: string]: string[] }>({});
  const typingTimeoutRef = useRef<{ [roomId: string]: NodeJS.Timeout }>({});
  const isTypingSentRef = useRef(false);

  // Modals / Dropdowns / Sidebars
  const [showCreateGroupModal, setShowCreateGroupModal] = useState(false);
  const [showRoomDetails, setShowRoomDetails] = useState(false);
  const [showAddMemberModal, setShowAddMemberModal] = useState(false);
  const [membersToAdd, setMembersToAdd] = useState<string[]>([]);

  // Group Settings State
  const [showGroupSettings, setShowGroupSettings] = useState(false);
  const [editingGroupName, setEditingGroupName] = useState("");
  const [savingGroupSettings, setSavingGroupSettings] = useState(false);
  const groupAvatarUploadRef = useRef<HTMLInputElement>(null);

  // New Features State
  const [replyingMessage, setReplyingMessage] = useState<ChatMessage | null>(null);
  const [sharingMessage, setSharingMessage] = useState<ChatMessage | null>(null);
  const [reactionPickerFor, setReactionPickerFor] = useState<string | null>(null);
  const [moreMenuFor, setMoreMenuFor] = useState<string | null>(null);
  const [editingMessage, setEditingMessage] = useState<ChatMessage | null>(null);
  const [sharingRoomId, setSharingRoomId] = useState<string | null>(null);
  const [soundMuted, setSoundMuted] = useState<boolean>(() => localStorage.getItem(CHAT_SOUND_MUTED_KEY) === "1");
  const [mention, setMention] = useState<{ query: string; start: number } | null>(null);
  const draftsRef = useRef<Record<string, string>>({});

  // Custom Confirmation Modal State & Helper
  const [confirmModal, setConfirmModal] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    onConfirm: () => void;
    confirmText?: string;
    cancelText?: string;
    isDanger?: boolean;
  }>({
    isOpen: false,
    title: "",
    message: "",
    onConfirm: () => {},
  });

  const showConfirm = (options: {
    title: string;
    message: string;
    onConfirm: () => void;
    confirmText?: string;
    cancelText?: string;
    isDanger?: boolean;
  }) => {
    setConfirmModal({
      ...options,
      isOpen: true,
    });
  };

  // Ứng viên @mention (chỉ trong nhóm, loại trừ chính mình)
  const mentionCandidates = React.useMemo(() => {
    if (!mention || !activeRoom || !activeRoom.isGroup) return [] as any[];
    const q = mention.query.toLowerCase();
    const members = activeRoom.members
      .map((m: any) => m.userId)
      .filter((u: any) => u && String(u._id) !== currentUserId && u.uid !== currentUserId && (u.displayName || "").toLowerCase().includes(q));

    const showAllOption = "all".includes(q) || "tất cả".includes(q) || "tat ca".includes(q) || q === "";
    if (showAllOption) {
      const allCandidate = {
        _id: "all",
        displayName: "all",
        photoURL: "",
        isSpecialAll: true
      };
      return [allCandidate, ...members].slice(0, 6);
    }
    return members.slice(0, 6);
  }, [mention, activeRoom, currentUserId]);

  // Regex nhận diện "@Tên thành viên" để tô sáng trong tin nhắn
  const mentionRegex = React.useMemo(() => {
    if (!activeRoom) return null;
    const names = activeRoom.members
      .map((m: any) => m.userId?.displayName)
      .filter(Boolean)
      .map((n: string) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));

    if (activeRoom.isGroup) {
      names.push("all", "Tất cả", "tất cả");
    }

    names.sort((a: string, b: string) => b.length - a.length);
    if (names.length === 0) return null;
    return new RegExp("@(" + names.join("|") + ")", "gi");
  }, [activeRoom]);

  // Tô sáng các @mention thành viên trong một đoạn văn bản (không chứa URL)
  const renderTextWithMentions = (text: string, onDark: boolean): React.ReactNode => {
    if (!mentionRegex) return text;
    const myName = userProfile?.displayName;
    const nodes: React.ReactNode[] = [];
    let last = 0;
    let m: RegExpExecArray | null;
    mentionRegex.lastIndex = 0;
    while ((m = mentionRegex.exec(text)) !== null) {
      if (m.index > last) nodes.push(text.slice(last, m.index));
      const isMentionAll = ["all", "tất cả"].includes(m[1].toLowerCase());
      const cls =
        m[1] === myName || isMentionAll
          ? "bg-amber-300/80 text-amber-950 font-bold"
          : onDark
            ? "bg-white/25 text-white"
            : "bg-indigo-100 text-indigo-700";
      nodes.push(
        <span key={`mt-${m.index}`} className={`rounded px-1 font-semibold ${cls}`}>
          {m[0]}
        </span>
      );
      last = m.index + m[0].length;
      if (m.index === mentionRegex.lastIndex) mentionRegex.lastIndex++;
    }
    if (last < text.length) nodes.push(text.slice(last));
    return nodes;
  };

  // Render nội dung tin nhắn: biến URL thành link bấm được + tô sáng @mention
  const renderMessageContent = (content: string, onDark: boolean): React.ReactNode => {
    const urlRe = /(https?:\/\/[^\s]+)/g;
    const parts = content.split(urlRe);
    return parts.map((part, idx) => {
      if (/^https?:\/\//.test(part)) {
        // Tách dấu câu bám cuối URL để không nuốt vào link
        const match = part.match(/^(.*?)([.,;:!?)\]}"']*)$/);
        const url = match ? match[1] : part;
        const trailing = match ? match[2] : "";
        return (
          <React.Fragment key={`u-${idx}`}>
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              className={`underline break-all hover:opacity-80 ${onDark ? "text-white font-medium" : "text-indigo-600"}`}
            >
              {url}
            </a>
            {trailing}
          </React.Fragment>
        );
      }
      return <React.Fragment key={`t-${idx}`}>{renderTextWithMentions(part, onDark)}</React.Fragment>;
    });
  };
  const [currentPinnedIndex, setCurrentPinnedIndex] = useState(0);

  // Zalo-like Search States & Handlers
  const [showSearchPanel, setShowSearchPanel] = useState(false);
  const [searchMessageQuery, setSearchMessageQuery] = useState("");
  const [searchMessageType, setSearchMessageType] = useState<"text" | "link" | "file" | "media" | "all">("all");
  const [searchMessageResults, setSearchMessageResults] = useState<ChatMessage[]>([]);
  const [searchingMessages, setSearchingMessages] = useState(false);

  // Trigger search when query or type changes
  useEffect(() => {
    if (!activeRoom || !showSearchPanel) return;

    const delayDebounceFn = setTimeout(() => {
      performMessageSearch();
    }, 300);

    return () => clearTimeout(delayDebounceFn);
  }, [searchMessageQuery, searchMessageType, activeRoom?._id, showSearchPanel]);

  const performMessageSearch = async () => {
    if (!activeRoom) return;
    try {
      setSearchingMessages(true);
      const results = await internalChatService.searchMessages(
        activeRoom._id,
        searchMessageQuery,
        searchMessageType
      );
      setSearchMessageResults(results);
    } catch (error: any) {
      console.error("Lỗi tìm kiếm tin nhắn:", error);
    } finally {
      setSearchingMessages(false);
    }
  };

  const scrollToMessage = (msgId: string) => {
    const el = document.getElementById(`msg-${msgId}`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.classList.add("bg-indigo-100/40", "ring-4", "ring-indigo-500/20", "transition-all", "duration-500");
      setTimeout(() => {
        el.classList.remove("bg-indigo-100/40", "ring-4", "ring-indigo-500/20");
      }, 2000);
    } else {
      toast.info("Tin nhắn chưa được tải ở khung chat chính. Bạn có thể xem nhanh nội dung ở bảng bên cạnh.");
    }
  };

  // Nhảy tới tin nhắn — tự tải thêm tin cũ (phân trang) nếu tin chưa nằm trong danh sách đã tải
  const jumpToMessage = async (msgId: string) => {
    if (document.getElementById(`msg-${msgId}`)) {
      scrollToMessage(msgId);
      return;
    }
    if (!activeRoom || jumpingToMessage) return;

    setJumpingToMessage(true);
    try {
      let found = messagesRef.current.some((m) => m._id === msgId);
      let attempts = 0;
      while (!found && hasMoreMessagesRef.current && attempts < 15) {
        attempts++;
        const oldest = messagesRef.current[0];
        if (!oldest) break;
        const older = await internalChatService.getMessages(activeRoom._id, 30, oldest.createdAt);
        if (older.length < 30) {
          hasMoreMessagesRef.current = false;
          setHasMoreMessages(false);
        }
        if (older.length === 0) break;
        const merged = [...[...older].reverse(), ...messagesRef.current];
        messagesRef.current = merged;
        setMessages(merged);
        found = merged.some((m) => m._id === msgId);
      }

      // Chờ DOM render rồi cuộn tới
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(null))));
      if (document.getElementById(`msg-${msgId}`)) {
        scrollToMessage(msgId);
      } else {
        toast.info("Không tìm thấy tin nhắn trong lịch sử trò chuyện.");
      }
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Đã xảy ra lỗi khi tải tin nhắn trong lịch sử trò chuyện."));
    } finally {
      setJumpingToMessage(false);
    }
  };


  // Refs
  const messageEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const fileUploadAbortControllersRef = useRef<Map<string, AbortController>>(new Map());
  const messageInputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    return () => {
      for (const controller of fileUploadAbortControllersRef.current.values()) controller.abort();
      fileUploadAbortControllersRef.current.clear();
      for (const url of localFiles.current.keys()) URL.revokeObjectURL(url);
    };
  }, []);

  // Tự động co giãn chiều cao ô nhập theo nội dung (tối đa ~6 dòng)
  useEffect(() => {
    const el = messageInputRef.current;
    if (el) {
      el.style.height = "auto";
      el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
    }
  }, [messageInput]);

  // Fetch Rooms & Users on Mount
  useEffect(() => {
    fetchRooms();
    fetchCompanyUsers();
  }, [companyCode]);

  // Socket event listeners
  useEffect(() => {
    if (!socketService.isConnected()) return;

    // Listen for new messages
    const unsubscribeNewMsg = socketService.on(
      "internal_new_message",
      (data: { roomId: string; message: ChatMessage; roomUpdate: ChatRoom }) => {
        if (data.roomUpdate?.isChatbot) return;
        const msgSenderId =
          data.message.senderId && typeof data.message.senderId === "object"
            ? data.message.senderId._id
            : data.message.senderId;
        const isMyMessage = msgSenderId === currentUserId;
        const isActiveRoom = !!activeRoom && activeRoom._id === data.roomId;

        // Cập nhật danh sách phòng ngay lập tức (đẩy phòng vừa có tin nhắn lên đầu + đếm chưa đọc)
        setRooms((prevRooms) => {
          const existing = prevRooms.find((r) => r._id === data.roomId);
          const filtered = prevRooms.filter((r) => r._id !== data.roomId);
          const prevUnread = existing?.unreadCount || 0;
          const unreadCount = isActiveRoom || isMyMessage ? 0 : prevUnread + 1;
          const nextRoom = { ...data.roomUpdate, unreadCount };
          return sortRoomsList([nextRoom, ...filtered]);
        });

        // Phát âm báo khi tin nhắn của người khác đến (phòng khác đang mở hoặc tab ẩn)
        if (!isMyMessage && (!isActiveRoom || document.hidden) && localStorage.getItem(CHAT_SOUND_MUTED_KEY) !== "1") {
          playChatNotificationSound();
        }

        // Nếu là phòng đang mở, thêm tin nhắn vào màn hình
        if (activeRoom && activeRoom._id === data.roomId) {
          setMessages((prevMsgs) => {
            // Tránh trùng lặp tin nhắn
            if (prevMsgs.some((m) => m._id === data.message._id)) return prevMsgs;

            // Nếu tin nhắn là của chính mình gửi, thử tìm xem có tin nhắn tạm (temp-) nào trong danh sách không
            const msgSenderId = data.message.senderId && typeof data.message.senderId === "object"
              ? data.message.senderId._id
              : data.message.senderId;
            const isMyMessage = msgSenderId === currentUserId;

            if (isMyMessage) {
              const hasTemp = prevMsgs.some((m) => m._id.startsWith("temp-"));
              if (hasTemp) {
                // Thay thế tin nhắn tạm đầu tiên bằng tin nhắn thực tế từ socket
                let swapped = false;
                return prevMsgs.map((m) => {
                  if (!swapped && m._id.startsWith("temp-")) {
                    swapped = true;
                    return data.message;
                  }
                  return m;
                });
              }
            }

            return [...prevMsgs, data.message];
          });
          // Đánh dấu đã đọc trên server
          internalChatService.markAsRead(data.roomId);
          markRoomRead(data.roomId);
          // Chỉ tự cuộn nếu là tin của mình hoặc đang ở gần đáy; nếu không → tăng đếm tin mới
          if (isMyMessage || isNearBottomRef.current) {
            scrollToBottom("smooth");
          } else {
            setNewMsgCount((c) => c + 1);
          }
        }
      }
    );

    // Listen for room updates (e.g. group name, avatar, member changes)
    const unsubscribeRoomUpdate = socketService.on("internal_room_updated", (updatedRoom: ChatRoom) => {
      if (updatedRoom.isChatbot) return;
      setRooms((prevRooms) => {
        const index = prevRooms.findIndex((r) => r._id === updatedRoom._id);
        if (index === -1) {
          return sortRoomsList([updatedRoom, ...prevRooms]);
        }
        const next = [...prevRooms];
        next[index] = updatedRoom;
        return sortRoomsList(next);
      });

      if (activeRoom && activeRoom._id === updatedRoom._id) {
        setActiveRoom(updatedRoom);
      }
    });

    // Listen for room deletions
    const unsubscribeRoomDeleted = socketService.on("internal_room_deleted", (data: { roomId: string }) => {
      setRooms((prevRooms) => prevRooms.filter((r) => r._id !== data.roomId));
      if (activeRoom && activeRoom._id === data.roomId) {
        setActiveRoom(null);
        setMessages([]);
        setShowRoomDetails(false);
        toast.error("Cuộc trò chuyện này đã bị giải tán hoặc bạn đã bị xóa khỏi nhóm.");
      }
    });

    // Listen for read receipts
    const unsubscribeReadReceipt = socketService.on(
      "internal_messages_read",
      (data: { roomId: string; userId: string }) => {
        if (activeRoom && activeRoom._id === data.roomId) {
          setMessages((prevMsgs) =>
            prevMsgs.map((m) => {
              if (!m.readBy.includes(data.userId)) {
                return { ...m, readBy: [...m.readBy, data.userId] };
              }
              return m;
            })
          );
        }
      }
    );

    // Listen for typing indicators
    const unsubscribeTyping = socketService.on(
      "internal_typing_status",
      (data: { roomId: string; userId: string; displayName: string; isTyping: boolean }) => {
        setTypingUsers((prev) => {
          const currentTyping = prev[data.roomId] || [];
          if (data.isTyping) {
            if (currentTyping.includes(data.displayName)) return prev;
            return { ...prev, [data.roomId]: [...currentTyping, data.displayName] };
          } else {
            return { ...prev, [data.roomId]: currentTyping.filter((name) => name !== data.displayName) };
          }
        });
      }
    );

    // Listen for user presence changes (online/offline status check)
    const unsubscribePresence = socketService.on(
      "user_presence_change",
      (data: { userId: string; status: "online" | "offline" }) => {
        // 1. Cập nhật danh sách companyUsers (dành cho ô tìm kiếm)
        setCompanyUsers((prevUsers) =>
          prevUsers.map((u) => (u.uid === data.userId ? { ...u, status: data.status } : u))
        );

        // 2. Cập nhật danh sách rooms (cột bên trái)
        setRooms((prevRooms) =>
          prevRooms.map((r) => {
            if (r.isGroup) return r;
            return {
              ...r,
              members: r.members.map((m) => {
                const mId = m.userId._id || m.userId.uid || m.userId;
                if (mId === data.userId) {
                  return {
                    ...m,
                    userId: {
                      ...m.userId,
                      status: data.status,
                    },
                  };
                }
                return m;
              }),
            };
          })
        );

        // 3. Cập nhật phòng đang mở (activeRoom)
        setActiveRoom((prevRoom) => {
          if (!prevRoom) return null;
          return {
            ...prevRoom,
            members: prevRoom.members.map((m) => {
              const mId = m.userId._id || m.userId.uid || m.userId;
              if (mId === data.userId) {
                return {
                  ...m,
                  userId: {
                    ...m.userId,
                    status: data.status,
                  },
                };
              }
              return m;
            }),
          };
        });
      }
    );

    // Listen for deleted messages
    const unsubscribeMessageDeleted = socketService.on(
      "internal_message_deleted",
      (data: { roomId: string; messageId: string; message: ChatMessage; roomUpdate: ChatRoom }) => {
        if (activeRoom && activeRoom._id === data.roomId) {
          setMessages((prevMsgs) =>
            prevMsgs.map((m) => (m._id === data.messageId ? data.message : m))
          );
        }
        setRooms((prevRooms) =>
          prevRooms.map((r) => (r._id === data.roomUpdate._id ? data.roomUpdate : r))
        );
        if (activeRoom && activeRoom._id === data.roomUpdate._id) {
          setActiveRoom(data.roomUpdate);
        }
      }
    );

    // Cập nhật reaction realtime
    const unsubscribeReaction = socketService.on(
      "internal_message_reaction",
      (data: { roomId: string; messageId: string; message: ChatMessage }) => {
        if (activeRoom && activeRoom._id === data.roomId) {
          setMessages((prevMsgs) =>
            prevMsgs.map((m) => (m._id === data.messageId ? { ...m, reactions: data.message.reactions } : m))
          );
        }
      }
    );

    // Cập nhật tin nhắn đã sửa realtime
    const unsubscribeEdited = socketService.on(
      "internal_message_edited",
      (data: { roomId: string; messageId: string; message: ChatMessage }) => {
        if (activeRoom && activeRoom._id === data.roomId) {
          setMessages((prevMsgs) =>
            prevMsgs.map((m) =>
              m._id === data.messageId ? { ...m, content: data.message.content, editedAt: data.message.editedAt } : m
            )
          );
        }
      }
    );

    return () => {
      unsubscribeNewMsg();
      unsubscribeRoomUpdate();
      unsubscribeRoomDeleted();
      unsubscribeReadReceipt();
      unsubscribeTyping();
      unsubscribePresence();
      unsubscribeMessageDeleted();
      unsubscribeReaction();
      unsubscribeEdited();
    };
  }, [activeRoom]);

  // Helper to scroll to bottom of chat
  const scrollToBottom = (behavior: ScrollBehavior = "smooth") => {
    requestAnimationFrame(() => {
      if (messageEndRef.current) {
        messageEndRef.current.scrollIntoView({ behavior });
      }
    });
  };

  // Scroll to bottom when typing status changes
  useEffect(() => {
    if (activeRoom && typingUsers[activeRoom._id]?.length > 0) {
      scrollToBottom("smooth");
    }
  }, [typingUsers, activeRoom?._id]);

  // Join/leave socket room when active room changes
  useEffect(() => {
    if (activeRoom) {
      setCurrentPinnedIndex(0);
      setReplyingMessage(null);
      // Reset search inputs & close search panel on switching room
      setShowSearchPanel(false);
      setSearchMessageQuery("");
      setSearchMessageResults([]);
      // Fetch messages for active room
      fetchMessages(activeRoom._id);
      // Mark as read + xóa badge chưa đọc của phòng này
      internalChatService.markAsRead(activeRoom._id);
      markRoomRead(activeRoom._id);
      setRooms((prev) => prev.map((r) => (r._id === activeRoom._id ? { ...r, unreadCount: 0 } : r)));
      // Khôi phục bản nháp đang gõ dở của phòng này + reset trạng thái phụ
      setEditingMessage(null);
      setMention(null);
      setAttachments((prev) => {
        for (const item of prev) {
          if (localFiles.current.has(item.url)) URL.revokeObjectURL(item.url);
          localFiles.current.delete(item.url);
        }
        return [];
      });
      setMessageInput(draftsRef.current[activeRoom._id] || "");
      // Reset trạng thái cuộn/tin mới khi đổi phòng
      setNewMsgCount(0);
      setIsNearBottom(true);
      isNearBottomRef.current = true;
      // Join socket room
      socketService.emit("join_chat_room", { roomId: activeRoom._id });
      sessionStorage.setItem("activeRoomId", activeRoom._id);
      localStorage.setItem("lastActiveChatRoomId", activeRoom._id);
    }
    return () => {
      if (activeRoom) {
        // Leave socket room
        socketService.emit("leave_chat_room", { roomId: activeRoom._id });
        sessionStorage.removeItem("activeRoomId");
      }
    };
  }, [activeRoom?._id]);

  // Helper to check if a room is pinned by the current user
  const isRoomPinned = (room: ChatRoom) => {
    const member = room.members.find(
      (m) => m.userId && (m.userId._id || (m.userId as any).uid || m.userId) === currentUserId
    );
    return !!member?.isPinned;
  };

  // Helper to sort rooms list: pinned first, then by updatedAt descending
  const sortRoomsList = (roomsList: ChatRoom[]) => {
    return [...roomsList].sort((a, b) => {
      const aPinned = isRoomPinned(a) ? 1 : 0;
      const bPinned = isRoomPinned(b) ? 1 : 0;

      if (aPinned !== bPinned) {
        return bPinned - aPinned;
      }
      const aTime = new Date(a.updatedAt).getTime();
      const bTime = new Date(b.updatedAt).getTime();
      return bTime - aTime;
    });
  };

  // Fetch Rooms API
  const fetchRooms = async () => {
    try {
      setLoadingRooms(true);
      const data = await internalChatService.getRooms();
      const sorted = sortRoomsList(data.filter((room) => !room.isChatbot));
      setRooms(sorted);

      // Khôi phục phòng nội bộ đã mở, hoặc chọn phòng đầu tiên còn khả dụng.
      const savedRoomId = localStorage.getItem("lastActiveChatRoomId") || sessionStorage.getItem("activeRoomId");
      setActiveRoom(sorted.find((room) => room._id === savedRoomId) || sorted[0] || null);
    } catch (error: any) {
      toast.error(error.message);
    } finally {
      setLoadingRooms(false);
    }
  };

  // Fetch Company Users API
  const fetchCompanyUsers = async () => {
    try {
      if (companyCode) {
        const users = await authService.getColleagues();
        // Exclude current user from list for general member selection
        setCompanyUsers(users);
      }
    } catch (error: any) {
      console.error("Lỗi khi tải danh sách nhân viên công ty:", error);
    }
  };

  // Fetch Messages API
  const fetchMessages = async (roomId: string) => {
    try {
      setLoadingMessages(true);
      setHasMoreMessages(true);
      const data = await internalChatService.getMessages(roomId, 30);
      // Reverse messages because API returns latest first (createdAt -1)
      setMessages([...data].reverse());
      if (data.length < 30) {
        setHasMoreMessages(false);
      }
      scrollToBottom("auto");
    } catch (error: any) {
      toast.error(error.message);
    } finally {
      setLoadingMessages(false);
    }
  };

  // Load More Messages (Pagination)
  const loadMoreMessages = async () => {
    if (!activeRoom || loadingMore || !hasMoreMessages) return;

    const container = scrollContainerRef.current;
    if (!container) return;

    const prevScrollHeight = container.scrollHeight;

    try {
      setLoadingMore(true);
      const oldestMsg = messages[0];
      if (!oldestMsg) return;

      const olderMsgs = await internalChatService.getMessages(
        activeRoom._id,
        30,
        oldestMsg.createdAt
      );

      if (olderMsgs.length < 30) {
        setHasMoreMessages(false);
      }

      if (olderMsgs.length > 0) {
        const reversedOlder = [...olderMsgs].reverse();
        setMessages((prev) => [...reversedOlder, ...prev]);

        requestAnimationFrame(() => {
          if (scrollContainerRef.current) {
            const newScrollHeight = scrollContainerRef.current.scrollHeight;
            scrollContainerRef.current.scrollTop = newScrollHeight - prevScrollHeight;
          }
        });
      } else {
        setHasMoreMessages(false);
      }
    } catch (error: any) {
      toast.error(getApiErrorMessage(error, "Không thể tải thêm tin nhắn cũ."));
    } finally {
      setLoadingMore(false);
    }
  };

  // Handle Scroll to top
  const handleScroll = async (e: React.UIEvent<HTMLDivElement>) => {
    const container = e.currentTarget;

    // Theo dõi khoảng cách tới đáy để hiện nút "cuộn xuống cuối"
    const distanceToBottom = container.scrollHeight - container.scrollTop - container.clientHeight;
    const near = distanceToBottom < 120;
    isNearBottomRef.current = near;
    setIsNearBottom(near);
    if (near && newMsgCount !== 0) setNewMsgCount(0);

    if (container.scrollTop === 0 && hasMoreMessages && !loadingMore && !loadingMessages && messages.length > 0) {
      await loadMoreMessages();
    }
  };

  // Cuộn xuống cuối + xóa đếm tin mới
  const handleScrollToBottomClick = () => {
    scrollToBottom("smooth");
    setNewMsgCount(0);
    setIsNearBottom(true);
    isNearBottomRef.current = true;
  };

  // Handle Search Input Change
  const handleSearchChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    setSearchQuery(value);
    setShowUserResults(value.trim().length > 0);
  };

  const existingDirectUserIds = useMemo(() => {
    const ids = new Set<string>();
    for (const room of rooms) {
      if (room.isGroup || room.members.length !== 2) continue;
      for (const member of room.members) {
        const uid = member.userId?._id || member.userId?.uid;
        if (uid && uid !== currentUserId) {
          ids.add(uid);
        }
      }
    }
    return ids;
  }, [rooms, currentUserId]);

  const openOrCreateDirectRoom = async (targetUser: UserProfile) => {
    const room = await internalChatService.createRoom({
      isGroup: false,
      memberIds: [targetUser.uid],
    });

    // Clear search
    setSearchQuery("");
    setShowUserResults(false);

    // Thêm phòng vào list nếu chưa có
    setRooms((prev) => {
      if (prev.some((r) => r._id === room._id)) return prev;
      return sortRoomsList([room, ...prev]);
    });

    setActiveRoom(room);
  };

  // Start Private Chat 1-1
  const startPrivateChat = async (targetUser: UserProfile) => {
    try {
      await openOrCreateDirectRoom(targetUser);
    } catch (error: any) {
      toast.error(error.message);
    }
  };

  // Create Group Chat
  const handleCreateGroup = async ({ name, memberIds }: { name: string; memberIds: string[] }) => {
    const room = await internalChatService.createRoom({
      isGroup: true,
      name,
      memberIds,
    });

    toast.success("Phòng chat nhóm đã được khởi tạo thành công.");
    // Không thêm trực tiếp vào state để tránh bị duplicate với socket event
    // Socket event 'internal_room_updated' sẽ tự đồng bộ phòng mới cho tất cả thành viên
    setRooms((prev) => {
      if (prev.some((r) => r._id === room._id)) return prev;
      return sortRoomsList([room, ...prev]);
    });
    setActiveRoom(room);
  };

  // Add members to Group Chat
  const handleAddMembers = async () => {
    if (!activeRoom || membersToAdd.length === 0) return;
    try {
      const updatedRoom = await internalChatService.addMembers(activeRoom._id, membersToAdd);
      toast.success("Thành viên mới đã được thêm vào phòng chat thành công.");
      setActiveRoom(updatedRoom);
      setRooms((prev) => sortRoomsList(prev.map((r) => (r._id === updatedRoom._id ? updatedRoom : r))));
      setShowAddMemberModal(false);
      setMembersToAdd([]);
    } catch (error: any) {
      toast.error(error.message);
    }
  };

  // Remove member from Group Chat (Admin only)
  const handleRemoveMember = (userId: string) => {
    if (!activeRoom) return;
    showConfirm({
      title: "Xóa thành viên",
      message: "Bạn có chắc chắn muốn xóa thành viên này ra khỏi phòng chat không?",
      isDanger: true,
      confirmText: "Xóa",
      onConfirm: async () => {
        try {
          const updatedRoom = await internalChatService.removeMember(activeRoom._id, userId);
          toast.success("Đã xóa thành viên ra khỏi phòng chat thành công.");
          setActiveRoom(updatedRoom);
          setRooms((prev) => sortRoomsList(prev.map((r) => (r._id === updatedRoom._id ? updatedRoom : r))));
        } catch (error: any) {
          toast.error(error.message);
        }
      },
    });
  };

  // Leave Group Chat
  const handleLeaveGroup = () => {
    if (!activeRoom) return;
    showConfirm({
      title: "Rời phòng chat",
      message: "Bạn có chắc chắn muốn rời khỏi phòng chat này không?",
      isDanger: true,
      confirmText: "Rời phòng",
      onConfirm: async () => {
        try {
          await internalChatService.leaveRoom(activeRoom._id);
          toast.success("Bạn đã rời khỏi phòng chat thành công.");
          setRooms((prev) => prev.filter((r) => r._id !== activeRoom._id));
          setActiveRoom(null);
          setMessages([]);
          setShowRoomDetails(false);
        } catch (error: any) {
          toast.error(error.message);
        }
      },
    });
  };

  // Disband Group Chat (Admin only)
  const handleDeleteGroup = () => {
    if (!activeRoom) return;
    showConfirm({
      title: "Giải tán phòng chat",
      message: "LƯU Ý CỰC KỲ QUAN TRỌNG: Giải tán phòng sẽ xóa vĩnh viễn tất cả lịch sử tin nhắn của mọi thành viên. Bạn có chắc chắn muốn tiếp tục?",
      isDanger: true,
      confirmText: "Giải tán",
      onConfirm: async () => {
        try {
          await internalChatService.deleteRoom(activeRoom._id);
          toast.success("Phòng chat nhóm đã được giải tán và xóa toàn bộ dữ liệu thành công.");
          setRooms((prev) => prev.filter((r) => r._id !== activeRoom._id));
          setActiveRoom(null);
          setMessages([]);
          setShowRoomDetails(false);
        } catch (error: any) {
          toast.error(error.message);
        }
      },
    });
  };

  // Ghim/Bỏ ghim phòng chat
  const handleTogglePinRoom = async (roomId: string) => {
    try {
      const updatedRoom = await internalChatService.togglePinRoom(roomId);
      setRooms((prev) => {
        const next = prev.map((r) => (r._id === roomId ? updatedRoom : r));
        return sortRoomsList(next);
      });
      if (activeRoom && activeRoom._id === roomId) {
        setActiveRoom(updatedRoom);
      }
      const isPinned = isRoomPinned(updatedRoom);
      toast.success(isPinned ? "Đã ghim cuộc trò chuyện lên đầu." : "Đã bỏ ghim cuộc trò chuyện.");
    } catch (error: any) {
      toast.error(error.message || "Không thể thực hiện ghim phòng chat.");
    }
  };

  // Update Group Settings (name & avatar) - Group Admin only
  const handleSaveGroupSettings = async () => {
    if (!activeRoom) return;
    const newName = editingGroupName.trim();
    if (!newName) {
      toast.error("Tên phòng chat nhóm không được phép để trống.");
      return;
    }
    setSavingGroupSettings(true);
    try {
      const updatedRoom = await internalChatService.updateRoom(activeRoom._id, {
        name: newName,
      });
      toast.success("Đã cập nhật tên phòng chat thành công.");
      setActiveRoom(updatedRoom);
      setRooms((prev) => sortRoomsList(prev.map((r) => (r._id === updatedRoom._id ? updatedRoom : r))));
      setShowGroupSettings(false);
    } catch (error: any) {
      toast.error(error.message);
    } finally {
      setSavingGroupSettings(false);
    }
  };

  // Upload Group Avatar - Group Admin only
  const handleGroupAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeRoom) return;
    setSavingGroupSettings(true);
    try {
      const attachment = await internalChatService.uploadAttachment(file);
      const updatedRoom = await internalChatService.updateRoom(activeRoom._id, {
        avatarURL: attachment.url,
      });
      toast.success("Đã cập nhật ảnh đại diện của phòng chat thành công.");
      setActiveRoom(updatedRoom);
      setRooms((prev) => sortRoomsList(prev.map((r) => (r._id === updatedRoom._id ? updatedRoom : r))));
    } catch (error: any) {
      toast.error(error.message);
    } finally {
      setSavingGroupSettings(false);
      // Reset input
      if (groupAvatarUploadRef.current) groupAvatarUploadRef.current.value = "";
    }
  };

  // Update member role (admin/deputy/member) - Group Admin only
  const handleUpdateMemberRole = (userId: string, targetName: string, newRole: "admin" | "deputy" | "member") => {
    if (!activeRoom) return;
    const isPromoting = newRole === "deputy";
    const confirmMsg = isPromoting
      ? `Bạn có chắc chắn muốn bổ nhiệm ${targetName} làm Phó phòng?`
      : `Bạn có chắc chắn muốn bãi nhiệm chức vụ Phó phòng của ${targetName}?`;

    showConfirm({
      title: isPromoting ? "Bổ nhiệm Phó phòng" : "Bãi nhiệm Phó phòng",
      message: confirmMsg,
      isDanger: !isPromoting,
      confirmText: isPromoting ? "Bổ nhiệm" : "Bãi nhiệm",
      onConfirm: async () => {
        try {
          const updatedRoom = await internalChatService.updateMemberRole(activeRoom._id, userId, newRole);
          if (newRole === "deputy") {
            toast.success(`Đã bổ nhiệm ${targetName} làm Phó phòng thành công!`);
          } else {
            toast.success(`Đã bãi nhiệm chức vụ Phó phòng của ${targetName} thành công.`);
          }
          setActiveRoom(updatedRoom);
          setRooms((prev) => sortRoomsList(prev.map((r) => (r._id === updatedRoom._id ? updatedRoom : r))));
        } catch (error: any) {
          toast.error(error.message);
        }
      },
    });
  };

  // Pin message in room
  const handlePinMessage = async (messageId: string) => {
    if (!activeRoom) return;
    try {
      const updatedRoom = await internalChatService.pinMessage(activeRoom._id, messageId);
      toast.success("Đã ghim tin nhắn.");
      setActiveRoom(updatedRoom);
      setRooms((prev) => sortRoomsList(prev.map((r) => (r._id === updatedRoom._id ? updatedRoom : r))));
    } catch (error: any) {
      toast.error(error.message);
    }
  };

  // Unpin message in room
  const handleUnpinMessage = async (messageId: string) => {
    if (!activeRoom) return;
    try {
      const updatedRoom = await internalChatService.unpinMessage(activeRoom._id, messageId);
      toast.success("Đã bỏ ghim tin nhắn.");
      setActiveRoom(updatedRoom);
      setRooms((prev) => sortRoomsList(prev.map((r) => (r._id === updatedRoom._id ? updatedRoom : r))));
      setCurrentPinnedIndex(0);
    } catch (error: any) {
      toast.error(error.message);
    }
  };

  // Thu hồi / Xóa tin nhắn
  const handleDeleteMessage = (messageId: string) => {
    if (!activeRoom) return;
    showConfirm({
      title: "Thu hồi tin nhắn",
      message: "Bạn có chắc chắn muốn thu hồi tin nhắn này không? Hành động này không thể hoàn tác.",
      isDanger: true,
      confirmText: "Thu hồi",
      onConfirm: async () => {
        try {
          const deletedMessage = await internalChatService.deleteMessage(activeRoom._id, messageId);
          toast.success("Đã thu hồi tin nhắn.");
          setMessages((prev) => prev.map((m) => (m._id === messageId ? deletedMessage : m)));
        } catch (error: any) {
          toast.error(error.message);
        }
      },
    });
  };

  // Thả / gỡ cảm xúc (reaction) trên tin nhắn — cập nhật lạc quan trước, socket đồng bộ sau
  const handleReact = async (messageId: string, emoji: string) => {
    if (!activeRoom) return;
    setReactionPickerFor(null);
    // Optimistic toggle
    setMessages((prev) =>
      prev.map((m) => {
        if (m._id !== messageId) return m;
        const reactions = m.reactions || [];
        const idx = reactions.findIndex((r) => r.emoji === emoji && r.userId === currentUserId);
        const nextReactions =
          idx >= 0
            ? reactions.filter((_, i) => i !== idx)
            : [...reactions, { emoji, userId: currentUserId }];
        return { ...m, reactions: nextReactions };
      })
    );
    try {
      const updated = await internalChatService.reactToMessage(activeRoom._id, messageId, emoji);
      setMessages((prev) => prev.map((m) => (m._id === messageId ? { ...m, reactions: updated.reactions } : m)));
    } catch (error: any) {
      toast.error(error.message || "Thả cảm xúc thất bại.");
    }
  };

  // Bắt đầu sửa tin nhắn: nạp nội dung vào ô nhập
  const startEditMessage = (msg: ChatMessage) => {
    setReplyingMessage(null);
    setEditingMessage(msg);
    setMessageInput(msg.content);
    requestAnimationFrame(() => messageInputRef.current?.focus());
  };

  const cancelEdit = () => {
    setEditingMessage(null);
    setMessageInput(activeRoom ? draftsRef.current[activeRoom._id] || "" : "");
  };

  const copyMessageContent = async (content: string) => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard API không khả dụng.");
      await navigator.clipboard.writeText(content);
      toast.success("Đã sao chép tin nhắn.");
    } catch {
      toast.error("Không thể sao chép tin nhắn. Hãy kiểm tra quyền truy cập clipboard.");
    }
  };

  const shareMessageToRoom = async (room: ChatRoom) => {
    if (!sharingMessage || sharingRoomId) return;
    setSharingRoomId(room._id);
    try {
      await internalChatService.sendMessage(room._id, sharingMessage.content, sharingMessage.attachments);
      toast.success(`Đã chia sẻ tin nhắn đến ${getRoomName(room)}`);
      setSharingMessage(null);
    } catch (error: any) {
      toast.error(`Chia sẻ thất bại: ${error.message || "Vui lòng thử lại."}`);
    } finally {
      setSharingRoomId(null);
    }
  };

  // Handle Typing indicator event emission
  // Chèn emoji vào khung nhập tại vị trí con trỏ (không gửi luôn)
  const handleSelectEmoji = (emoji: string) => {
    const el = messageInputRef.current;
    if (el && typeof el.selectionStart === "number") {
      const start = el.selectionStart;
      const end = el.selectionEnd ?? start;
      const next = messageInput.slice(0, start) + emoji + messageInput.slice(end);
      setMessageInput(next);
      if (activeRoom && !editingMessage) draftsRef.current[activeRoom._id] = next;
      // Đưa con trỏ ra sau emoji vừa chèn và giữ focus
      requestAnimationFrame(() => {
        el.focus();
        const pos = start + emoji.length;
        el.setSelectionRange(pos, pos);
      });
    } else {
      const next = messageInput + emoji;
      setMessageInput(next);
      if (activeRoom && !editingMessage) draftsRef.current[activeRoom._id] = next;
    }
  };

  // Nhận diện token @mention tại vị trí con trỏ (chỉ trong nhóm)
  const detectMention = (value: string, cursor: number): { query: string; start: number } | null => {
    const before = value.slice(0, cursor);
    const at = before.lastIndexOf("@");
    if (at < 0) return null;
    const prevChar = at > 0 ? before[at - 1] : " ";
    if (at !== 0 && !/\s/.test(prevChar)) return null; // "@" phải ở đầu hoặc sau khoảng trắng
    const query = before.slice(at + 1);
    if (/\n/.test(query) || query.length > 40) return null;
    return { query, start: at };
  };

  // Chèn @Tên vào ô nhập, thay thế token đang gõ
  const insertMention = (displayName: string) => {
    if (!mention) return;
    const el = messageInputRef.current;
    const cursor = el?.selectionStart ?? messageInput.length;
    const next = messageInput.slice(0, mention.start) + "@" + displayName + " " + messageInput.slice(cursor);
    setMessageInput(next);
    if (activeRoom && !editingMessage) draftsRef.current[activeRoom._id] = next;
    setMention(null);
    requestAnimationFrame(() => {
      el?.focus();
      const pos = mention.start + displayName.length + 2; // "@" + tên + " "
      el?.setSelectionRange(pos, pos);
    });
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setMessageInput(e.target.value);
    if (activeRoom && !editingMessage) draftsRef.current[activeRoom._id] = e.target.value;

    // Cập nhật gợi ý @mention (chỉ nhóm)
    if (activeRoom?.isGroup) {
      setMention(detectMention(e.target.value, e.target.selectionStart ?? e.target.value.length));
    } else if (mention) {
      setMention(null);
    }

    if (!activeRoom || !socketService.isConnected()) return;

    if (!isTypingSentRef.current) {
      isTypingSentRef.current = true;
      socketService.emit("typing_status", { roomId: activeRoom._id, isTyping: true });
    }

    // Clear old timeout
    if (typingTimeoutRef.current[activeRoom._id]) {
      clearTimeout(typingTimeoutRef.current[activeRoom._id]);
    }

    // Set new timeout to stop typing status after 2 seconds of inactivity
    typingTimeoutRef.current[activeRoom._id] = setTimeout(() => {
      socketService.emit("typing_status", { roomId: activeRoom._id, isTyping: false });
      isTypingSentRef.current = false;
    }, 2000);
  };

  // Cancel a specific ongoing file attachment upload
  const handleCancelFileUpload = (messageId: string) => {
    const controller = fileUploadAbortControllersRef.current.get(messageId);
    if (controller) {
      controller.abort();
    }
  };

  const stageSelectedFiles = (files: File[]) => {
    if (files.length === 0 || !activeRoom) return;
    const staged: ChatAttachment[] = files.map((file) => {
      const url = URL.createObjectURL(file);
      localFiles.current.set(url, file);
      return { url, name: file.name, type: file.type, size: file.size };
    });
    setAttachments((prev) => [...prev, ...staged]);
    requestAnimationFrame(() => messageInputRef.current?.focus());
  };

  const removeStagedAttachment = (index: number) => {
    setAttachments((prev) => {
      const target = prev[index];
      if (target) {
        if (localFiles.current.has(target.url)) URL.revokeObjectURL(target.url);
        localFiles.current.delete(target.url);
        setPreviewAttachment((current) => (current?.url === target.url ? null : current));
      }
      return prev.filter((_, i) => i !== index);
    });
  };

  const clearStagedAttachments = () => {
    setAttachments((prev) => {
      for (const item of prev) {
        if (localFiles.current.has(item.url)) URL.revokeObjectURL(item.url);
        localFiles.current.delete(item.url);
      }
      setPreviewAttachment((current) => (prev.some((item) => item.url === current?.url) ? null : current));
      return [];
    });
  };

  const isFileDragEvent = (e: React.DragEvent) =>
    Array.from(e.dataTransfer?.types || []).includes("Files") ||
    (e.dataTransfer?.files?.length ?? 0) > 0;

  const handleChatDragEnter = (e: React.DragEvent) => {
    if (!activeRoom || !isFileDragEvent(e)) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current += 1;
    setIsDraggingFiles(true);
  };

  const handleChatDragOver = (e: React.DragEvent) => {
    if (!activeRoom || !isFileDragEvent(e)) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
  };

  const handleChatDragLeave = (e: React.DragEvent) => {
    if (!activeRoom || !isFileDragEvent(e)) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDraggingFiles(false);
    }
  };

  const handleChatDrop = (e: React.DragEvent) => {
    if (!activeRoom || !isFileDragEvent(e)) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = 0;
    setIsDraggingFiles(false);
    const droppedFiles = Array.from(e.dataTransfer?.files || []);
    if (droppedFiles.length > 0) {
      stageSelectedFiles(droppedFiles);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    stageSelectedFiles(files);
  };

  const sendAttachmentMessage = async (message: ChatMessage) => {
    if (fileUploadAbortControllersRef.current.has(message._id)) return;
    const controller = new AbortController();
    fileUploadAbortControllersRef.current.set(message._id, controller);
    setOutbox(prev => ({ ...prev, [message._id]: { message } }));
    try {
      const uploaded = await uploadPendingAttachments(
        message.attachments || [], localFiles.current, uploadedFiles.current,
        (file, signal) => internalChatService.uploadAttachment(file, { signal }),
        controller.signal,
        () => {},
      );
      const realMessage = await internalChatService.sendMessage(message.roomId, message.content, uploaded, message.replyTo?._id);
      if (activeRoomIdRef.current === message.roomId) {
        setMessages(prev => prev.some(item => item._id === realMessage._id) ? prev : [...prev, realMessage]);
      }
      setOutbox(prev => { const next = { ...prev }; delete next[message._id]; return next; });
      setPreviewAttachment(current => message.attachments?.some(item => item.url === current?.url) ? null : current);
      for (const attachment of message.attachments || []) {
        if (localFiles.current.has(attachment.url)) URL.revokeObjectURL(attachment.url);
        localFiles.current.delete(attachment.url);
        uploadedFiles.current.delete(attachment.url);
      }
    } catch (error: unknown) {
      const baseDetail = getChatUploadErrorMessage(error);
      const isAborted =
        controller.signal.aborted ||
        (error instanceof Error && error.name === "AbortError") ||
        (error instanceof DOMException && error.name === "AbortError") ||
        (typeof error === "object" && error !== null && "code" in error && (error as { code?: unknown }).code === "CHAT_UPLOAD_ABORTED") ||
        baseDetail.includes("Bạn đã hủy quá trình gửi tệp này.");
      const singleName = message.attachments?.length === 1 ? message.attachments[0].name : "";
      if (isAborted) {
        dismissFailedOutboxMessage(message);
        toast.info(singleName ? `Đã hủy tải lên "${singleName}".` : "Đã hủy tải tệp lên.");
        return;
      }
      const detail =
        singleName && !baseDetail.startsWith(`${singleName}: `)
          ? `${singleName}: ${baseDetail}`
          : baseDetail;
      setPreviewAttachment(current => message.attachments?.some(item => item.url === current?.url) ? null : current);
      setOutbox(prev => ({ ...prev, [message._id]: { message, error: detail } }));
      toast.error(detail);
    } finally {
      fileUploadAbortControllersRef.current.delete(message._id);
    }
  };

  const dismissFailedOutboxMessage = (message: ChatMessage) => {
    setPreviewAttachment(current => message.attachments?.some(item => item.url === current?.url) ? null : current);
    setOutbox((prev) => {
      const next = { ...prev };
      delete next[message._id];
      return next;
    });
    for (const attachment of message.attachments || []) {
      if (localFiles.current.has(attachment.url)) URL.revokeObjectURL(attachment.url);
      localFiles.current.delete(attachment.url);
      uploadedFiles.current.delete(attachment.url);
    }
  };

  // Send Sticker (emoji)
  const handleSendSticker = async (emoji: string) => {
    if (!activeRoom) return;
    setShowStickerPicker(false);
    try {
      await internalChatService.sendMessage(activeRoom._id, emoji, [], replyingMessage?._id);
      setReplyingMessage(null);
    } catch (error: any) {
      toast.error(error.message || "Không thể gửi sticker.");
    }
  };

  // Kiểm tra quyền micro/camera trước khi ghi.
  // Nếu quyền đã bị chặn thì hướng dẫn mở lại; nếu chưa hỏi thì getUserMedia sẽ tự hiện hộp thoại xin quyền.
  const ensureMediaPermissions = async (kinds: Array<"microphone" | "camera">): Promise<boolean> => {
    if (!navigator.mediaDevices?.getUserMedia) {
      // Trình duyệt chỉ mở API camera/micro trên ngữ cảnh bảo mật (https hoặc localhost).
      // Mở qua http://<IP LAN> thì navigator.mediaDevices là undefined dù quyền đã được cấp.
      if (!window.isSecureContext) {
        toast.error(
          `Trình duyệt chặn camera/micro vì trang đang mở qua ${window.location.protocol}//${window.location.host}. ` +
            "Hãy truy cập bằng HTTPS (hoặc http://localhost) rồi thử lại."
        );
      } else {
        toast.error("Trình duyệt không hỗ trợ ghi âm/ghi hình.");
      }
      return false;
    }
    try {
      for (const kind of kinds) {
        const status = await navigator.permissions.query({ name: kind as PermissionName });
        if (status.state === "denied") {
          toast.error(
            kind === "microphone"
              ? "Quyền micro đang bị chặn. Hãy bấm biểu tượng ổ khóa trên thanh địa chỉ và cho phép Micro rồi thử lại."
              : "Quyền camera đang bị chặn. Hãy bấm biểu tượng ổ khóa trên thanh địa chỉ và cho phép Camera rồi thử lại."
          );
          return false;
        }
      }
    } catch {
      // Trình duyệt không hỗ trợ Permissions API cho micro/camera — để getUserMedia tự hỏi quyền
    }
    return true;
  };

  const showMediaError = (error: any, device: "micro" | "camera") => {
    const name = error?.name || "";
    if (name === "NotAllowedError" || name === "PermissionDeniedError" || name === "SecurityError") {
      // Quyền có thể đã cấp cho trang nhưng bị chặn ở tầng khác: iframe thiếu allow="camera; microphone",
      // hoặc hệ điều hành chưa cho trình duyệt dùng camera.
      toast.error(
        `Trình duyệt từ chối quyền ${device}. Kiểm tra: biểu tượng ổ khóa trên thanh địa chỉ, ` +
          `và quyền ${device} của trình duyệt trong cài đặt hệ điều hành (Windows: Settings > Privacy & security > Camera).`
      );
    } else if (name === "NotFoundError" || name === "DevicesNotFoundError" || name === "OverconstrainedError") {
      toast.error(`Không tìm thấy thiết bị ${device} phù hợp trên máy này.`);
    } else if (name === "NotReadableError" || name === "TrackStartError" || name === "AbortError") {
      toast.error(`Thiết bị ${device} đang được ứng dụng khác sử dụng. Hãy đóng ứng dụng đó rồi thử lại.`);
    } else if (name === "NotSupportedError") {
      toast.error(`Trình duyệt không hỗ trợ ghi ${device === "camera" ? "video" : "âm"} ở định dạng này.`);
    } else {
      toast.error(
        `Không thể truy cập ${device}${name ? ` (${name})` : ""}: ${error?.message || "lỗi không xác định"}.`
      );
    }
  };

  // Chọn định dạng ghi mà trình duyệt hỗ trợ (Safari không hỗ trợ webm).
  const pickRecorderMimeType = (candidates: string[]): string | undefined =>
    typeof MediaRecorder !== "undefined" && typeof MediaRecorder.isTypeSupported === "function"
      ? candidates.find((type) => MediaRecorder.isTypeSupported(type))
      : undefined;

  const createRecorder = (stream: MediaStream, candidates: string[]): MediaRecorder => {
    const mimeType = pickRecorderMimeType(candidates);
    return mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
  };

  // Start voice recording
  const startRecording = async () => {
    if (!activeRoom) return;
    if (!(await ensureMediaPermissions(["microphone"]))) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const selectedMime = pickRecorderMimeType(["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/aac"]);
      audioMimeTypeRef.current = selectedMime;
      let recorder: MediaRecorder;
      try {
        recorder = selectedMime ? new MediaRecorder(stream, { mimeType: selectedMime }) : new MediaRecorder(stream);
      } catch (recorderError) {
        stream.getTracks().forEach((t) => t.stop());
        showMediaError(recorderError, "micro");
        return;
      }
      audioChunksRef.current = [];
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) audioChunksRef.current.push(e.data);
      };

      try {
        recorder.start(250);
      } catch {
        recorder.start();
      }
      setIsRecording(true);
      setRecordingSeconds(0);
      recordingTimerRef.current = setInterval(() => {
        setRecordingSeconds((s) => s + 1);
      }, 1000);
    } catch (error) {
      showMediaError(error, "micro");
    }
  };

  // Stop & send voice recording
  const stopRecording = () => {
    const recorder = mediaRecorderRef.current;
    if (!recorder || !activeRoom) return;
    const targetRoomId = activeRoom._id;
    const capturedReplyId = replyingMessage?._id;

    recorder.onstop = async () => {
      // Dừng track micro sau khi Safari/trình duyệt đã xả hết dữ liệu ghi âm vào ondataavailable
      recorder.stream.getTracks().forEach((t) => t.stop());
      const chunkMime = audioChunksRef.current.find((c) => c.type)?.type;
      const rawMime = recorder.mimeType || audioMimeTypeRef.current || chunkMime || "audio/webm";
      const audioType = rawMime.split(";")[0].trim() || "audio/webm";
      const audioExt = audioType.includes("mp4") || audioType.includes("aac")
        ? "m4a"
        : audioType.includes("ogg")
          ? "ogg"
          : "webm";
      const audioBlob = new Blob(audioChunksRef.current, { type: audioType });
      if (audioBlob.size === 0) {
        toast.error("Không thu được dữ liệu âm thanh. Hãy kiểm tra micro hoặc giữ ghi âm lâu hơn một chút rồi thử lại.");
        return;
      }
      const audioFile = new File([audioBlob], `voice-${Date.now()}.${audioExt}`, { type: audioType });
      const pendingId = `voice-pending-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const previewUrl = URL.createObjectURL(audioBlob);
      try {
        setUploadingAudio(true);
        setPendingVoiceUploads((prev) => [...prev, { id: pendingId, roomId: targetRoomId, previewUrl }]);
        requestAnimationFrame(() => messageEndRef.current?.scrollIntoView({ behavior: "smooth" }));
        const attachment = await internalChatService.uploadAttachment(audioFile, { trackGlobalUpload: false });
        await internalChatService.sendMessage(targetRoomId, "", [attachment], capturedReplyId);
        setReplyingMessage(null);
      } catch (error: any) {
        toast.error(error.message || "Không thể gửi tin nhắn thoại.");
      } finally {
        setPendingVoiceUploads((prev) => prev.filter((item) => item.id !== pendingId));
        URL.revokeObjectURL(previewUrl);
        setUploadingAudio(false);
      }
    };

    if (recorder.state === "recording") {
      try {
        recorder.requestData();
      } catch {
        // ignore if requestData is unsupported
      }
      recorder.stop();
    }
    if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
    setIsRecording(false);
    setRecordingSeconds(0);
  };

  // Cancel voice recording
  const cancelRecording = () => {
    const recorder = mediaRecorderRef.current;
    if (recorder) {
      recorder.stream.getTracks().forEach((t) => t.stop());
      if (recorder.state !== "inactive") recorder.stop();
    }
    audioChunksRef.current = [];
    if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
    setIsRecording(false);
    setRecordingSeconds(0);
  };

  // ===== Video Recording =====
  const VIDEO_MAX_SECONDS = 300; // Giới hạn 5 phút / video để tránh upload quá nặng

  const attachVideoPreview = (el: HTMLVideoElement | null) => {
    if (el && videoStreamRef.current && el.srcObject !== videoStreamRef.current) {
      el.srcObject = videoStreamRef.current;
    }
  };

  const releaseVideoStream = () => {
    videoStreamRef.current?.getTracks().forEach((t) => t.stop());
    videoStreamRef.current = null;
    if (videoTimerRef.current) clearInterval(videoTimerRef.current);
    setIsVideoRecording(false);
    setVideoSeconds(0);
  };

  // Start video recording
  const startVideoRecording = async () => {
    if (!activeRoom) return;
    if (!(await ensureMediaPermissions(["camera", "microphone"]))) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "user" } },
        audio: true,
      });
      videoStreamRef.current = stream;
      videoChunksRef.current = [];
      let recorder: MediaRecorder;
      try {
        recorder = createRecorder(stream, [
          "video/webm;codecs=vp9,opus",
          "video/webm;codecs=vp8,opus",
          "video/webm",
          "video/mp4",
        ]);
      } catch (recorderError) {
        releaseVideoStream();
        showMediaError(recorderError, "camera");
        return;
      }
      videoRecorderRef.current = recorder;

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) videoChunksRef.current.push(e.data);
      };

      recorder.start();
      setIsVideoRecording(true);
      setVideoSeconds(0);
      videoTimerRef.current = setInterval(() => {
        setVideoSeconds((s) => s + 1);
      }, 1000);
    } catch (error) {
      showMediaError(error, "camera");
    }
  };

  // Stop & send video recording
  const stopVideoRecording = () => {
    const recorder = videoRecorderRef.current;
    if (!recorder || !activeRoom) return;
    const roomId = activeRoom._id;
    const replyId = replyingMessage?._id;

    recorder.onstop = async () => {
      const videoType = recorder.mimeType || "video/webm";
      const videoExt = videoType.includes("mp4") ? "mp4" : "webm";
      const videoBlob = new Blob(videoChunksRef.current, { type: videoType });
      const videoFile = new File([videoBlob], `video-${Date.now()}.${videoExt}`, { type: videoType });
      try {
        setUploadingVideo(true);
        const attachment = await internalChatService.uploadAttachment(videoFile);
        await internalChatService.sendMessage(roomId, "", [attachment], replyId);
        setReplyingMessage(null);
      } catch (error: any) {
        toast.error(error.message || "Không thể gửi tin nhắn video.");
      } finally {
        setUploadingVideo(false);
      }
    };

    recorder.stop();
    releaseVideoStream();
  };

  // Cancel video recording
  const cancelVideoRecording = () => {
    const recorder = videoRecorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      recorder.onstop = null;
      recorder.stop();
    }
    videoChunksRef.current = [];
    releaseVideoStream();
  };

  // Tự dừng và gửi khi chạm giới hạn thời lượng ghi hình
  useEffect(() => {
    if (isVideoRecording && videoSeconds >= VIDEO_MAX_SECONDS) {
      toast.info("Đã đạt thời lượng tối đa 5 phút — video sẽ được gửi.");
      stopVideoRecording();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoSeconds, isVideoRecording]);

  // Tắt micro/camera nếu rời trang khi đang ghi dở
  useEffect(() => {
    return () => {
      mediaRecorderRef.current?.stream.getTracks().forEach((t) => t.stop());
      videoStreamRef.current?.getTracks().forEach((t) => t.stop());
      if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
      if (videoTimerRef.current) clearInterval(videoTimerRef.current);
    };
  }, []);

  // Send Message
  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRoom) return;

    // Chế độ sửa tin nhắn
    if (editingMessage) {
      const newContent = messageInput.trim();
      const target = editingMessage;
      if (!newContent) {
        toast.error("Nội dung tin nhắn không được để trống.");
        return;
      }
      setEditingMessage(null);
      // Khôi phục bản nháp đang gõ dở (nếu có) sau khi sửa xong
      setMessageInput(draftsRef.current[activeRoom._id] || "");
      if (newContent === target.content) return; // không thay đổi
      // Cập nhật lạc quan
      setMessages((prev) =>
        prev.map((m) => (m._id === target._id ? { ...m, content: newContent, editedAt: new Date().toISOString() } : m))
      );
      try {
        const updated = await internalChatService.editMessage(activeRoom._id, target._id, newContent);
        setMessages((prev) =>
          prev.map((m) => (m._id === target._id ? { ...m, content: updated.content, editedAt: updated.editedAt } : m))
        );
        toast.success("Đã cập nhật tin nhắn.");
      } catch (error: any) {
        toast.error(error.message || "Sửa tin nhắn thất bại.");
        // Hoàn tác
        setMessages((prev) =>
          prev.map((m) => (m._id === target._id ? { ...m, content: target.content, editedAt: target.editedAt } : m))
        );
      }
      return;
    }

    const trimmedInput = messageInput.trim();
    if (!trimmedInput && attachments.length === 0) return;

    // Stop typing status immediately
    if (typingTimeoutRef.current[activeRoom._id]) {
      clearTimeout(typingTimeoutRef.current[activeRoom._id]);
    }
    socketService.emit("typing_status", { roomId: activeRoom._id, isTyping: false });
    isTypingSentRef.current = false;

    const currentMsgContent = trimmedInput;
    const currentAttachments = [...attachments];
    const currentReplyTo = replyingMessage;

    if (currentAttachments.length) {
      setMessageInput("");
      draftsRef.current[activeRoom._id] = ""; // xóa nháp sau khi gửi
      setMention(null);
      setAttachments([]);
      setReplyingMessage(null);
      scrollToBottom("smooth");
      const baseTime = Date.now();
      const optimisticMessages: ChatMessage[] = currentAttachments.map((att, index) => ({
        _id: `upload-${crypto.randomUUID()}`,
        roomId: activeRoom._id,
        senderId: currentUserId,
        senderName: userProfile?.displayName || "Bạn",
        senderPhoto: userProfile?.photoURL || "",
        content: index === 0 ? currentMsgContent : "",
        attachments: [att],
        replyTo: index === 0 && currentReplyTo ? currentReplyTo : undefined,
        readBy: [currentUserId],
        createdAt: new Date(baseTime + index).toISOString(),
      }));
      for (const msg of optimisticMessages) {
        void sendAttachmentMessage(msg);
      }
      return;
    }

    // Optimistic state update (append message instantly for premium UX)
    const tempId = `temp-${crypto.randomUUID()}`;
    const optimisticMsg: ChatMessage = {
      _id: tempId,
      roomId: activeRoom._id,
      senderId: currentUserId,
      senderName: userProfile?.displayName || "Bạn",
      senderPhoto: userProfile?.photoURL || "",
      content: currentMsgContent,
      attachments: currentAttachments,
      replyTo: currentReplyTo || undefined,
      readBy: [currentUserId],
      createdAt: new Date().toISOString(),
    };

    setMessages((prev) => [...prev, optimisticMsg]);
    setMessageInput("");
    draftsRef.current[activeRoom._id] = ""; // xóa nháp sau khi gửi
    setMention(null);
    setAttachments([]);
    setReplyingMessage(null);
    scrollToBottom("smooth");

    try {
      const realMessage = await internalChatService.sendMessage(
        activeRoom._id,
        currentMsgContent,
        currentAttachments,
        currentReplyTo?._id
      );

      // Swap temp message with real backend message
      setMessages((prev) =>
        prev.map((m) => (m._id === tempId ? realMessage : m))
      );
    } catch (error: any) {
      toast.error(error.message);
      // Remove optimistic message on error
      setMessages((prev) => prev.filter((m) => m._id !== tempId));
    }
  };

  // Check if User is group Admin
  const isGroupAdmin = () => {
    if (!activeRoom || !activeRoom.isGroup) return false;
    const currentMember = activeRoom.members.find(
      (m) => (m.userId._id || m.userId.uid || m.userId) === currentUserId
    );
    return currentMember?.role === "admin";
  };

  // Format Room display Name
  const getRoomName = (room: ChatRoom) => {
    if (room.isGroup) return room.name || "Nhóm trò chuyện";

    // Phòng Cloud của tôi (chỉ có 1 thành viên là chính mình)
    if (room.members.length === 1) {
      return "Cloud của tôi";
    }

    // Find the other member in private chat
    const otherMember = room.members.find(
      (m) => m.userId && (m.userId._id || m.userId.uid || m.userId) !== currentUserId
    );
    return otherMember?.userId?.displayName || "Tài khoản vô danh";
  };

  // Format Room display Avatar
  const getRoomAvatar = (room: ChatRoom) => {
    if (room.isGroup) return room.avatarURL || "";

    // Phòng Cloud của tôi (chỉ có 1 thành viên là chính mình)
    if (room.members.length === 1) {
      return "cloud-avatar";
    }

    const otherMember = room.members.find(
      (m) => m.userId && (m.userId._id || m.userId.uid || m.userId) !== currentUserId
    );
    return otherMember?.userId?.photoURL || "";
  };

  // Helper to check user online status
  const getOtherUserStatus = (room: ChatRoom) => {
    if (room.isGroup) return null;
    const otherMember = room.members.find(
      (m) => m.userId && (m.userId._id || m.userId.uid || m.userId) !== currentUserId
    );
    return otherMember?.userId?.status || "offline";
  };

  // Filtered rooms search list
  const filteredRooms = rooms.filter((room) => {
    const name = getRoomName(room).toLowerCase();
    return name.includes(searchQuery.toLowerCase());
  });

  // Filtered users search results (for private chat creation)
  const filteredCompanyUsers = companyUsers.filter((user) => {
    if (user.uid === currentUserId) return false; // Exclude self
    const name = user.displayName.toLowerCase();
    const email = user.email.toLowerCase();
    const query = searchQuery.toLowerCase();
    const branch = (user.branchName || "").toLowerCase();
    return name.includes(query) || email.includes(query) || branch.includes(query);
  });

  // Check if I am admin or deputy of the current group
  const isGroupAdminOrDeputy = () => {
    if (!activeRoom || !activeRoom.isGroup) return false;
    const member = activeRoom.members.find((m: any) => {
      const mId = m.userId._id || m.userId.uid || m.userId;
      return mId === currentUserId;
    });
    return member?.role === "admin" || member?.role === "deputy";
  };

  const canUserMessage = !activeRoom || !activeRoom.isGroup || !activeRoom.onlyAdminsCanMessage || isGroupAdminOrDeputy();

  const getMsgSenderRole = (msg: any) => {
    if (!activeRoom || !activeRoom.isGroup) return "member";
    const senderId = typeof msg.senderId === "object" && msg.senderId !== null ? msg.senderId._id : msg.senderId;
    const member = activeRoom.members.find((m: any) => {
      const mId = m.userId._id || m.userId.uid || m.userId;
      return mId === senderId;
    });
    return member ? member.role : "member";
  };

  // Hàm hiển thị nội dung tin nhắn dạng Thuần Text (loại bỏ Markdown và đồng bộ bộ ảnh Apple Emoji)
  const formatMessageContent = (text: string, _isMe: boolean): React.ReactNode => {
    if (!text) return "";
    const cleaned = text
      .replace(/```[\s\S]*?```/g, (m) => m.replace(/```[a-zA-Z]*\n?/g, "").replace(/```/g, ""))
      .replace(/`([^`]+)`/g, "$1")
      .replace(/\*\*([^*]+)\*\*/g, "$1")
      .replace(/__([^_]+)__/g, "$1")
      .replace(/\*([^*]+)\*/g, "$1")
      .replace(/_([^_]+)_/g, "$1")
      .replace(/~~([^~]+)~~/g, "$1")
      .replace(/^#+\s+/gm, "")
      .replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1 ($2)")
      .replace(/^>\s+/gm, "")
      .replace(/[*_`]/g, "");
    const emojiClass = isEmojiOnlyText(cleaned)
      ? "size-7 mx-0.5 align-middle"
      : "size-[1.25em] mx-[1px] align-[-0.22em]";
    return renderTextWithAppleEmojis(cleaned, emojiClass);
  };

  // Rút gọn & làm sạch Markdown của nội dung tin nhắn cho phần xem trước
  const cleanMessagePreviewText = (text?: string, maxLen = 60) => {
    if (!text) return "";
    const cleaned = text
      .replace(/```[\s\S]*?```/g, "[Mã code]")
      .replace(/`([^`]+)`/g, "$1")
      .replace(/\*\*([^*]+)\*\*/g, "$1")
      .replace(/\*([^*]+)\*/g, "$1")
      .replace(/__([^_]+)__/g, "$1")
      .replace(/_([^_]+)_/g, "$1")
      .replace(/#+\s?/g, "")
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .replace(/^[-*+]\s+/gm, "")
      .replace(/\n+/g, " ")
      .replace(/\s+/g, " ")
      .trim();

    const chars = Array.from(cleaned);
    if (chars.length > maxLen) {
      return chars.slice(0, maxLen).join("") + "...";
    }
    return cleaned;
  };

  const formatMessagePreview = (lastMessage?: ChatMessage): React.ReactNode => {
    if (!lastMessage) return "Chưa có tin nhắn nào";
    if (lastMessage.isDeleted) return "Tin nhắn đã bị xóa";

    const senderPrefix = lastMessage.senderId === currentUserId ? "Bạn: " : `${lastMessage.senderName}: `;
    const body = cleanMessagePreviewText(lastMessage.content, 55) || (lastMessage.attachments && lastMessage.attachments.length > 0 ? "[Tệp đính kèm]" : "");
    return renderTextWithAppleEmojis(`${senderPrefix}${body}`, "size-4 mx-[1px] align-[-0.18em]");
  };

  return (
    <div
      className="chat-workspace flex h-full w-full overflow-hidden rounded-none border-0 bg-surface-container-lowest shadow-none md:rounded-md md:border md:border-outline-variant"
      id="chat_tab_root"
    >

      {/* LEFT SIDEBAR: Conversations & Search */}
      <div className={`chat-sidebar flex w-80 shrink-0 flex-col border-r border-outline-variant bg-surface-container-lowest ${activeRoom ? "hidden md:flex" : "w-full flex"}`} id="chat_sidebar">

        {/* 1. SIDEBAR HEADER BLOCK */}
        <div className="shrink-0 border-b border-outline-variant bg-surface-container-lowest px-3 py-2.5">
          <div className="flex items-center gap-1.5">
            {/* Search bar */}
            <div className="relative min-w-0 flex-1">
              <input
                type="text"
                placeholder="Tìm kiếm"
                value={searchQuery}
                onChange={handleSearchChange}
                className="w-full rounded-md border border-transparent bg-surface py-1.5 pl-8 pr-7 text-sm font-normal text-on-surface outline-none transition-colors placeholder:text-on-surface-variant focus:border-primary focus:bg-surface-container-lowest"
                aria-label="Tìm kiếm cuộc trò chuyện, nhân sự"
              />
              <ChatSearchIcon className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-on-surface-variant" />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery("");
                    setShowUserResults(false);
                  }}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-on-surface-variant hover:text-on-surface"
                  aria-label="Xóa nội dung tìm kiếm"
                >
                  <X className="size-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            {/* Sound notification toggle */}
            <button
              type="button"
              onClick={() => {
                const next = !soundMuted;
                setSoundMuted(next);
                localStorage.setItem(CHAT_SOUND_MUTED_KEY, next ? "1" : "0");
                toast.info(next ? "Đã tắt âm báo tin nhắn" : "Đã bật âm báo tin nhắn");
              }}
              className={`flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-md transition-colors ${
                soundMuted
                  ? "text-on-surface-variant/60 hover:bg-surface-container-high hover:text-on-surface"
                  : "text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface"
              }`}
              title={soundMuted ? "Bật âm báo tin nhắn" : "Tắt âm báo tin nhắn"}
              aria-label={soundMuted ? "Bật âm báo tin nhắn" : "Tắt âm báo tin nhắn"}
            >
              {soundMuted ? <ChatSoundOffIcon className="size-4.5" /> : <ChatSoundOnIcon className="size-4.5" />}
            </button>

            {/* New conversation (direct / group) button */}
            <button
              type="button"
              onClick={() => setShowCreateGroupModal(true)}
              className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-on-surface-variant transition-colors hover:bg-surface-container-high hover:text-on-surface"
              title="Tạo cuộc trò chuyện mới"
              aria-label="Tạo cuộc trò chuyện mới"
            >
              <ChatNewRoomIcon className="size-4.5" />
            </button>
          </div>
        </div>

        {/* 2. SIDEBAR CONTENT LIST BLOCK */}
        <div className="flex-1 overflow-y-auto">
          {showUserResults ? (
            /* USER SEARCH RESULTS FOR DIRECT MESSAGING */
            <div className="divide-y divide-outline-variant/60">
              {/* 1. HỘI THOẠI & NHÓM TRÙNG KHỚP */}
              <div>
                <p className="px-3.5 py-2 text-[11px] font-semibold text-on-surface-variant">Cuộc trò chuyện & Nhóm</p>
                {filteredRooms.length === 0 ? (
                  <div className="flex flex-col items-center px-3 py-4 text-center">
                    <ChatEmptyIllustration kind="search" className="h-16 w-28" />
                    <p className="text-pretty text-xs text-on-surface-variant">Không tìm thấy cuộc trò chuyện nào</p>
                  </div>
                ) : (
                  filteredRooms.map((room) => {
                    const isSelected = activeRoom?._id === room._id;
                    const roomName = getRoomName(room);
                    const roomAvatar = getRoomAvatar(room);
                    const onlineStatus = getOtherUserStatus(room);
                    const unreadCount = room.unreadCount || 0;
                    const hasUnread = unreadCount > 0;

                    return (
                      <button
                        key={room._id}
                        type="button"
                        aria-current={isSelected ? "true" : undefined}
                        onClick={() => {
                          setActiveRoom(room);
                          setSearchQuery("");
                          setShowUserResults(false);
                        }}
                        className="chat-room-row group flex w-full cursor-pointer items-center gap-3 px-3.5 py-2.5 text-left"
                      >
                        <div className="relative size-10 shrink-0 overflow-hidden rounded-full border border-outline-variant/60 bg-surface">
                          {roomAvatar && roomAvatar !== "cloud-avatar" ? (
                            <img src={roomAvatar} alt={roomName} className="size-full object-cover" />
                          ) : (
                            <div className="flex size-full items-center justify-center bg-primary/10 font-semibold text-primary">
                              {roomAvatar === "cloud-avatar" ? (
                                <ChatCloudArtwork className="size-10" />
                              ) : room.isGroup ? (
                                <Users className="size-4.5" aria-hidden="true" />
                              ) : (
                                roomName.charAt(0).toUpperCase()
                              )}
                            </div>
                          )}
                          {!room.isGroup && room.members.length > 1 && onlineStatus && (
                            <div className={`absolute bottom-0 right-0 size-2.5 rounded-full border-2 border-surface-container-lowest ${onlineStatus === "online" ? "bg-emerald-500" : "bg-slate-300"}`} />
                          )}
                        </div>

                        <div className="min-w-0 flex-1">
                          <p className={`truncate ${hasUnread ? "font-semibold" : "font-medium"}`}>{roomName}</p>
                          <p className="truncate">
                            {room.isGroup ? `${room.members.length} thành viên` : "Trò chuyện cá nhân"}
                          </p>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>

              {/* 2. NHÂN VIÊN (BẮT ĐẦU CHAT MỚI) */}
              <div>
                <p className="px-3.5 py-2 text-[11px] font-semibold text-on-surface-variant">Tìm nhân viên (Chat mới)</p>
                {filteredCompanyUsers.length === 0 ? (
                  <div className="flex flex-col items-center px-3 py-4 text-center">
                    <ChatEmptyIllustration kind="people" className="h-16 w-28" />
                    <p className="text-pretty text-xs text-on-surface-variant">Không tìm thấy nhân sự phù hợp</p>
                  </div>
                ) : (
                  filteredCompanyUsers.map((user) => (
                    <button
                      key={user.uid}
                      type="button"
                      onClick={() => startPrivateChat(user)}
                      className="chat-user-row flex w-full cursor-pointer items-center gap-3 px-3.5 py-2.5 text-left"
                    >
                      <div className="relative size-10 shrink-0 overflow-hidden rounded-full border border-outline-variant/60 bg-primary/10">
                        {user.photoURL ? (
                          <img src={user.photoURL} alt={user.displayName} className="size-full object-cover" />
                        ) : (
                          <div className="flex size-full items-center justify-center text-xs font-semibold text-primary">
                            {user.displayName.charAt(0).toUpperCase()}
                          </div>
                        )}
                        <div className={`absolute bottom-0 right-0 size-2.5 rounded-full border-2 border-surface-container-lowest ${user.status === "online" ? "bg-emerald-500" : "bg-slate-300"}`} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate">{user.displayName}</p>
                        <p className="truncate">{user.email}</p>
                        {user.branchName && <p className="truncate text-primary">{user.branchName}</p>}
                      </div>
                      <ChevronRight className="size-4 shrink-0 text-on-surface-variant/60" aria-hidden="true" />
                    </button>
                  ))
                )}
              </div>
            </div>
          ) : (
            /* CONVERSATIONS LIST */
            <div>
              <div className="flex items-center justify-between border-b border-outline-variant/60 px-3.5 py-2">
                <span className="text-xs font-semibold text-primary">
                  Tất cả ({filteredRooms.length})
                </span>
              </div>

              {loadingRooms ? (
                <div className="flex flex-col items-center justify-center py-12 text-on-surface-variant">
                  <Loader2 className="mb-2 size-6 animate-spin text-primary" aria-hidden="true" />
                  <span className="text-xs font-medium">Đang tải cuộc trò chuyện...</span>
                </div>
              ) : filteredRooms.length === 0 ? (
                <div className="flex flex-col items-center justify-center px-4 py-10 text-center">
                  <ChatEmptyIllustration kind="message" className="mb-2 h-24 w-40" />
                  <p className="text-xs font-semibold text-on-surface">Chưa có cuộc trò chuyện nào</p>
                  <p className="mt-1 text-xs text-on-surface-variant">Tìm nhân viên ở ô tìm kiếm trên để bắt đầu nhắn tin hoặc tạo nhóm chat</p>
                </div>
              ) : (
                filteredRooms.map((room) => {
                  const isSelected = activeRoom?._id === room._id;
                  const roomName = getRoomName(room);
                  const roomAvatar = getRoomAvatar(room);
                  const onlineStatus = getOtherUserStatus(room);
                  const unreadCount = room.unreadCount || 0;
                  const hasUnread = unreadCount > 0;
                  const typingMembers = typingUsers[room._id] || [];

                  return (
                    <button
                      key={room._id}
                      type="button"
                      aria-current={isSelected ? "true" : undefined}
                      onClick={() => setActiveRoom(room)}
                      className="chat-room-row group flex w-full cursor-pointer items-center gap-3 px-3.5 py-2.5 text-left"
                    >
                      {/* Avatar */}
                      <div className="relative size-11 shrink-0 overflow-hidden rounded-full border border-outline-variant/60 bg-surface">
                        {roomAvatar && roomAvatar !== "cloud-avatar" ? (
                          <img src={roomAvatar} alt={roomName} className="size-full object-cover" />
                        ) : (
                          <div className="flex size-full items-center justify-center bg-primary/10 font-semibold text-primary">
                            {roomAvatar === "cloud-avatar" ? (
                              <ChatCloudArtwork className="size-11" />
                            ) : room.isGroup ? (
                              <Users className="size-5" aria-hidden="true" />
                            ) : (
                              roomName.charAt(0).toUpperCase()
                            )}
                          </div>
                        )}
                        {!room.isGroup && room.members.length > 1 && onlineStatus && (
                          <div className={`absolute bottom-0 right-0 size-2.5 rounded-full border-2 border-surface-container-lowest ${onlineStatus === "online" ? "bg-emerald-500" : "bg-slate-300"}`} />
                        )}
                      </div>

                      {/* Content */}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-2">
                          <p className={`truncate ${hasUnread ? "!font-semibold" : ""}`}>{roomName}</p>
                          {room.lastMessage && (
                            <span className="shrink-0 text-[11px] tabular-nums text-on-surface-variant">
                              {formatChatTime(new Date(room.lastMessage.createdAt))}
                            </span>
                          )}
                        </div>

                        {/* Last message / Typing indicator + pin / unread */}
                        <div className="mt-0.5 flex items-center justify-between gap-2">
                          {typingMembers.length > 0 ? (
                            <p className="truncate !text-primary font-medium">
                              {typingMembers.join(", ")} đang nhập...
                            </p>
                          ) : (
                            <p className={`truncate ${hasUnread ? "!font-medium !text-on-surface" : ""}`}>
                              {formatMessagePreview(room.lastMessage)}
                            </p>
                          )}

                          <div className="flex shrink-0 items-center gap-1.5">
                            {isRoomPinned(room) && (
                              <ChatPinIcon className="size-3.5 text-on-surface-variant/75" filled />
                            )}
                            {hasUnread && (
                              <span className="flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-primary px-1.5 text-[10px] font-semibold tabular-nums text-on-primary">
                                {unreadCount > 99 ? "99+" : unreadCount}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          )}
        </div>
      </div>


      {/* RIGHT CHAT AREA (MIDDLE WORKSPACE) */}
      <div
        className={`chat-main relative flex min-w-0 flex-1 flex-col bg-surface ${activeRoom ? "flex" : "hidden md:flex"}`}
        id="chat_box_area"
        onDragEnter={handleChatDragEnter}
        onDragOver={handleChatDragOver}
        onDragLeave={handleChatDragLeave}
        onDrop={handleChatDrop}
      >
        {activeRoom && isDraggingFiles && (
          <div className="pointer-events-none absolute inset-3 z-40 flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-primary bg-surface/90 text-center shadow-sm">
            <span className="flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary">
              <Upload className="size-6" aria-hidden="true" />
            </span>
            <p className="text-sm font-semibold text-on-surface">Thả tệp vào đây để gửi</p>
            <p className="text-xs text-on-surface-variant">Hỗ trợ ảnh, video và tài liệu</p>
          </div>
        )}
        {activeRoom ? (
          <>
            {/* CHAT HEADER BLOCK */}
            <div className="chat-room-header flex h-16 shrink-0 items-center justify-between border-b border-outline-variant bg-surface-container-lowest px-3 sm:px-4">
              <div className="flex min-w-0 flex-1 items-center gap-3">
                {/* Back button on mobile */}
                <button
                  type="button"
                  onClick={() => setActiveRoom(null)}
                  className="mr-0.5 rounded-md p-1.5 text-on-surface-variant transition-colors hover:bg-surface-container-high hover:text-on-surface md:hidden"
                  title="Quay lại"
                  aria-label="Quay lại danh sách trò chuyện"
                >
                  <ChevronLeft className="size-5" aria-hidden="true" />
                </button>

                <div className="relative size-10 shrink-0 overflow-hidden rounded-full border border-outline-variant/60 bg-surface">
                  {getRoomAvatar(activeRoom) && getRoomAvatar(activeRoom) !== "cloud-avatar" ? (
                    <img src={getRoomAvatar(activeRoom)} alt={getRoomName(activeRoom)} className="size-full object-cover" />
                  ) : (
                    <div className="flex size-full items-center justify-center bg-primary/10 font-semibold text-primary">
                      {getRoomAvatar(activeRoom) === "cloud-avatar" ? (
                        <ChatCloudArtwork className="size-10" />
                      ) : activeRoom.isGroup ? (
                        <Users className="size-5" aria-hidden="true" />
                      ) : (
                        getRoomName(activeRoom).charAt(0).toUpperCase()
                      )}
                    </div>
                  )}
                  {!activeRoom.isGroup && activeRoom.members.length > 1 && getOtherUserStatus(activeRoom) === "online" && (
                    <div className="absolute bottom-0 right-0 size-2.5 rounded-full border-2 border-surface-container-lowest bg-emerald-500" />
                  )}
                </div>
                <div className="min-w-0">
                  <h3 className="truncate text-base font-semibold text-on-surface" title={getRoomName(activeRoom)}>{getRoomName(activeRoom)}</h3>
                  <p className="truncate text-xs text-on-surface-variant">
                    {activeRoom.isGroup ? `${activeRoom.members.length} thành viên` : getOtherUserStatus(activeRoom) === "online" ? "Đang hoạt động" : "Ngoại tuyến"}
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                {/* Pin Room Button */}
                <button
                  type="button"
                  onClick={() => handleTogglePinRoom(activeRoom._id)}
                  className={`flex size-9 cursor-pointer items-center justify-center rounded-md transition-colors ${
                    isRoomPinned(activeRoom)
                      ? "bg-primary/10 text-primary"
                      : "text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface"
                  }`}
                  title={isRoomPinned(activeRoom) ? "Bỏ ghim cuộc trò chuyện này" : "Ghim cuộc trò chuyện lên đầu"}
                  aria-label={isRoomPinned(activeRoom) ? "Bỏ ghim cuộc trò chuyện này" : "Ghim cuộc trò chuyện lên đầu"}
                >
                  <ChatPinIcon className="size-4.5" filled={isRoomPinned(activeRoom)} />
                </button>

                {/* Search Button */}
                <button
                  type="button"
                  onClick={() => {
                    setShowSearchPanel((prev) => !prev);
                    if (!showSearchPanel) {
                      setShowRoomDetails(false);
                      setSearchMessageQuery("");
                      setSearchMessageType("all");
                      setSearchMessageResults([]);
                    }
                  }}
                  className={`flex size-9 cursor-pointer items-center justify-center rounded-md transition-colors ${
                    showSearchPanel
                      ? "bg-primary/10 text-primary"
                      : "text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface"
                  }`}
                  title="Tìm kiếm tin nhắn, file, link"
                  aria-label="Tìm kiếm tin nhắn, file, link"
                >
                  <ChatSearchIcon className="size-4.5" />
                </button>

                {/* Info Button */}
                <button
                  type="button"
                  onClick={() => {
                    setShowRoomDetails((prev) => !prev);
                    if (!showRoomDetails) {
                      setShowSearchPanel(false);
                    }
                  }}
                  className={`flex size-9 cursor-pointer items-center justify-center rounded-md transition-colors ${
                    showRoomDetails
                      ? "bg-primary/10 text-primary"
                      : "text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface"
                  }`}
                  title="Thông tin cuộc trò chuyện"
                  aria-label="Thông tin cuộc trò chuyện"
                >
                  <ChatSidePanelIcon className="size-4.5" />
                </button>
              </div>
            </div>

            {/* PINNED MESSAGE BAR */}
            {activeRoom.pinnedMessageIds && activeRoom.pinnedMessageIds.length > 0 && (() => {
              const pinnedList = activeRoom.pinnedMessageIds;
              const idx = Math.min(currentPinnedIndex, pinnedList.length - 1);
              const pinnedMsg = pinnedList[idx];
              if (!pinnedMsg) return null;

              const isObject = typeof pinnedMsg === "object" && pinnedMsg !== null;
              const senderName = isObject ? (pinnedMsg as any).senderName : "Thành viên";
              const contentText = isObject ? cleanMessagePreviewText((pinnedMsg as any).content, 80) || "[Đính kèm]" : "Nội dung tin nhắn";
              const msgId = isObject ? (pinnedMsg as any)._id : pinnedMsg;

              return (
                <div className="flex items-center justify-between bg-amber-50 border-b-2 border-amber-300 px-6 py-2.5 text-xs transition-all shadow-2xs">
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <Pin className="h-3.5 w-3.5 text-amber-600 shrink-0 transform rotate-45" />

                    {/* Navigation for multiple pinned messages */}
                    {pinnedList.length > 1 && (
                      <div className="flex items-center gap-1 shrink-0 bg-amber-100/60 rounded-lg p-0.5 mr-1 border border-amber-200/50">
                        <button
                          type="button"
                          onClick={() => setCurrentPinnedIndex((prev) => (prev - 1 + pinnedList.length) % pinnedList.length)}
                          className="p-0.5 hover:bg-amber-200/50 rounded-md text-amber-800 transition"
                        >
                          <ChevronLeft className="h-3.5 w-3.5" />
                        </button>
                        <span className="text-[10px] font-semibold text-amber-850 px-1 select-none">
                          {idx + 1}/{pinnedList.length}
                        </span>
                        <button
                          type="button"
                          onClick={() => setCurrentPinnedIndex((prev) => (prev + 1) % pinnedList.length)}
                          className="p-0.5 hover:bg-amber-200/50 rounded-md text-amber-800 transition"
                        >
                          <ChevronRight className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}

                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-amber-855 flex items-center gap-1.5">
                        <span>Tin nhắn đã ghim {pinnedList.length > 1 && `(${idx + 1}/${pinnedList.length})`}</span>
                      </p>
                      <p className="text-[11px] text-amber-700 truncate mt-0.5">
                        <strong>{senderName}:</strong> {renderTextWithAppleEmojis(contentText, "size-4 mx-[1px] align-[-0.18em]")}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0 ml-2">
                    <button
                      onClick={() => jumpToMessage(msgId)}
                      className="font-semibold text-indigo-600 hover:text-indigo-855 transition px-2 py-1 hover:bg-indigo-50/50 rounded-lg"
                    >
                      Xem
                    </button>
                    {(!activeRoom.isGroup || isGroupAdmin()) && (
                      <button
                        onClick={() => handleUnpinMessage(msgId)}
                        className="text-slate-400 hover:text-rose-600 transition p-1 hover:bg-slate-200/40 rounded-lg"
                        title="Bỏ ghim tin nhắn này"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })()}

            {/* CHAT BODY FLOW AND DETAILS SIDEBAR */}
            <div className="flex flex-1 overflow-hidden">

              {/* MESSAGES FLOW SCREEN */}
              <div className="flex flex-1 flex-col overflow-hidden relative">

                {/* Messages scroll box */}
                <div
                  ref={scrollContainerRef}
                  onScroll={handleScroll}
                  className="flex-1 overflow-y-auto p-3 sm:p-4 md:p-6"
                >
                  {loadingMore && (
                    <div className="flex items-center justify-center py-2 text-slate-400">
                      <Loader2 className="h-5 w-5 animate-spin text-indigo-600 mr-2" />
                      <span className="text-xs font-semibold">Đang tải tin nhắn cũ...</span>
                    </div>
                  )}
                  {loadingMessages ? (
                    <div className="flex h-full items-center justify-center text-slate-400">
                      <Loader2 className="h-8 w-8 animate-spin text-indigo-600" />
                    </div>
                  ) : messages.length === 0 ? (
                    <div className="flex h-full flex-col items-center justify-center px-4 text-center">
                      <ChatEmptyIllustration kind="message" className="mb-3 h-24 w-40 max-w-full" />
                      <p className="text-balance text-sm font-semibold text-on-surface">Bắt đầu cuộc trò chuyện</p>
                      <p className="mt-1 text-pretty text-sm font-normal text-on-surface-variant">Hãy gửi lời chào đầu tiên để làm quen nhé!</p>
                    </div>
                  ) : (
                    messages.map((msg, index) => {
                      const msgSenderId = typeof msg.senderId === "object" ? msg.senderId?._id : msg.senderId;
                      const isMe = msgSenderId === currentUserId;
                      const canPin = activeRoom && (!activeRoom.isGroup || isGroupAdmin());
                      const isPinned = activeRoom && activeRoom.pinnedMessageIds?.some(pinned => {
                        const pinnedId = typeof pinned === "object" ? pinned?._id : pinned;
                        return pinnedId === msg._id;
                      });

                      // Hiển thị ngày nếu tin nhắn trước đó ở ngày khác
                      const showDateHeader =
                        index === 0 ||
                        !isSameChatDay(new Date(msg.createdAt), new Date(messages[index - 1].createdAt));

                      const prevMsg = index > 0 ? messages[index - 1] : null;
                      const nextMsg = index < messages.length - 1 ? messages[index + 1] : null;

                      const prevMsgSenderId = prevMsg ? (typeof prevMsg.senderId === "object" ? prevMsg.senderId?._id : prevMsg.senderId) : null;
                      const nextMsgSenderId = nextMsg ? (typeof nextMsg.senderId === "object" ? nextMsg.senderId?._id : nextMsg.senderId) : null;

                      const isPrevSameSender = prevMsg &&
                        !showDateHeader &&
                        (prevMsgSenderId === msgSenderId) &&
                        (Math.abs(new Date(msg.createdAt).getTime() - new Date(prevMsg.createdAt).getTime()) < 60 * 1000);

                      const isNextSameSender = nextMsg &&
                        isSameChatDay(new Date(nextMsg.createdAt), new Date(msg.createdAt)) &&
                        (nextMsgSenderId === msgSenderId) &&
                        (Math.abs(new Date(nextMsg.createdAt).getTime() - new Date(msg.createdAt).getTime()) < 60 * 1000);

                       const showSenderName = !isMe && activeRoom.isGroup && !isPrevSameSender;
                       const showAvatar = !isMe && !isPrevSameSender;
                       const hasTextBubble = Boolean(msg.content || msg.replyTo);

                       return (
                         <div key={msg._id} className={`flex flex-col ${index === 0 ? "" : isPrevSameSender ? "mt-1" : "mt-3"}`}>
                           {showDateHeader && (
                             <div className="my-3.5 flex justify-center">
                               <span className="chat-date-pill rounded-full px-3 py-0.5 text-[11px] font-medium tabular-nums">
                                 {formatChatLongDate(new Date(msg.createdAt))}
                               </span>
                             </div>
                           )}

                           <div id={`msg-${msg._id}`} className={`group/msg flex w-full items-start gap-2.5 ${isMe ? "justify-end" : "justify-start"}`}>
                             {/* Sender Avatar */}
                             {!isMe && (
                               showAvatar ? (
                                 <div className="mt-0.5 flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-full border border-outline-variant/60 bg-surface-container-lowest">
                                   {msg.senderPhoto ? (
                                     <img src={msg.senderPhoto} alt={msg.senderName} className="size-full object-cover" />
                                   ) : (
                                     <div className="flex size-full items-center justify-center bg-primary/10 text-xs font-semibold text-primary">
                                       {msg.senderName.charAt(0).toUpperCase()}
                                     </div>
                                   )}
                                 </div>
                               ) : (
                                 <div className="w-9 shrink-0" />
                               )
                             )}

                        {!msg.isDeleted && (
                          <div
                            inert={Boolean(outbox[msg._id])}
                            style={outbox[msg._id] ? { display: "none" } : undefined}
                            className={`relative flex shrink-0 items-center gap-1 self-end mb-2 transition-opacity ${
                              moreMenuFor === msg._id
                                ? "opacity-100"
                                : "lg:opacity-0 lg:group-hover/msg:opacity-100 lg:group-focus-within/msg:opacity-100"
                            } ${isMe ? "order-first" : "order-last"}`}
                          >
                            {/* 1. Trả lời */}
                            <button
                              type="button"
                              onClick={() => {
                                setMoreMenuFor(null);
                                setReplyingMessage(msg);
                              }}
                              aria-label="Trả lời tin nhắn"
                              className="flex size-7 cursor-pointer items-center justify-center rounded-full border border-outline-variant/80 bg-surface-container-lowest text-on-surface-variant shadow-xs transition-colors hover:bg-surface hover:text-primary focus-visible:outline-2 focus-visible:outline-primary"
                              title="Trả lời"
                            >
                              <ChatQuoteIcon className="size-3.5" />
                            </button>

                            {/* 2. Chuyển tiếp / Chia sẻ */}
                            <button
                              type="button"
                              onClick={() => {
                                setMoreMenuFor(null);
                                setSharingMessage(msg);
                              }}
                              aria-label="Chia sẻ tin nhắn"
                              className="flex size-7 cursor-pointer items-center justify-center rounded-full border border-outline-variant/80 bg-surface-container-lowest text-on-surface-variant shadow-xs transition-colors hover:bg-surface hover:text-primary focus-visible:outline-2 focus-visible:outline-primary"
                              title="Chia sẻ / Chuyển tiếp"
                            >
                              <ChatForwardIcon className="size-3.5" />
                            </button>

                            {/* 3. Thêm tùy chọn (...) */}
                            {(Boolean(msg.content) || canPin || isMe || isGroupAdmin()) && (
                              <div className="relative">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setMoreMenuFor((prev) => (prev === msg._id ? null : msg._id));
                                  }}
                                  aria-label="Thêm tùy chọn"
                                  aria-expanded={moreMenuFor === msg._id}
                                  className={`flex size-7 cursor-pointer items-center justify-center rounded-full border border-outline-variant/80 bg-surface-container-lowest shadow-xs transition-colors hover:bg-surface hover:text-primary focus-visible:outline-2 focus-visible:outline-primary ${
                                    moreMenuFor === msg._id ? "text-primary" : "text-on-surface-variant"
                                  }`}
                                  title="Thêm"
                                >
                                  <ChatMoreIcon className="size-3.5" />
                                </button>

                                {moreMenuFor === msg._id && (
                                  <>
                                    <div
                                      className="fixed inset-0 z-20"
                                      onClick={() => setMoreMenuFor(null)}
                                      aria-hidden="true"
                                    />
                                    <div
                                      role="menu"
                                      className={`absolute bottom-9 z-30 min-w-[176px] overflow-hidden rounded-xl border border-outline-variant bg-surface-container-lowest py-1 shadow-lg ${
                                        isMe ? "right-0" : "left-0"
                                      }`}
                                    >
                                      {msg.content && (
                                        <button
                                          type="button"
                                          role="menuitem"
                                          onClick={() => {
                                            setMoreMenuFor(null);
                                            void copyMessageContent(msg.content);
                                          }}
                                          className="flex w-full cursor-pointer items-center gap-2.5 px-3.5 py-2 text-left text-xs font-medium text-on-surface transition-colors hover:bg-surface"
                                        >
                                          <Copy className="size-4 shrink-0 text-on-surface-variant" aria-hidden="true" />
                                          <span>Sao chép</span>
                                        </button>
                                      )}

                                      {canPin && (
                                        <button
                                          type="button"
                                          role="menuitem"
                                          onClick={() => {
                                            setMoreMenuFor(null);
                                            if (isPinned) handleUnpinMessage(msg._id);
                                            else handlePinMessage(msg._id);
                                          }}
                                          className="flex w-full cursor-pointer items-center gap-2.5 px-3.5 py-2 text-left text-xs font-medium text-on-surface transition-colors hover:bg-surface"
                                        >
                                          <ChatPinIcon className="size-4 shrink-0 text-on-surface-variant" filled={Boolean(isPinned)} />
                                          <span>{isPinned ? "Bỏ ghim tin nhắn" : "Ghim tin nhắn"}</span>
                                        </button>
                                      )}

                                      {isMe && msg.content && (
                                        <button
                                          type="button"
                                          role="menuitem"
                                          onClick={() => {
                                            setMoreMenuFor(null);
                                            startEditMessage(msg);
                                          }}
                                          className="flex w-full cursor-pointer items-center gap-2.5 px-3.5 py-2 text-left text-xs font-medium text-on-surface transition-colors hover:bg-surface"
                                        >
                                          <Edit3 className="size-4 shrink-0 text-on-surface-variant" aria-hidden="true" />
                                          <span>Sửa tin nhắn</span>
                                        </button>
                                      )}

                                      {(isMe || isGroupAdmin()) && (
                                        <>
                                          <div className="my-1 border-t border-outline-variant/60" />
                                          <button
                                            type="button"
                                            role="menuitem"
                                            onClick={() => {
                                              setMoreMenuFor(null);
                                              handleDeleteMessage(msg._id);
                                            }}
                                            className="flex w-full cursor-pointer items-center gap-2.5 px-3.5 py-2 text-left text-xs font-medium text-error transition-colors hover:bg-error-container/20"
                                          >
                                            <Trash2 className="size-4 shrink-0" aria-hidden="true" />
                                            <span>Thu hồi tin nhắn</span>
                                          </button>
                                        </>
                                      )}
                                    </div>
                                  </>
                                )}
                              </div>
                            )}
                          </div>
                        )}

                            {/* Message content block */}
                            <div className="min-w-0 max-w-[68%] sm:max-w-[70%]">
                              {/* Sender Name in group */}
                              {/* Sender Name in group */}
                              {showSenderName && (
                                <div className="flex items-center gap-1.5 ml-1 mb-1">
                                  <span className="text-[10px] font-semibold text-slate-500">
                                    {msg.senderName}
                                  </span>
                                  {getMsgSenderRole(msg) === "admin" && (
                                    <span className="rounded bg-amber-50 border border-amber-200 px-1 py-0.2 text-[8px] font-bold text-amber-700 uppercase leading-none">
                                      Trưởng phòng
                                    </span>
                                  )}
                                  {getMsgSenderRole(msg) === "deputy" && (
                                    <span className="rounded bg-indigo-50 border border-indigo-200 px-1 py-0.2 text-[8px] font-bold text-indigo-700 uppercase leading-none">
                                      Phó phòng
                                    </span>
                                  )}
                                </div>
                              )}

                              {/* Bubble */}
                              {hasTextBubble && (
                              <div
                                data-own-message={isMe}
                                className="chat-message-bubble px-3.5 py-2.5 text-sm"
                              >
                                {/* Quoted / Replied message */}
                                {msg.replyTo && (
                                  <div
                                    onClick={() => {
                                      const repliedId = typeof msg.replyTo === "object" ? msg.replyTo._id : msg.replyTo;
                                      jumpToMessage(repliedId);
                                    }}
                                    className="mb-2 max-w-full cursor-pointer truncate rounded-md border-l-2 border-primary bg-primary/10 px-2.5 py-1.5 text-xs text-on-surface transition-colors hover:bg-primary/15"
                                  >
                                    <p className="truncate font-semibold">
                                      {typeof msg.replyTo === "object" ? msg.replyTo.senderName : "Tin nhắn cũ"}
                                    </p>
                                    <p className="mt-0.5 truncate text-on-surface-variant">
                                      {typeof msg.replyTo === "object" ? renderTextWithAppleEmojis(msg.replyTo.content || "[Tệp đính kèm]", "size-4 mx-[1px] align-[-0.18em]") : "Xem tin nhắn gốc"}
                                    </p>
                                  </div>
                                )}

                                {/* Text */}
                                {msg.content && <p className="whitespace-pre-wrap break-words leading-relaxed">{formatMessageContent(msg.content, isMe)}</p>}

                                {/* Xem trước liên kết (URL đầu tiên) */}
                                {!msg.isDeleted && msg.content && (() => {
                                  const urlMatch = msg.content.match(/https?:\/\/[^\s]+/);
                                  if (!urlMatch) return null;
                                  const cleanUrl = urlMatch[0].replace(/[.,;:!?)\]}"']+$/, "");
                                  return <LinkPreviewCard url={cleanUrl} onDark={false} />;
                                })()}

                                {/* Timestamp inside bubble (last bubble in group) */}
                                {!isNextSameSender && (
                                  <div className="mt-1.5 flex items-center gap-1.5 text-[11px] tabular-nums text-on-surface-variant">
                                    <span>{formatChatTime(new Date(msg.createdAt))}</span>
                                    {msg.editedAt && !msg.isDeleted && (
                                      <span className="italic">· đã sửa</span>
                                    )}
                                  </div>
                                )}
                              </div>
                              )}
                                {/* Attachments */}
                                {msg.attachments && msg.attachments.length > 0 && (() => {
                                  const isOutboxUploading = Boolean(outbox[msg._id] && !outbox[msg._id].error);
                                  const isUploadFailed = Boolean(outbox[msg._id]?.error);

                                  return (
                                  <div className="relative mt-2 space-y-2" aria-busy={isOutboxUploading}>
                                    {msg.attachments.map((file, idx) => (
                                      <div key={idx} className="relative">
                                      {(() => {
                                      const isImage = file.type.startsWith("image/") && Boolean(file.url);
                                      const isVideo = file.type.startsWith("video/") && Boolean(file.url);

                                      if (isImage) {
                                        return (
                                          <button
                                            key={idx}
                                            type="button"
                                            disabled={isUploadFailed}
                                            onClick={(e) => {
                                              e.preventDefault();
                                              if (isUploadFailed) return;
                                              setPreviewAttachment(file);
                                            }}
                                            aria-label={isUploadFailed ? `Tệp tải lên lỗi: ${file.name}` : `Xem trước ${file.name}`}
                                            title={isUploadFailed ? `Tệp tải lên lỗi: ${file.name}` : undefined}
                                            className={`block max-w-[360px] overflow-hidden rounded-xl border text-left shadow-xs transition-opacity ${
                                              isUploadFailed
                                                ? "cursor-not-allowed border-outline-variant/50 bg-surface-container-high opacity-50 grayscale"
                                                : "cursor-pointer border-outline-variant/70 bg-surface-container-lowest hover:opacity-95"
                                            }`}
                                          >
                                            <img src={file.url} alt={file.name} className="max-h-72 w-full object-cover" />
                                          </button>
                                        );
                                      }

                                      if (isVideo) {
                                        return (
                                          <button
                                            key={idx}
                                            type="button"
                                            disabled={isUploadFailed}
                                            onClick={(e) => {
                                              e.preventDefault();
                                              if (isUploadFailed) return;
                                              setPreviewAttachment(file);
                                            }}
                                            aria-label={isUploadFailed ? `Tệp tải lên lỗi: ${file.name}` : `Xem trước ${file.name}`}
                                            title={isUploadFailed ? `Tệp tải lên lỗi: ${file.name}` : undefined}
                                            className={`group relative block max-w-full overflow-hidden rounded-lg border border-outline-variant/70 bg-black/5 text-left transition ${
                                              isUploadFailed
                                                ? "cursor-not-allowed opacity-50 grayscale"
                                                : "cursor-pointer hover:opacity-90"
                                            }`}
                                          >
                                            <video src={file.url} className="max-h-48 w-full object-cover pointer-events-none" />
                                            <div className={`absolute inset-0 flex items-center justify-center bg-black/30 transition ${isUploadFailed ? "" : "group-hover:bg-black/45"}`}>
                                              <span className={`flex size-10 items-center justify-center rounded-full bg-white/95 text-slate-800 shadow-md transition-transform ${isUploadFailed ? "" : "group-hover:scale-110"}`}>
                                                <ChatPlayIcon className="size-4 translate-x-0.5" />
                                              </span>
                                            </div>
                                          </button>
                                        );
                                      }

                                      // Audio rendering
                                      if (file.type.startsWith("audio/") && file.url) {
                                        return (
                                          <div
                                            key={idx}
                                            aria-disabled={isUploadFailed || undefined}
                                            className={`w-[min(280px,calc(100vw-7rem))] max-w-full rounded-xl overflow-hidden border bg-surface-container-lowest ${
                                              isMe ? "border-primary/30" : "border-outline-variant"
                                            } ${isUploadFailed ? "pointer-events-none opacity-50 grayscale" : ""}`}
                                          >
                                            <audio
                                              controls={!isUploadFailed}
                                              preload="metadata"
                                              src={file.url}
                                              onLoadedMetadata={(e) => {
                                                const el = e.currentTarget;
                                                if (el.duration === Infinity || Number.isNaN(el.duration)) {
                                                  const resetToStart = () => {
                                                    el.removeEventListener("timeupdate", resetToStart);
                                                    el.currentTime = 0;
                                                  };
                                                  el.addEventListener("timeupdate", resetToStart);
                                                  el.currentTime = 1e101;
                                                }
                                              }}
                                              className="block h-10 w-full max-w-full"
                                              style={{ colorScheme: "normal" }}
                                            />
                                          </div>
                                        );
                                      }

                                      const { Icon: AttachmentIcon, color: attachmentIconColor } = getFileIcon(file.type, file.name);

                                      return (
                                        <div
                                          key={idx}
                                          className={`flex w-[min(320px,calc(100vw-6rem))] max-w-full items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left shadow-2xs transition-colors ${
                                            isUploadFailed
                                              ? "border-outline-variant/60 bg-surface-container-high text-on-surface-variant opacity-60 grayscale"
                                              : `border-outline-variant bg-surface-container-lowest text-on-surface ${isOutboxUploading ? "" : "hover:bg-surface-container-high"}`
                                          }`}
                                        >
                                          <button
                                            type="button"
                                            disabled={isUploadFailed}
                                            onClick={(e) => {
                                              e.preventDefault();
                                              if (isUploadFailed) return;
                                              setPreviewAttachment(file);
                                            }}
                                            aria-label={isUploadFailed ? `Không thể xem trước tệp lỗi ${file.name}` : `Xem trước ${file.name}`}
                                            title={isUploadFailed ? `Tệp tải lên lỗi: ${file.name}` : `Xem trước ${file.name}`}
                                            className={`flex min-w-0 flex-1 items-center gap-2.5 text-left focus-visible:outline-2 focus-visible:outline-primary ${
                                              isUploadFailed ? "cursor-not-allowed" : "cursor-pointer"
                                            }`}
                                          >
                                            <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-surface">
                                              <AttachmentIcon
                                                aria-hidden="true"
                                                className={`size-5 shrink-0 ${isUploadFailed ? "text-on-surface-variant" : attachmentIconColor}`}
                                              />
                                            </span>
                                            <div className="min-w-0 flex-1">
                                              <p className={`truncate text-xs font-semibold ${isUploadFailed ? "text-on-surface-variant" : "text-on-surface"}`}>{file.name}</p>
                                              <p className="mt-0.5 text-[11px] tabular-nums text-on-surface-variant">
                                                {Boolean(file.size) ? formatBytes(file.size) : ""}
                                                {isOutboxUploading ? (file.size ? " · Đang tải lên..." : "Đang tải lên...") : ""}
                                                {isUploadFailed ? (file.size ? " · Tải lên lỗi" : "Tải lên lỗi") : ""}
                                              </p>
                                              {isOutboxUploading && (
                                                <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-surface-container-high">
                                                  <div className="h-full w-2/3 animate-pulse rounded-full bg-primary motion-reduce:animate-none" />
                                                </div>
                                              )}
                                            </div>
                                          </button>
                                          {isOutboxUploading && (
                                            <div role="status" aria-label="Đang gửi tệp" className="relative flex size-8 shrink-0 items-center justify-center">
                                              <span
                                                aria-hidden="true"
                                                className="pointer-events-none absolute inset-0 rounded-full border-2 border-primary/25 border-t-primary animate-spin motion-reduce:animate-none"
                                              />
                                              <button
                                                type="button"
                                                onClick={(e) => {
                                                  e.stopPropagation();
                                                  handleCancelFileUpload(msg._id);
                                                }}
                                                aria-label={`Hủy tải lên ${file.name}`}
                                                title={`Hủy tải lên ${file.name}`}
                                                className="relative z-10 flex size-6 cursor-pointer items-center justify-center rounded-full text-on-surface-variant transition-colors hover:bg-error/10 hover:text-error focus-visible:outline-2 focus-visible:outline-primary"
                                              >
                                                <X className="size-3.5" aria-hidden="true" />
                                              </button>
                                            </div>
                                          )}
                                        </div>
                                      );
                                      })()}
                                    {isOutboxUploading && (file.type.startsWith("image/") || file.type.startsWith("video/") || file.type.startsWith("audio/")) && (
                                      <div role="status" aria-label="Đang gửi tệp" className="absolute inset-0 flex items-center justify-center rounded-xl bg-surface/40">
                                        <span className="flex size-12 items-center justify-center rounded-full bg-surface-container-lowest text-primary shadow-sm">
                                          <Loader2 className="size-8 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                                        </span>
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            handleCancelFileUpload(msg._id);
                                          }}
                                          aria-label={`Hủy tải lên ${file.name}`}
                                          title={`Hủy tải lên ${file.name}`}
                                          className="absolute top-2 right-2 flex size-7 cursor-pointer items-center justify-center rounded-full bg-surface-container-lowest/90 text-on-surface shadow-sm transition-colors hover:bg-error hover:text-white focus-visible:outline-2 focus-visible:outline-primary"
                                        >
                                          <X className="size-4" aria-hidden="true" />
                                        </button>
                                      </div>
                                    )}
                                      </div>
                                    ))}
                                  </div>
                                  );
                                })()}
                                {outbox[msg._id]?.error && (
                                  <div
                                    role="alert"
                                    className="mt-2 rounded-lg border border-error/30 bg-error-container/20 px-3 py-2 text-xs text-on-surface"
                                  >
                                    <div className="flex items-start gap-2">
                                      <AlertCircle className="mt-0.5 size-3.5 shrink-0 text-error" aria-hidden="true" />
                                      <p className="min-w-0 flex-1 break-words text-pretty leading-relaxed">Chưa gửi được tệp. {outbox[msg._id].error}</p>
                                    </div>
                                    <div className="mt-2 flex items-center gap-2 pl-5.5">
                                      {(msg.attachments || []).every((att) => Boolean(att.url) && (!att.url.startsWith("blob:") || localFiles.current.has(att.url))) && (
                                        <button
                                          type="button"
                                          onClick={() => void sendAttachmentMessage(msg)}
                                          className="cursor-pointer rounded-md bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary transition-colors hover:bg-primary/20 focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50"
                                        >
                                          Thử lại
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        onClick={() => dismissFailedOutboxMessage(msg)}
                                        className="cursor-pointer rounded-md px-2 py-1 text-xs font-medium text-on-surface-variant transition-colors hover:bg-surface-container-high hover:text-on-surface focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50"
                                      >
                                        Xóa
                                      </button>
                                    </div>
                                  </div>
                                )}

                              {/* Reaction summary pill (👍 ❤️ 3) + Corner Like button (hover shows 6 Apple-style reactions) */}
                              {!msg.isDeleted && !outbox[msg._id] && (() => {
                                const grouped: Record<string, { count: number; mine: boolean }> = {};
                                let totalCount = 0;
                                let myReaction: string | null = null;
                                (msg.reactions || []).forEach((r) => {
                                  const cur = grouped[r.emoji] || { count: 0, mine: false };
                                  cur.count += 1;
                                  totalCount += 1;
                                  if (r.userId === currentUserId) {
                                    cur.mine = true;
                                    myReaction = r.emoji;
                                  }
                                  grouped[r.emoji] = cur;
                                });
                                const topEmojis = Object.entries(grouped)
                                  .sort((a, b) => b[1].count - a[1].count)
                                  .slice(0, 3)
                                  .map(([emoji]) => emoji);
                                const hasReactions = totalCount > 0;
                                return (
                                  <div className="relative z-10 -mt-3 flex items-center justify-end gap-1.5 px-1">
                                    {hasReactions && (
                                      <button
                                        type="button"
                                        onClick={() => handleReact(msg._id, myReaction || topEmojis[0])}
                                        title="Nhấn để bật/tắt cảm xúc"
                                        className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border border-outline-variant/80 bg-surface-container-lowest px-2 text-xs text-on-surface shadow-xs transition-colors hover:bg-surface"
                                      >
                                        <span className="flex items-center -space-x-0.5">
                                          {topEmojis.map((emoji) => (
                                            <AppleEmojiImg key={emoji} emoji={emoji} className="size-3.5" />
                                          ))}
                                        </span>
                                        <span className="text-[11px] font-medium tabular-nums text-on-surface-variant">{totalCount}</span>
                                      </button>
                                    )}

                                    {/* Corner Like trigger: hover reveals 6 glossy Apple-style reactions, click toggles 👍 */}
                                    <div
                                      className="group/react relative"
                                      onMouseEnter={() => setReactionPickerFor(msg._id)}
                                      onMouseLeave={() => setReactionPickerFor((prev) => (prev === msg._id ? null : prev))}
                                    >
                                      <div
                                        className={`absolute bottom-full right-0 z-30 hidden pb-2 group-hover/react:flex group-focus-within/react:flex ${
                                          reactionPickerFor === msg._id ? "!flex" : ""
                                        }`}
                                      >
                                        <div className="flex items-center gap-1.5 rounded-full border border-outline-variant/80 bg-surface-container-lowest px-2.5 py-1.5 shadow-lg">
                                          {QUICK_REACTIONS.map((emoji) => (
                                            <button
                                              key={emoji}
                                              type="button"
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                handleReact(msg._id, emoji);
                                              }}
                                              aria-label={`Thả cảm xúc ${emoji}`}
                                              className="flex size-7 cursor-pointer items-center justify-center rounded-full transition-transform duration-150 hover:scale-125"
                                            >
                                              <AppleEmojiImg emoji={emoji} className="size-6" />
                                            </button>
                                          ))}
                                        </div>
                                      </div>

                                      <button
                                        type="button"
                                        onClick={() => handleReact(msg._id, myReaction || "👍")}
                                        aria-label="Thả cảm xúc"
                                        title="Thích / Rê chuột để chọn cảm xúc"
                                        className={`flex size-6.5 cursor-pointer items-center justify-center rounded-full border border-outline-variant/80 bg-surface-container-lowest text-on-surface-variant shadow-xs transition-all hover:text-primary ${
                                          hasReactions || reactionPickerFor === msg._id
                                            ? "opacity-100"
                                            : "lg:opacity-0 lg:group-hover/msg:opacity-100 lg:group-focus-within/msg:opacity-100"
                                        }`}
                                      >
                                        {myReaction ? (
                                          <AppleEmojiImg emoji={myReaction} className="size-4" />
                                        ) : (
                                          <ChatLikeOutlineIcon className="size-3.5" />
                                        )}
                                      </button>
                                    </div>
                                  </div>
                                );
                              })()}

                              {/* Time (for attachment-only messages) & Read status pill under bubble */}
                              {!isNextSameSender && (
                                <div className={`mt-1.5 flex items-center gap-1.5 ${isMe ? "justify-end" : "justify-start"}`}>
                                  {!hasTextBubble && (
                                    <span className="chat-status-pill rounded-full px-2 py-0.5 text-[11px] font-medium tabular-nums">
                                      {formatChatTime(new Date(msg.createdAt))}
                                    </span>
                                  )}
                                  {isMe && !outbox[msg._id] && (
                                    <span className="chat-status-pill inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium">
                                      {msg.readBy.length >= activeRoom.members.length ? (
                                        <>
                                          <ChatDoubleCheckIcon className="size-3.5" />
                                          <span>Đã xem</span>
                                        </>
                                      ) : (
                                        <>
                                          <ChatCheckIcon className="size-3" />
                                          <span>Đã gửi</span>
                                        </>
                                      )}
                                    </span>
                                  )}
                                </div>
                              )}

                            </div>

                          </div>
                        </div>
                      );
                    })
                  )}
                  {pendingVoiceUploads
                    .filter((item) => item.roomId === activeRoom._id)
                    .map((item) => (
                      <div key={item.id} className="mt-3 mb-1 flex items-center justify-end gap-2.5" role="status" aria-live="polite">
                        <span
                          className="inline-flex items-center justify-center text-primary"
                          aria-label="Đang gửi tin nhắn thoại"
                          title="Đang gửi..."
                        >
                          <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                        </span>
                        <div className="w-[min(280px,calc(100vw-7rem))] max-w-full overflow-hidden rounded-xl border border-primary/30 bg-surface-container-lowest opacity-80">
                          <audio
                            controls
                            preload="metadata"
                            src={item.previewUrl}
                            onLoadedMetadata={(e) => {
                              const el = e.currentTarget;
                              if (el.duration === Infinity || Number.isNaN(el.duration)) {
                                const resetToStart = () => {
                                  el.removeEventListener("timeupdate", resetToStart);
                                  el.currentTime = 0;
                                };
                                el.addEventListener("timeupdate", resetToStart);
                                el.currentTime = 1e101;
                              }
                            }}
                            className="block h-10 w-full max-w-full"
                            style={{ colorScheme: "normal" }}
                          />
                        </div>
                      </div>
                    ))}
                  <div ref={messageEndRef} />
                </div>

                {/* Floating Typing Indicator overlay */}
                {typingUsers[activeRoom._id]?.length > 0 && (
                  <div className="absolute bottom-4 left-4 md:left-6 rounded-full bg-white/90 border border-gray-100 px-4 py-2 shadow-lg backdrop-blur-sm z-10 flex items-center gap-2">
                    <span className="text-xs font-semibold text-[#00ADFC]">
                      {typingUsers[activeRoom._id].join(", ")} đang nhập
                    </span>
                    <div className="flex gap-1">
                      <span className="h-1.5 w-1.5 bg-[#00ADFC] rounded-full animate-bounce" style={{ animationDelay: "0ms" }} />
                      <span className="h-1.5 w-1.5 bg-[#00ADFC] rounded-full animate-bounce" style={{ animationDelay: "150ms" }} />
                      <span className="h-1.5 w-1.5 bg-[#00ADFC] rounded-full animate-bounce" style={{ animationDelay: "300ms" }} />
                    </div>
                  </div>
                )}

                {/* Đang tải tin cũ để nhảy tới */}
                {jumpingToMessage && (
                  <div className="absolute top-4 left-1/2 -translate-x-1/2 z-10 flex items-center gap-2 rounded-full bg-white/95 border border-slate-200 px-4 py-2 shadow-lg backdrop-blur-sm">
                    <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
                    <span className="text-xs font-semibold text-slate-600">Đang tìm tin nhắn...</span>
                  </div>
                )}

                {/* Nút cuộn xuống cuối + báo tin nhắn mới */}
                {(!isNearBottom || newMsgCount > 0) && (
                  <button
                    type="button"
                    onClick={handleScrollToBottomClick}
                    className={`absolute bottom-4 right-4 md:right-6 z-10 inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-full bg-primary text-on-primary shadow-md transition-colors hover:bg-primary/90 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                      newMsgCount > 0 ? "h-9 px-3.5" : "size-9"
                    }`}
                    title="Cuộn xuống tin mới nhất"
                    aria-label="Cuộn xuống tin mới nhất"
                  >
                    <ChevronDown className={newMsgCount > 0 ? "size-4 shrink-0" : "size-5 shrink-0"} aria-hidden="true" />
                    {newMsgCount > 0 && (
                      <span className="text-xs font-semibold tabular-nums">
                        {newMsgCount > 99 ? "99+" : newMsgCount} tin nhắn mới
                      </span>
                    )}
                  </button>
                )}
              </div>

              {/* DETAILS SIDEBAR PANEL */}
              {showRoomDetails && (
                <div className="absolute inset-y-0 right-0 z-20 w-full md:relative md:w-72 shrink-0 border-l-2 border-slate-300 bg-white overflow-y-auto flex flex-col justify-between" id="chat_details_panel">
                  {/* Mobile details close header */}
                  <div className="p-4 border-b-2 border-slate-300 flex items-center justify-between md:hidden shrink-0 bg-white">
                    <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2">
                      <Info className="h-4 w-4 text-indigo-600" />
                      Chi tiết hội thoại
                    </h3>
                    <button
                      type="button"
                      onClick={() => setShowRoomDetails(false)}
                      className="text-gray-400 hover:text-gray-600 rounded-lg p-1 hover:bg-slate-100 transition"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  {/* Tab bar: Info vs Settings (chỉ Admin nhóm mới thấy Settings) */}
                  {activeRoom.isGroup && isGroupAdmin() && (
                    <div className="flex border-b-2 border-slate-300 bg-white">
                      <button
                        onClick={() => setShowGroupSettings(false)}
                        className={`flex-1 py-3 text-xs font-semibold transition ${!showGroupSettings ? "text-indigo-600 border-b-2 border-indigo-600" : "text-gray-400 hover:text-slate-600"}`}
                      >
                        Thông tin
                      </button>
                      <button
                        onClick={() => {
                          setShowGroupSettings(true);
                          setEditingGroupName(activeRoom.name || "");
                        }}
                        className={`flex-1 py-3 text-xs font-semibold transition flex items-center justify-center gap-1.5 ${showGroupSettings ? "text-indigo-600 border-b-2 border-indigo-600" : "text-gray-400 hover:text-slate-600"}`}
                      >
                        <Settings className="h-3.5 w-3.5" />
                        Cài đặt
                      </button>
                    </div>
                  )}

                  <div className="flex-1 p-5 overflow-y-auto">

                    {/* ======================== GROUP SETTINGS PANEL ======================== */}
                    {showGroupSettings && activeRoom.isGroup && isGroupAdmin() ? (
                      <div className="space-y-5">
                        {/* Avatar nhóm */}
                        <div className="flex flex-col items-center text-center">
                          <div className="relative h-20 w-20 rounded-2xl bg-slate-100 overflow-hidden border-2 border-dashed border-indigo-200 mb-2 shadow-md">
                            {getRoomAvatar(activeRoom) ? (
                              <img src={getRoomAvatar(activeRoom)} alt={getRoomName(activeRoom)} className="h-full w-full object-cover" />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center font-bold text-xl text-slate-600">
                                <Users className="h-8 w-8 text-slate-400" />
                              </div>
                            )}
                            {savingGroupSettings && (
                              <div className="absolute inset-0 bg-black/40 flex items-center justify-center">
                                <Loader2 className="h-5 w-5 text-white animate-spin" />
                              </div>
                            )}
                          </div>
                          <input
                            type="file"
                            accept="image/*"
                            ref={groupAvatarUploadRef}
                            onChange={handleGroupAvatarUpload}
                            className="hidden"
                          />
                          <button
                            onClick={() => groupAvatarUploadRef.current?.click()}
                            disabled={savingGroupSettings}
                            className="text-xs font-semibold text-indigo-600 hover:text-indigo-800 flex items-center gap-1.5 transition disabled:opacity-50"
                          >
                            <Camera className="h-3.5 w-3.5" />
                            Thay ảnh đại diện
                          </button>
                        </div>

                        {/* Đổi tên nhóm */}
                        <div>
                          <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1.5">Tên nhóm</label>
                          <input
                            type="text"
                            value={editingGroupName}
                            onChange={(e) => setEditingGroupName(e.target.value)}
                            onKeyDown={(e) => { if (e.key === "Enter") handleSaveGroupSettings(); }}
                            placeholder="Nhập tên nhóm..."
                            maxLength={60}
                            className="w-full rounded-xl border border-gray-200 bg-slate-50 px-3 py-2.5 text-sm outline-none focus:border-indigo-400 focus:bg-white transition"
                          />
                          <button
                            onClick={handleSaveGroupSettings}
                            disabled={savingGroupSettings || !editingGroupName.trim() || editingGroupName.trim() === activeRoom.name}
                            className="mt-2 w-full flex items-center justify-center gap-2 rounded-xl bg-indigo-600 py-2.5 text-xs font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-50 active:scale-95"
                          >
                            {savingGroupSettings ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                            Lưu tên nhóm
                          </button>
                        </div>

                        {/* Cài đặt quyền nhắn tin */}
                        <div className="border-t border-gray-100 pt-4">
                          <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1.5">Cài đặt quyền nhắn tin</label>
                          <div className="flex items-center justify-between p-2 rounded-xl hover:bg-slate-50 transition">
                            <span className="text-xs text-slate-600 font-medium">Chỉ Trưởng/Phó phòng nhắn tin</span>
                            <button
                              type="button"
                              onClick={async () => {
                                if (savingGroupSettings) return;
                                setSavingGroupSettings(true);
                                try {
                                  const updatedRoom = await internalChatService.updateRoom(activeRoom._id, {
                                    onlyAdminsCanMessage: !activeRoom.onlyAdminsCanMessage,
                                  });
                                  toast.success("Đã cập nhật quyền gửi tin nhắn.");
                                  setActiveRoom(updatedRoom);
                                  setRooms((prev) => prev.map((r) => (r._id === updatedRoom._id ? updatedRoom : r)));
                                } catch (error: any) {
                                  toast.error(error.message || "Lỗi cập nhật quyền.");
                                } finally {
                                  setSavingGroupSettings(false);
                                }
                              }}
                              disabled={savingGroupSettings}
                              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                                activeRoom.onlyAdminsCanMessage ? "bg-indigo-600" : "bg-slate-200"
                              }`}
                            >
                              <span
                                className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                                  activeRoom.onlyAdminsCanMessage ? "translate-x-5" : "translate-x-0"
                                }`}
                              />
                            </button>
                          </div>
                        </div>


                      </div>
                    ) : (
                      <>
                        {/* ======================== INFO PANEL (default) ======================== */}
                        {/* Header info */}
                        <div className="flex flex-col items-center text-center pb-5 border-b border-gray-100">
                          <div className="relative h-16 w-16 rounded-2xl bg-slate-100 overflow-hidden border border-gray-200 mb-3 shadow-md">
                            {getRoomAvatar(activeRoom) && getRoomAvatar(activeRoom) !== "cloud-avatar" ? (
                              <img src={getRoomAvatar(activeRoom)} alt={getRoomName(activeRoom)} className="h-full w-full object-cover" />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center font-bold text-xl text-slate-600 bg-indigo-50">
                                {getRoomAvatar(activeRoom) === "cloud-avatar" ? (
                                  <ChatCloudArtwork className="size-12" />
                                ) : activeRoom.isGroup ? (
                                  <Users className="h-7 w-7 text-slate-500" />
                                ) : (
                                  getRoomName(activeRoom).charAt(0).toUpperCase()
                                )}
                              </div>
                            )}
                          </div>
                          <h4 className="font-bold text-slate-800 text-base">{getRoomName(activeRoom)}</h4>
                          <p className="text-xs text-gray-400 mt-1">
                            {activeRoom.isGroup ? "Phòng chat nhóm" : "Phòng chat riêng 1-1"}
                          </p>
                        </div>

                        {/* Member list */}
                        {activeRoom.isGroup && (
                          <div className="mt-5">
                            <div className="flex items-center justify-between mb-3">
                              <h5 className="text-xs font-bold text-slate-500 uppercase tracking-wider">Thành viên ({activeRoom.members.length})</h5>
                              {isGroupAdmin() && (
                                <button
                                  onClick={() => {
                                    setMembersToAdd([]);
                                    setShowAddMemberModal(true);
                                  }}
                                  className="text-xs font-bold text-indigo-600 flex items-center gap-0.5 hover:text-indigo-800"
                                >
                                  <Plus className="h-3 w-3" /> Thêm
                                </button>
                              )}
                            </div>

                            <div className="space-y-2">
                              {activeRoom.members.map((member) => {
                                const userObj = typeof member.userId === "object" ? member.userId : {} as any;
                                const memId = (userObj._id || userObj.uid || member.userId) as string;
                                const isMemMe = memId === currentUserId;

                                return (
                                  <div key={memId} className="flex items-center justify-between p-1.5 rounded-xl hover:bg-slate-50 transition">
                                    <div className="flex items-center gap-2.5 min-w-0">
                                      <div className="relative h-8 w-8 rounded-lg bg-slate-100 overflow-hidden shrink-0">
                                        {userObj.photoURL ? (
                                          <img src={userObj.photoURL} alt={userObj.displayName} className="h-full w-full object-cover" />
                                        ) : (
                                          <div className="flex h-full w-full items-center justify-center font-bold text-xs text-slate-600">
                                            {userObj.displayName?.charAt(0).toUpperCase() || "?"}
                                          </div>
                                        )}
                                      </div>
                                      <div className="min-w-0">
                                        <p className="text-xs font-semibold text-slate-700 truncate">
                                          {userObj.displayName || "Thành viên"} {isMemMe && "(Bạn)"}
                                        </p>
                                        <p className="text-[10px] text-gray-400 truncate">{userObj.email || ""}</p>
                                      </div>
                                    </div>
                                    <div className="flex items-center gap-1.5 shrink-0">
                                      {member.role === "admin" ? (
                                        <span className="rounded-md bg-amber-50 border border-amber-100 px-1 py-0.5 text-[8px] font-bold text-amber-600 uppercase">
                                          Trưởng phòng
                                        </span>
                                      ) : member.role === "deputy" ? (
                                        <span className="rounded-md bg-indigo-50 border border-indigo-100 px-1 py-0.5 text-[8px] font-bold text-indigo-600 uppercase">
                                          Phó phòng
                                        </span>
                                      ) : null}
                                      {isGroupAdmin() && !isMemMe && (
                                        <button
                                          onClick={() => handleUpdateMemberRole(memId, member.userId.displayName, member.role === "deputy" ? "member" : "deputy")}
                                          className={`p-1 transition rounded-lg ${member.role === "deputy" ? "text-indigo-600 hover:bg-indigo-50" : "text-slate-400 hover:text-indigo-600 hover:bg-slate-100"}`}
                                          title={member.role === "deputy" ? "Hạ cấp xuống Thành viên thường" : "Thăng cấp làm Phó phòng"}
                                        >
                                          <ShieldCheck className="h-3.5 w-3.5" />
                                        </button>
                                      )}
                                      {isGroupAdmin() && !isMemMe && (
                                        <button
                                          onClick={() => handleRemoveMember(memId)}
                                          className="p-1 text-gray-400 hover:text-rose-600 transition rounded-lg hover:bg-rose-50"
                                          title="Xóa khỏi nhóm"
                                        >
                                          <X className="h-3.5 w-3.5" />
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </>
                    )}

                    {/* Actions buttons - luôn hiển thị ở cuối sidebar */}
                    <div className="mt-6 border-t border-gray-100 pt-4 space-y-2">
                      {activeRoom.isGroup ? (
                        <>
                          <button
                            onClick={handleLeaveGroup}
                            className="flex w-full items-center justify-center gap-2 rounded-xl border border-rose-200 bg-rose-50/50 py-2.5 text-xs font-semibold text-rose-600 transition hover:bg-rose-50 active:scale-95"
                          >
                            <LogOut className="h-4 w-4" />
                            Rời khỏi nhóm
                          </button>
                          {isGroupAdmin() && (
                            <button
                              onClick={handleDeleteGroup}
                              className="flex w-full items-center justify-center gap-2 rounded-xl border border-red-300 bg-red-600 py-2.5 text-xs font-semibold text-white transition hover:bg-red-700 active:scale-95"
                            >
                              <Trash2 className="h-4 w-4" />
                              Giải tán nhóm
                            </button>
                          )}
                        </>
                      ) : (
                        <p className="text-[11px] text-center text-gray-400 leading-normal">
                          Mọi thông tin trong đoạn hội thoại này đều được bảo mật và cô lập trong doanh nghiệp của bạn.
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* SEARCH SIDEBAR PANEL (Zalo-like search) */}
              {showSearchPanel && (
                <div className="absolute inset-y-0 right-0 z-20 w-full md:relative md:w-80 shrink-0 border-l-2 border-slate-300 bg-white overflow-hidden flex flex-col" id="chat_search_panel">
                  {/* Header */}
                  <div className="p-4 border-b-2 border-slate-300 flex items-center justify-between bg-white shrink-0">
                    <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2">
                      <Search className="h-4 w-4 text-indigo-600" />
                      Tìm kiếm trong phòng
                    </h3>
                    <button
                      onClick={() => setShowSearchPanel(false)}
                      className="text-gray-400 hover:text-gray-600 rounded-lg p-1 hover:bg-slate-100 transition"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  {/* Input Search */}
                  <div className="p-3 border-b-2 border-slate-300 bg-white/40">
                    <div className="relative">
                      <input
                        type="text"
                        placeholder="Tìm tin nhắn, tên file, link..."
                        value={searchMessageQuery}
                        onChange={(e) => setSearchMessageQuery(e.target.value)}
                        className="w-full rounded-xl border border-slate-300 bg-white py-2 pl-8 pr-3 text-xs outline-none focus:border-indigo-600 focus:ring-4 focus:ring-indigo-500/10 transition"
                      />
                      <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
                    </div>
                  </div>

                  {/* Filter Tabs */}
                  <div className="flex border-b-2 border-slate-300 bg-white text-[11px] font-semibold text-slate-500 overflow-x-auto shrink-0 scrollbar-none">
                    {[
                      { id: "all", label: "Tất cả" },
                      { id: "text", label: "Tin nhắn" },
                      { id: "media", label: "Ảnh/Video" },
                      { id: "file", label: "File" },
                      { id: "link", label: "Link" },
                    ].map((tab) => (
                      <button
                        key={tab.id}
                        onClick={() => setSearchMessageType(tab.id as any)}
                        className={`flex-1 py-3 text-center transition border-b-2 whitespace-nowrap px-1 ${searchMessageType === tab.id
                            ? "text-indigo-600 border-indigo-600 font-bold"
                            : "border-transparent hover:text-slate-800"
                          }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  {/* Search Results */}
                  <div className="flex-1 p-3 overflow-y-auto space-y-3 bg-slate-50/30">
                    {searchingMessages ? (
                      <div className="flex flex-col items-center justify-center py-12 text-slate-400">
                        <Loader2 className="h-5 w-5 animate-spin text-indigo-600 mb-2" />
                        <span className="text-[11px] font-semibold">Đang tìm kiếm...</span>
                      </div>
                    ) : searchMessageResults.length === 0 ? (
                      <div className="flex flex-col items-center py-10 text-center">
                        <ChatEmptyIllustration kind="search" className="mb-1 h-24 w-40 max-w-full" />
                        <p className="text-pretty text-xs text-on-surface-variant">Không tìm thấy kết quả phù hợp</p>
                      </div>
                    ) : (
                      searchMessageResults.map((msg) => {
                        const hasAttachments = msg.attachments && msg.attachments.length > 0;
                        const initial = msg.senderName?.charAt(0)?.toUpperCase() || "?";
                        return (
                          <button
                            key={msg._id}
                            type="button"
                            onClick={() => jumpToMessage(msg._id)}
                            className="w-full text-left group flex gap-3 p-3 rounded-xl bg-white border border-slate-300 hover:border-indigo-400 hover:bg-indigo-50/30 shadow-xs hover:shadow-sm transition-all duration-150"
                          >
                            {/* Avatar */}
                            <div className="h-8 w-8 shrink-0 rounded-lg overflow-hidden border border-slate-200 mt-0.5">
                              {msg.senderPhoto ? (
                                <img src={msg.senderPhoto} alt={msg.senderName} className="h-full w-full object-cover" />
                              ) : (
                                <div className="flex h-full w-full items-center justify-center bg-[#00adfc] text-xs font-bold text-white">
                                  {initial}
                                </div>
                              )}
                            </div>

                            {/* Content */}
                            <div className="flex-1 min-w-0">
                              {/* Header row */}
                              <div className="flex items-baseline justify-between gap-1 mb-0.5">
                                <span className="text-[11px] font-bold text-slate-700 truncate">{msg.senderName}</span>
                                <span className="text-[9px] text-slate-400 shrink-0">
                                  {formatChatShortDate(new Date(msg.createdAt))}
                                  {" "}
                                  {formatChatTime(new Date(msg.createdAt))}
                                </span>
                              </div>

                              {/* Message text preview */}
                              {msg.content && (
                                <p className="text-[11px] text-slate-500 leading-snug line-clamp-2 break-words">
                                  {renderTextWithAppleEmojis(cleanMessagePreviewText(msg.content, 120), "size-4 mx-[1px] align-[-0.18em]")}
                                </p>
                              )}

                              {/* Attachments preview */}
                              {hasAttachments && (
                                <div className="mt-1.5 flex flex-wrap gap-1.5">
                                  {msg.attachments!.map((file, idx) => {
                                    const isImage = file.type.startsWith("image/");
                                    const isVideo = file.type.startsWith("video/");
                                    if (isImage) {
                                      return (
                                        <div
                                          key={idx}
                                          onClick={(e) => { e.stopPropagation(); setPreviewAttachment(file); }}
                                          className="h-12 w-12 rounded-lg overflow-hidden border border-slate-200 cursor-pointer hover:opacity-85 transition shrink-0"
                                        >
                                          <img src={file.url} alt={file.name} className="h-full w-full object-cover" />
                                        </div>
                                      );
                                    }
                                    if (isVideo) {
                                      return (
                                        <div
                                          key={idx}
                                          onClick={(e) => { e.stopPropagation(); setPreviewAttachment(file); }}
                                          className="relative h-12 w-12 rounded-lg overflow-hidden border border-slate-200 cursor-pointer hover:opacity-85 transition shrink-0"
                                        >
                                          <video src={file.url} className="h-full w-full object-cover pointer-events-none" />
                                          <span className="absolute inset-0 flex items-center justify-center bg-black/30 text-white">
                                            <ChatPlayIcon className="size-3.5 translate-x-0.5" />
                                          </span>
                                        </div>
                                      );
                                    }
                                    return (
                                      <div
                                        key={idx}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setPreviewAttachment(file);
                                        }}
                                        title={`Xem trước ${file.name}`}
                                        className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-surface-container-low hover:bg-surface-container-high border border-outline-variant transition-colors cursor-pointer"
                                      >
                                        <FileIcon aria-hidden="true" className="size-3 text-on-surface-variant shrink-0" />
                                        <span className="text-[11px] font-medium text-on-surface truncate max-w-[110px]">{file.name}</span>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* CHAT INPUT AREA */}
            <div className="chat-composer relative border-t border-outline-variant bg-surface-container-lowest">
              {canUserMessage ? (
                <>
                  {/* Gợi ý @mention thành viên (nhóm) */}
                  {mention && mentionCandidates.length > 0 && (
                    <div className="mx-3 mt-2 overflow-hidden rounded-xl border border-outline-variant bg-surface-container-lowest shadow-lg">
                      <div className="border-b border-outline-variant/60 px-3 py-1.5 text-[11px] font-semibold text-on-surface-variant">
                        Nhắc đến thành viên
                      </div>
                      <div className="max-h-48 overflow-y-auto">
                        {mentionCandidates.map((u: any) => (
                          <button
                            key={u._id}
                            type="button"
                            onClick={() => insertMention(u.displayName)}
                            className="flex w-full cursor-pointer items-center gap-2.5 px-3 py-2 text-left transition-colors hover:bg-surface"
                          >
                            <div className="size-7 shrink-0 overflow-hidden rounded-full border border-outline-variant/60 bg-surface">
                              {u.photoURL ? (
                                <img src={u.photoURL} alt={u.displayName} className="size-full object-cover" />
                              ) : (
                                <div className="flex size-full items-center justify-center text-[11px] font-semibold text-primary">
                                  {u.isSpecialAll ? (
                                    <Users className="size-4" aria-hidden="true" />
                                  ) : (
                                    (u.displayName || "?").charAt(0).toUpperCase()
                                  )}
                                </div>
                              )}
                            </div>
                            <span className="truncate text-sm font-medium text-on-surface">
                              {u.isSpecialAll ? (
                                <span className="font-semibold text-primary">@all (Nhắc cả nhóm)</span>
                              ) : (
                                u.displayName
                              )}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {editingMessage && (
                    <div className="mx-3 mt-2 flex items-center justify-between rounded-lg border border-amber-200/70 bg-amber-50/80 px-3 py-2 text-xs">
                      <div className="flex min-w-0 flex-1 items-center gap-2">
                        <Edit3 className="size-3.5 shrink-0 text-amber-600" aria-hidden="true" />
                        <div className="mr-2 min-w-0 flex-1">
                          <p className="font-semibold text-amber-700">Đang sửa tin nhắn</p>
                          <p className="mt-0.5 truncate text-on-surface-variant">{editingMessage.content}</p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={cancelEdit}
                        aria-label="Hủy sửa tin nhắn"
                        className="rounded-md p-1 text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface"
                        title="Hủy sửa (Esc)"
                      >
                        <X className="size-4" aria-hidden="true" />
                      </button>
                    </div>
                  )}

                  {replyingMessage && (
                    <div className="mx-3 mt-2 flex items-center justify-between rounded-lg border-l-2 border-primary bg-primary/10 px-3 py-2 text-xs">
                      <div className="flex min-w-0 flex-1 items-center gap-2">
                        <CornerUpLeft className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                        <div className="mr-2 min-w-0 flex-1">
                          <p className="font-semibold text-on-surface">
                            Đang trả lời {replyingMessage.senderName}
                          </p>
                          <p className="mt-0.5 truncate text-on-surface-variant">
                            {replyingMessage.content || (replyingMessage.attachments && replyingMessage.attachments.length > 0 ? "[Tệp đính kèm]" : "")}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setReplyingMessage(null)}
                        aria-label="Hủy trả lời"
                        className="rounded-md p-1 text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface"
                      >
                        <X className="size-4" aria-hidden="true" />
                      </button>
                    </div>
                  )}

                  {/* Attachments preview tray (Zalo-style staging before send) */}
                  {attachments.length > 0 && (
                    <div className="border-b border-outline-variant/60 bg-surface/60 px-3 py-2.5" aria-label="Danh sách tệp chờ gửi">
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <span className="text-xs font-medium tabular-nums text-on-surface-variant">
                          Đã chọn {attachments.length} tệp
                        </span>
                        <button
                          type="button"
                          onClick={clearStagedAttachments}
                          className="cursor-pointer rounded px-1.5 py-0.5 text-xs font-medium text-on-surface-variant transition-colors hover:bg-surface-container-high hover:text-on-surface focus-visible:outline-2 focus-visible:outline-primary"
                        >
                          Xóa tất cả
                        </button>
                      </div>
                      <div className="flex max-h-40 flex-wrap gap-2 overflow-y-auto pt-1 pr-1">
                        {attachments.map((file, idx) => {
                          const isImage = file.type?.startsWith("image/");
                          const isVideo = file.type?.startsWith("video/");
                          const { Icon: StagedIcon, color: stagedColor } = getFileIcon(file.type, file.name);
                          return (
                            <div
                              key={`${file.url}-${idx}`}
                              className={`group relative shrink-0 rounded-xl border border-outline-variant bg-surface-container-lowest ${
                                isImage || isVideo ? "size-20" : "flex h-20 w-44 items-center gap-2.5 px-2.5 py-2"
                              }`}
                            >
                              {isImage ? (
                                <button
                                  type="button"
                                  onClick={() => setPreviewAttachment(file)}
                                  aria-label={`Xem trước ${file.name}`}
                                  title={file.name}
                                  className="block size-full cursor-pointer overflow-hidden rounded-[11px] focus-visible:outline-2 focus-visible:outline-primary"
                                >
                                  <img src={file.url} alt={file.name} className="size-full object-cover" />
                                </button>
                              ) : isVideo ? (
                                <button
                                  type="button"
                                  onClick={() => setPreviewAttachment(file)}
                                  aria-label={`Xem trước ${file.name}`}
                                  title={file.name}
                                  className="relative block size-full cursor-pointer overflow-hidden rounded-[11px] bg-slate-900 focus-visible:outline-2 focus-visible:outline-primary"
                                >
                                  <video src={file.url} muted className="size-full object-cover opacity-90" />
                                  <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/20 text-[10px] font-medium text-white">
                                    Video
                                  </span>
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setPreviewAttachment(file)}
                                  aria-label={`Xem trước ${file.name}`}
                                  title={file.name}
                                  className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left focus-visible:outline-2 focus-visible:outline-primary"
                                >
                                  <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-surface">
                                    <StagedIcon className={`size-4.5 ${stagedColor}`} aria-hidden="true" />
                                  </span>
                                  <span className="min-w-0 flex-1">
                                    <span className="line-clamp-2 block text-xs font-medium leading-snug text-on-surface">{file.name}</span>
                                    {Boolean(file.size) && (
                                      <span className="mt-0.5 block text-[10px] tabular-nums text-on-surface-variant">{formatBytes(file.size)}</span>
                                    )}
                                  </span>
                                </button>
                              )}
                              <button
                                type="button"
                                aria-label={`Bỏ tệp ${file.name}`}
                                title={`Bỏ tệp ${file.name}`}
                                onClick={() => removeStagedAttachment(idx)}
                                className="absolute -top-1.5 -right-1.5 z-10 flex size-5 cursor-pointer items-center justify-center rounded-full border border-outline-variant bg-surface-container-lowest text-on-surface-variant shadow-xs transition-colors hover:border-rose-300 hover:bg-rose-50 hover:text-rose-600 focus-visible:outline-2 focus-visible:outline-primary"
                              >
                                <X className="size-3" aria-hidden="true" />
                              </button>
                            </div>
                          );
                        })}
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          aria-label="Thêm tệp đính kèm"
                          title="Thêm tệp đính kèm"
                          className="flex size-20 shrink-0 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-outline-variant bg-surface-container-lowest text-on-surface-variant transition-colors hover:border-primary hover:bg-primary/5 hover:text-primary focus-visible:outline-2 focus-visible:outline-primary"
                        >
                          <Plus className="size-5" aria-hidden="true" />
                          <span className="text-[10px] font-medium">Thêm</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Emoji Picker Popover (Zalo-style: clean header + Apple emoji image grid + custom SVG category bar) */}
                  {showStickerPicker && (
                    <div className="absolute bottom-full right-3 z-30 mb-2 w-[332px] max-w-[calc(100vw-1.5rem)] overflow-hidden rounded-xl border border-outline-variant bg-surface-container-lowest shadow-lg">
                      <div className="flex items-center border-b border-outline-variant/70 px-3">
                        <span className="border-b-2 border-primary px-3 py-2.5 text-xs font-semibold tracking-wide text-primary">
                          EMOJI
                        </span>
                      </div>
                      <div className="px-3 pt-2.5 pb-1 text-xs font-semibold text-on-surface">
                        {EMOJI_CATEGORIES[activeEmojiCategoryTab].title}
                      </div>

                      {/* Apple-style Emoji Grid */}
                      <div className="grid max-h-60 grid-cols-8 gap-1 overflow-y-auto px-2.5 pb-2.5 pt-1">
                        {EMOJI_CATEGORIES[activeEmojiCategoryTab].emojis.map((emoji, i) => (
                          <button
                            key={`${emoji}-${i}`}
                            type="button"
                            onClick={() => handleSelectEmoji(emoji)}
                            className="flex size-9 cursor-pointer items-center justify-center rounded-lg transition-transform duration-100 hover:scale-115 hover:bg-surface"
                          >
                            <AppleEmojiImg emoji={emoji} className="size-6" />
                          </button>
                        ))}
                      </div>

                      {/* Category Tabs with custom-drawn SVG icons */}
                      <div className="flex items-center justify-between border-t border-outline-variant/70 bg-surface-container-lowest px-1.5">
                        {EMOJI_CATEGORIES.map((cat, idx) => (
                          <button
                            key={cat.title}
                            type="button"
                            onClick={() => setActiveEmojiCategoryTab(idx)}
                            className={`flex h-9 flex-1 cursor-pointer items-center justify-center border-b-2 transition-colors ${
                              activeEmojiCategoryTab === idx
                                ? "border-primary text-primary"
                                : "border-transparent text-on-surface-variant hover:text-on-surface"
                            }`}
                            title={cat.title}
                            aria-label={cat.title}
                          >
                            <ChatEmojiCategoryIcon index={idx} className="size-4.5" />
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <form onSubmit={handleSendMessage} className="flex flex-col">
                    <input
                      type="file"
                      multiple
                      aria-label="Chọn các tệp đính kèm"
                      ref={fileInputRef}
                      onChange={handleFileUpload}
                      className="hidden"
                    />

                    {/* Row 1: Compact flat toolbar (ONLY existing tools) */}
                    {!isRecording && (
                      <div className="flex items-center gap-1.5 border-b border-outline-variant/60 px-3 py-1.5">
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="flex size-9 cursor-pointer items-center justify-center rounded-md text-on-surface-variant transition-colors hover:bg-surface-container-high hover:text-on-surface"
                          title="Đính kèm tài liệu, ảnh, video"
                          aria-label="Đính kèm tài liệu, ảnh, video"
                        >
                          <ChatAttachIcon className="size-5.5" />
                        </button>

                        <button
                          type="button"
                          onClick={startVideoRecording}
                          disabled={uploadingVideo}
                          className="flex size-9 cursor-pointer items-center justify-center rounded-md text-on-surface-variant transition-colors hover:bg-surface-container-high hover:text-on-surface disabled:opacity-50"
                          title="Ghi hình gửi tin nhắn video"
                          aria-label="Ghi hình gửi tin nhắn video"
                        >
                          {uploadingVideo ? <Loader2 className="size-5.5 animate-spin" aria-hidden="true" /> : <ChatVideoIcon className="size-5.5" />}
                        </button>

                        <button
                          type="button"
                          onClick={startRecording}
                          className="flex size-9 cursor-pointer items-center justify-center rounded-md text-on-surface-variant transition-colors hover:bg-surface-container-high hover:text-on-surface"
                          title="Ghi âm tin nhắn thoại"
                          aria-label="Ghi âm tin nhắn thoại"
                        >
                          <ChatMicIcon className="size-5.5" />
                        </button>
                      </div>
                    )}

                    {/* Row 2: Borderless input + Emoji + Send */}
                    <div className="flex items-center gap-2 px-3 py-2">
                      {isRecording ? (
                        <div className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 sm:gap-3">
                          <span className="relative flex size-3 shrink-0">
                            <span className="absolute inline-flex size-full animate-ping rounded-full bg-rose-400 opacity-75" />
                            <span className="relative inline-flex size-3 rounded-full bg-rose-500" />
                          </span>
                          <span className="min-w-0 flex-1 truncate text-sm font-semibold tabular-nums text-rose-600">
                            <span className="hidden sm:inline">Đang ghi... </span>{Math.floor(recordingSeconds / 60).toString().padStart(2, "0")}:{(recordingSeconds % 60).toString().padStart(2, "0")}
                          </span>
                          <button type="button" onClick={cancelRecording} aria-label="Hủy ghi âm" className="text-on-surface-variant transition-colors hover:text-rose-600" title="Hủy">
                            <X className="size-4.5" aria-hidden="true" />
                          </button>
                        </div>
                      ) : (
                        <textarea
                          ref={messageInputRef}
                          rows={1}
                          placeholder={`Nhập @, tin nhắn tới ${getRoomName(activeRoom)}`}
                          value={messageInput}
                          onChange={handleInputChange}
                          onPaste={(e) => {
                            const pastedFiles = Array.from(e.clipboardData?.files || []);
                            if (pastedFiles.length > 0) {
                              e.preventDefault();
                              stageSelectedFiles(pastedFiles);
                            }
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" && !e.shiftKey) {
                              if (mention && mentionCandidates.length > 0) {
                                e.preventDefault();
                                insertMention(mentionCandidates[0].displayName);
                                return;
                              }
                              e.preventDefault();
                              handleSendMessage(e as unknown as React.FormEvent);
                            } else if (e.key === "Tab") {
                              if (mention && mentionCandidates.length > 0) {
                                e.preventDefault();
                                insertMention(mentionCandidates[0].displayName);
                              }
                            } else if (e.key === "Escape") {
                              if (mention) {
                                e.preventDefault();
                                setMention(null);
                              } else if (editingMessage) {
                                e.preventDefault();
                                cancelEdit();
                              } else if (showStickerPicker) {
                                e.preventDefault();
                                setShowStickerPicker(false);
                              }
                            }
                          }}
                          className="max-h-[120px] min-w-0 flex-1 resize-none py-1.5 text-sm leading-relaxed text-on-surface outline-none placeholder:text-on-surface-variant"
                          aria-label="Nhập tin nhắn"
                        />
                      )}

                      {!isRecording && (
                        <button
                          type="button"
                          onClick={() => setShowStickerPicker((p) => !p)}
                          className={`flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-md transition-colors ${
                            showStickerPicker
                              ? "bg-primary/10 text-primary"
                              : "text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface"
                          }`}
                          title="Chọn emoji"
                          aria-label="Chọn emoji"
                        >
                          <ChatEmojiIcon className="size-6" />
                        </button>
                      )}

                      {isRecording ? (
                        <button
                          type="button"
                          onClick={stopRecording}
                          disabled={uploadingAudio}
                          className="flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-md bg-rose-500 text-white transition-colors hover:bg-rose-600 disabled:opacity-60"
                          title="Gửi tin nhắn thoại"
                          aria-label="Gửi tin nhắn thoại"
                        >
                          {uploadingAudio ? <Loader2 className="size-5.5 animate-spin" aria-hidden="true" /> : <ChatSendIcon className="size-5.5" />}
                        </button>
                      ) : (
                        <button
                          type="submit"
                          disabled={!messageInput.trim() && attachments.length === 0}
                          aria-label="Gửi tin nhắn"
                          title="Gửi tin nhắn"
                          className={`flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-md transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                            messageInput.trim() || attachments.length > 0
                              ? "text-primary hover:bg-primary/10"
                              : "text-on-surface-variant"
                          }`}
                        >
                          <ChatSendIcon className="size-6" />
                        </button>
                      )}
                    </div>
                  </form>
                </>
              ) : (
                <div className="flex items-center justify-center gap-2 px-4 py-3 text-center">
                  <ChatSoundOffIcon className="size-4 shrink-0 text-on-surface-variant" />
                  <span className="text-xs font-medium text-on-surface-variant">
                    Chỉ Trưởng phòng hoặc Phó phòng mới được phép gửi tin nhắn trong nhóm này.
                  </span>
                </div>
              )}
            </div>
          </>
        ) : (
          /* UNSELECTED STATE DISPLAY */
          <div className="relative flex flex-1 flex-col items-center justify-center bg-surface p-6 text-center">
            <div className="chat-welcome relative z-10 flex max-w-sm flex-col items-center rounded-md border border-outline-variant bg-surface-container-lowest p-8 shadow-xs">
              <ChatWelcomeArtwork className="mb-4 h-32 w-44 text-primary" />
              <h3 className="text-balance text-lg font-semibold text-on-surface">Chào mừng đến với Trò chuyện!</h3>
              <p className="mt-2.5 text-pretty text-sm font-normal leading-relaxed text-on-surface-variant">
                Chọn một phòng trò chuyện từ danh sách bên trái hoặc tìm kiếm thành viên trong công ty của bạn để bắt đầu nhắn tin bảo mật thời gian thực.
              </p>
            </div>
          </div>
        )}
      </div>

      {/* MODAL: VIDEO RECORDING */}
      {isVideoRecording && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl bg-white p-4 shadow-2xl">
            <div className="relative overflow-hidden rounded-xl bg-black">
              <video
                ref={attachVideoPreview}
                muted
                playsInline
                autoPlay
                className="w-full max-h-[60vh] object-contain"
              />
              <div className="absolute top-3 left-3 flex items-center gap-2 rounded-full bg-black/50 px-3 py-1.5">
                <span className="relative flex h-2.5 w-2.5">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75" />
                  <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-rose-500" />
                </span>
                <span className="text-xs font-bold text-white tabular-nums">
                  {Math.floor(videoSeconds / 60).toString().padStart(2, "0")}:{(videoSeconds % 60).toString().padStart(2, "0")}
                </span>
              </div>
            </div>
            <div className="mt-4 flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={cancelVideoRecording}
                className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-50 transition active:scale-95"
              >
                <X className="h-4 w-4" />
                Hủy
              </button>
              <button
                type="button"
                onClick={stopVideoRecording}
                className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-rose-500 to-pink-500 px-5 py-2.5 text-sm font-semibold text-white shadow-md hover:shadow-lg hover:scale-105 active:scale-95 transition-all duration-300"
              >
                <StopCircle className="h-4 w-4" />
                Dừng & Gửi
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: NEW CONVERSATION (DIRECT 1-1 OR GROUP) */}
      {showCreateGroupModal && (
        <NewConversationModal
          isOpen={showCreateGroupModal}
          onClose={() => setShowCreateGroupModal(false)}
          companyUsers={companyUsers}
          currentUserId={currentUserId}
          existingDirectUserIds={existingDirectUserIds}
          onStartDirectChat={openOrCreateDirectRoom}
          onCreateGroup={handleCreateGroup}
        />
      )}

      {/* MODAL: ADD MEMBER TO GROUP */}
      {showAddMemberModal && activeRoom && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs">
          <div className="w-full max-w-sm max-h-[90vh] overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-gray-100 pb-4 mb-4">
              <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2">
                <Users className="h-5 w-5 text-indigo-600" />
                Thêm thành viên vào nhóm
              </h3>
              <button onClick={() => setShowAddMemberModal(false)} className="text-gray-400 hover:text-gray-600" data-erp-modal-close aria-label="Đóng">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-4">
              <div className="max-h-60 overflow-y-auto border border-gray-100 rounded-xl p-2 space-y-1.5">
                {companyUsers
                  .filter((user) => !activeRoom.members.some((m) => (m.userId._id || m.userId.uid || m.userId) === user.uid))
                  .map((user) => {
                    const isSelected = membersToAdd.includes(user.uid);
                    return (
                      <button
                        type="button"
                        key={user.uid}
                        onClick={() => {
                          setMembersToAdd((prev) =>
                            isSelected ? prev.filter((id) => id !== user.uid) : [...prev, user.uid]
                          );
                        }}
                        className={`flex w-full items-center justify-between rounded-xl p-2.5 text-left text-xs transition ${isSelected ? "bg-indigo-50 text-indigo-700 font-semibold" : "hover:bg-slate-50 text-slate-600"
                          }`}
                      >
                        <div className="flex items-center gap-2">
                          <div className="h-7 w-7 rounded-lg bg-slate-100 overflow-hidden shrink-0">
                            {user.photoURL ? (
                              <img src={user.photoURL} alt={user.displayName} className="h-full w-full object-cover" />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center font-bold text-slate-500">
                                {user.displayName.charAt(0).toUpperCase()}
                              </div>
                            )}
                          </div>
                          <div>
                            <p>{user.displayName}</p>
                            <p className="text-[9px] text-gray-400 font-normal">{user.email}</p>
                              {user.branchName && <p className="text-[9px] text-indigo-500 font-normal">{user.branchName}</p>}
                          </div>
                        </div>
                        <div className={`flex h-4.5 w-4.5 items-center justify-center rounded-md border ${isSelected ? "bg-indigo-600 border-indigo-600 text-white" : "border-gray-300"
                          }`}>
                          {isSelected && <Check className="h-3 w-3" />}
                        </div>
                      </button>
                    );
                  })}
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-gray-100 pt-4 mt-4">
                <button
                  type="button"
                  onClick={() => setShowAddMemberModal(false)}
                  className="rounded-xl border border-gray-200 px-4 py-2 text-xs font-semibold text-gray-500 hover:bg-slate-50 transition"
                >
                  Hủy bỏ
                </button>
                <button
                  onClick={handleAddMembers}
                  disabled={membersToAdd.length === 0}
                  className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 transition disabled:opacity-50"
                >
                  Xác nhận
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ATTACHMENT PREVIEW MODAL */}
      <FilePreviewModal
        item={toPreviewResourceItem(previewAttachment)}
        onClose={() => setPreviewAttachment(null)}
        hideShare
      />
      {/* SHARE / FORWARD MESSAGE MODAL */}
      {sharingMessage && (
        <ErpModal
          title="Chia sẻ tin nhắn"
          onClose={() => setSharingMessage(null)}
          maxWidth="max-w-md"
          native
          className="flex max-h-[85dvh] flex-col overflow-hidden"
        >
          <div className="rounded-xl border border-outline-variant bg-surface p-3 text-sm">
            <p className="mb-1 text-xs font-medium text-on-surface-variant">Nội dung chia sẻ</p>
            <p className="line-clamp-3 break-words text-on-surface">
              {sharingMessage.content || (sharingMessage.attachments?.length ? "Tệp đính kèm" : "Tin nhắn")}
            </p>
            {!!sharingMessage.attachments?.length && (
              <p className="mt-2 text-xs text-on-surface-variant">
                {sharingMessage.attachments.length} tệp đính kèm
              </p>
            )}
          </div>

          <p className="text-xs font-medium text-on-surface-variant">Chọn cuộc trò chuyện để chia sẻ:</p>

          <div className="min-h-48 flex-1 space-y-2 overflow-y-auto pr-1">
            {rooms.length === 0 ? (
              <div className="flex flex-col items-center py-8 text-center">
                <ChatEmptyIllustration kind="message" className="h-24 w-40 max-w-full" />
                <p className="text-pretty text-xs text-on-surface-variant">Chưa có cuộc trò chuyện nào để chia sẻ.</p>
              </div>
            ) : (
              rooms.map((room) => {
                const roomName = getRoomName(room);
                const roomAvatar = getRoomAvatar(room);

                return (
                  <div
                    key={room._id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-transparent p-2 transition hover:border-outline-variant hover:bg-surface"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-outline-variant bg-surface text-on-surface-variant">
                        {roomAvatar ? (
                          <img src={roomAvatar} alt="" className="size-full object-cover" />
                        ) : room.isGroup ? (
                          <Users className="size-4" aria-hidden="true" />
                        ) : (
                          <span className="text-xs font-medium">{roomName.charAt(0).toUpperCase()}</span>
                        )}
                      </div>
                      <span className="truncate text-sm text-on-surface">{roomName}</span>
                    </div>

                    <button
                      type="button"
                      onClick={() => void shareMessageToRoom(room)}
                      disabled={sharingRoomId !== null}
                      aria-label={`Chia sẻ tin nhắn đến ${roomName}`}
                      className="shrink-0 rounded-lg bg-primary px-3 py-2 text-xs font-medium text-on-primary transition hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface-container-lowest disabled:cursor-wait disabled:opacity-60"
                    >
                      {sharingRoomId === room._id ? "Đang gửi…" : "Gửi"}
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </ErpModal>
      )}
      {/* CUSTOM CONFIRM MODAL */}
      {confirmModal.isOpen && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs animate-fade-in">
          <div className="w-full max-w-sm rounded-3xl bg-white p-6 shadow-2xl border border-slate-100/80 transform scale-100 transition-all duration-300 max-h-[90dvh] overflow-y-auto overscroll-contain">
            <h4 className={`text-base font-extrabold mb-2.5 ${confirmModal.isDanger ? "text-rose-600" : "text-slate-800"}`}>
              {confirmModal.title}
            </h4>
            <p className="text-xs text-slate-500 leading-relaxed mb-6 whitespace-pre-line">
              {confirmModal.message}
            </p>
            <div className="flex gap-3 justify-end text-xs font-bold">
              <button
                type="button"
                onClick={() => setConfirmModal((prev) => ({ ...prev, isOpen: false }))}
                className="px-4 py-2.5 border border-slate-200 text-slate-500 hover:text-slate-700 rounded-2xl bg-white hover:bg-slate-50 transition active:scale-95 cursor-pointer"
              >
                {confirmModal.cancelText || "Hủy bỏ"}
              </button>
              <button
                type="button"
                onClick={() => {
                  confirmModal.onConfirm();
                  setConfirmModal((prev) => ({ ...prev, isOpen: false }));
                }}
                className={`px-5 py-2.5 text-white rounded-2xl transition active:scale-95 cursor-pointer ${
                  confirmModal.isDanger
                    ? "bg-rose-600 hover:bg-rose-700 shadow-lg shadow-rose-100"
                    : "bg-indigo-650 hover:bg-indigo-700 shadow-lg shadow-indigo-100"
                }`}
              >
                {confirmModal.confirmText || "Xác nhận"}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
